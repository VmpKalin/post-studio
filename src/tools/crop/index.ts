import { Crop } from 'lucide-react';
import type { Point, Rect } from '@/core/types';
import type { EditorTool, ToolContext, ToolPointerEvent } from '@/plugins/registry';
import { handleCursor, hitHandle, rectToTransform, type ResizeHandle } from '@/editor/geometry';
import { clampImage, resizeFrame, toCropLocal } from './cropMath';
import { CropOptionsPanel, CropOverlay } from './CropOverlay';
import { applyCrop, aspectRatio, beginCrop, cancelCrop, cropSession, setRects } from './state';

type Gesture =
  | { kind: 'frame'; handle: ResizeHandle; startLocal: Point; startFrame: Rect }
  | { kind: 'image'; startLocal: Point; startImage: Rect }
  | null;

let gesture: Gesture = null;

function inside(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

function startFromSelection(ctx: ToolContext): void {
  const s = ctx.get();
  if (s.selection.length !== 1) return;
  const l = s.doc.layers[s.selection[0]!];
  if (l?.type === 'image') beginCrop(l.id);
}

/**
 * Crop (C): shows the full source image ghosted; drag the frame handles to crop, drag the image to move it
 * inside the frame. Enter applies, Esc cancels. Double click on an image with the select tool also enters it.
 */
export const cropTool: EditorTool = {
  id: 'crop',
  labelKey: 'tools.crop',
  icon: Crop,
  shortcut: 'c',
  group: 'select',
  cursor: 'default',
  onActivate(ctx) {
    gesture = null;
    startFromSelection(ctx);
  },
  onDeactivate() {
    gesture = null;
    if (cropSession()) applyCrop(false);
  },
  onPointerDown(e: ToolPointerEvent, ctx) {
    if (e.button !== 0) return;
    const sess = cropSession();
    if (!sess) {
      const hit = ctx.hitTest(e.point, { deep: true });
      if (hit && ctx.get().doc.layers[hit]?.type === 'image') beginCrop(hit);
      return;
    }
    const zoom = ctx.get().viewport.zoom;
    const local = toCropLocal(e.point, sess.start);
    const h = hitHandle(local, rectToTransform(sess.rects.frame), zoom, { tolPx: 10 });
    if (h && h !== 'rotate') {
      gesture = { kind: 'frame', handle: h, startLocal: local, startFrame: sess.rects.frame };
      return;
    }
    if (inside(local, sess.rects.image)) {
      gesture = { kind: 'image', startLocal: local, startImage: sess.rects.image };
      ctx.setCursor('grabbing');
      return;
    }
    // Click outside the image: apply, then let the user pick something else.
    applyCrop();
  },
  onPointerMove(e: ToolPointerEvent, ctx) {
    const sess = cropSession();
    if (!sess) return;
    const local = toCropLocal(e.point, sess.start);
    if (!gesture) {
      const zoom = ctx.get().viewport.zoom;
      const h = hitHandle(local, rectToTransform(sess.rects.frame), zoom, { tolPx: 10 });
      if (h && h !== 'rotate') {
        // The local frame may be mirrored: mirror the handle for the cursor.
        let m = h as string;
        if (sess.start.flipX) m = m.replace(/[ew]/, (c) => (c === 'e' ? 'w' : 'e'));
        if (sess.start.flipY) m = m.replace(/[ns]/, (c) => (c === 'n' ? 's' : 'n'));
        ctx.setCursor(handleCursor(m as ResizeHandle, sess.start.rotation));
      } else ctx.setCursor(inside(local, sess.rects.image) ? 'grab' : 'default');
      return;
    }
    const d = { x: local.x - gesture.startLocal.x, y: local.y - gesture.startLocal.y };
    if (gesture.kind === 'frame') {
      const ratio = aspectRatio(sess.aspectId, sess);
      const frame = resizeFrame(gesture.startFrame, gesture.handle, d, sess.rects.image, ratio);
      setRects({ ...sess.rects, frame });
    } else {
      const moved = { ...gesture.startImage, x: gesture.startImage.x + d.x, y: gesture.startImage.y + d.y };
      setRects({ ...sess.rects, image: clampImage(moved, sess.rects.frame) });
    }
  },
  onPointerUp(_e, ctx) {
    if (gesture?.kind === 'image') ctx.setCursor('grab');
    gesture = null;
  },
  onDoubleClick() {
    if (cropSession()) applyCrop();
  },
  onKeyDown(e) {
    if (!cropSession()) return false;
    if (e.key === 'Enter') {
      applyCrop();
      return true;
    }
    if (e.key === 'Escape') {
      cancelCrop();
      return true;
    }
    return false;
  },
  Overlay: CropOverlay,
  OptionsPanel: CropOptionsPanel,
};
