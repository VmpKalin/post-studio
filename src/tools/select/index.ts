import { MousePointer2 } from 'lucide-react';
import { duplicateLayers, syncGroupBounds, translateLayers, updateLayer } from '@/core/ops';
import { useEditor } from '@/core/store';
import type { Id, Layer, Point, PostDocument, Rect, ShapeLayer, TextLayer, Transform } from '@/core/types';
import type { EditorTool, ToolContext, ToolPointerEvent } from '@/plugins/registry';
import { t } from '@/i18n';
import { canvasUi, setCanvasUi } from '@/editor/canvasStore';
import {
  centerOf,
  constrainAngle,
  handleCursor,
  handleDir,
  hitHandle,
  mapTransformBetweenBoxes,
  normalizeDeg,
  pointInTransform,
  pointsToBox,
  rectFromPoints,
  rectToTransform,
  resizeTransform,
  rotateAngle,
  rotatePoint,
  rotateVec,
  shapePointsToArtboard,
  type HandleId,
  type ResizeHandle,
} from '@/editor/geometry';
import { ancestorsOf, hitPath, layersInRect, resolveHitPath } from '@/editor/hitTest';
import { rafThrottle } from '@/editor/raf';
import {
  editableIds,
  isTwoPointLine,
  selectionFrame,
  snapTargets,
  withDescendants,
} from '@/editor/selection';
import { snapMove, snapResize, type Guide } from '@/editor/snapping';
import { beginTextEdit, fittedHeight } from '@/editor/textEdit';
import { HIT_TOLERANCE_PX } from '@/editor/context';

/** Rotate cursor (curved arrow), white with dark outline so it reads on any background. */
export const ROTATE_CURSOR =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M20 12a8 8 0 1 1-2.34-5.66' fill='none' stroke='%23000' stroke-width='4' stroke-linecap='round'/%3E%3Cpath d='M20 12a8 8 0 1 1-2.34-5.66' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round'/%3E%3Cpath d='M20 3v5h-5' fill='none' stroke='%23000' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'/%3E%3Cpath d='M20 3v5h-5' fill='none' stroke='%23fff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") 12 12, crosshair";

const DRAG_PX = 3;
const SNAP_PX = 6;
const ENDPOINT_PX = 9;

interface LeafSnap {
  id: Id;
  t: Transform;
  fontSize?: number;
}

type Gesture =
  | {
      kind: 'move';
      start: Point;
      startScreen: Point;
      ids: Id[];
      expanded: Id[];
      startBounds: Rect;
      applied: Point;
      targets: Rect[];
      key: string;
      started: boolean;
      alt: boolean;
      /** Click without drag on a member of a multi-selection selects just it (on pointer up). */
      clickSelect: Id | null;
      last: ToolPointerEvent;
    }
  | {
      kind: 'resize';
      handle: ResizeHandle;
      start: Point;
      key: string;
      frame: Transform;
      single: Layer | null;
      leaves: LeafSnap[];
      expanded: Id[];
      targets: Rect[];
      last: ToolPointerEvent;
    }
  | {
      kind: 'rotate';
      start: Point;
      key: string;
      frame: Transform;
      center: Point;
      single: Layer | null;
      leaves: LeafSnap[];
      expanded: Id[];
      last: ToolPointerEvent;
    }
  | { kind: 'endpoint'; id: Id; index: 0 | 1; other: Point; key: string; last: ToolPointerEvent }
  | {
      kind: 'marquee';
      start: Point;
      startScreen: Point;
      base: Id[];
      additive: boolean;
      last: ToolPointerEvent;
    };

let gesture: Gesture | null = null;
let gestureSeq = 0;
let lastHover: Id | null = null;

const S = () => useEditor.getState();

function snapshotLeaves(doc: PostDocument, ids: Id[]): LeafSnap[] {
  const out: LeafSnap[] = [];
  for (const id of withDescendants(doc, ids)) {
    const l = doc.layers[id];
    if (!l || l.type === 'group') continue;
    out.push({ id, t: { ...l.transform }, fontSize: l.type === 'text' ? l.fontSize : undefined });
  }
  return out;
}

function sameIds(a: readonly Id[], b: readonly Id[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Keep the top edge (in the box frame) when changing a box height. */
function withHeightKeepTop(tr: Transform, h: number): Transform {
  const c = centerOf(tr);
  const off = rotateVec({ x: 0, y: (h - tr.height) / 2 }, tr.rotation);
  return { ...tr, x: c.x + off.x - tr.width / 2, y: c.y + off.y - h / 2, height: h };
}

function aspectByDefault(l: Layer): boolean {
  return l.type === 'image' || l.type === 'sticker' || (l.type === 'shape' && l.kind === 'badge');
}

function setGuides(g: Guide[]) {
  if (g.length || canvasUi().guides.length) setCanvasUi({ guides: g });
}

/* ---------- Gesture steps ---------- */

function stepMove(g: Extract<Gesture, { kind: 'move' }>, e: ToolPointerEvent): void {
  const s = S();
  if (!g.started) {
    if (Math.hypot(e.screen.x - g.startScreen.x, e.screen.y - g.startScreen.y) < DRAG_PX) return;
    g.started = true;
    setCanvasUi({ gesture: 'move', hoverId: null });
    if (g.alt) {
      let ids: Id[] = [];
      s.apply(
        t('editor.history.duplicate'),
        (d) => {
          ids = duplicateLayers(d, g.ids);
        },
        { mergeKey: g.key },
      );
      g.ids = ids;
      g.expanded = withDescendants(S().doc, ids);
      S().select(ids);
    }
  }
  let dx = e.point.x - g.start.x;
  let dy = e.point.y - g.start.y;
  let lockX = false;
  let lockY = false;
  if (e.shiftKey) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      dy = 0;
      lockY = true;
    } else {
      dx = 0;
      lockX = true;
    }
  }
  let guides: Guide[] = [];
  if (s.ui.snapping && !e.modKey) {
    const box = { ...g.startBounds, x: g.startBounds.x + dx, y: g.startBounds.y + dy };
    const snap = snapMove(box, g.targets, SNAP_PX / s.viewport.zoom);
    if (!lockX) dx += snap.dx;
    if (!lockY) dy += snap.dy;
    guides = snap.guides.filter((gd) => (gd.axis === 'x' ? !lockX : !lockY));
  }
  const ddx = dx - g.applied.x;
  const ddy = dy - g.applied.y;
  if (ddx || ddy) {
    const ids = g.ids;
    const expanded = g.expanded;
    S().apply(
      t('editor.history.move'),
      (d) => {
        translateLayers(d, ids, ddx, ddy);
        syncGroupBounds(d, expanded);
      },
      { mergeKey: g.key },
    );
    g.applied = { x: dx, y: dy };
  }
  setGuides(guides);
}

function stepResize(g: Extract<Gesture, { kind: 'resize' }>, e: ToolPointerEvent): void {
  const s = S();
  const zoom = s.viewport.zoom;
  const dir = handleDir(g.handle);
  const corner = !!(dir.x && dir.y);
  const single = g.single;
  const isText = single?.type === 'text';
  let keepAspect: boolean;
  if (single) keepAspect = isText && corner ? true : aspectByDefault(single) ? !e.shiftKey : e.shiftKey;
  else keepAspect = e.shiftKey;
  let nt = resizeTransform(g.frame, g.handle, g.start, e.point, {
    keepAspect,
    fromCenter: e.altKey,
    minSize: 1,
  });
  let guides: Guide[] = [];
  if (s.ui.snapping && !e.modKey && !keepAspect && !e.altKey && !nt.rotation) {
    const r = snapResize(
      nt,
      { left: dir.x < 0, right: dir.x > 0, top: dir.y < 0, bottom: dir.y > 0 },
      g.targets,
      SNAP_PX / zoom,
    );
    nt = { ...nt, ...r.box };
    guides = r.guides;
  }
  if (single) {
    const id = single.id;
    let finalT = nt;
    let fontSize: number | undefined;
    if (single.type === 'text') {
      if (corner) fontSize = Math.max(1, (single.fontSize * nt.width) / Math.max(g.frame.width, 1e-6));
      else if (dir.x && !single.autoFit) {
        finalT = withHeightKeepTop(nt, fittedHeight({ ...single, transform: nt } as TextLayer));
      }
    }
    s.apply(
      t('editor.history.resize'),
      (d) => {
        const l = d.layers[id];
        if (!l) return;
        l.transform = { ...finalT };
        if (fontSize !== undefined && l.type === 'text') l.fontSize = Math.round(fontSize * 10) / 10;
        syncGroupBounds(d, [id]);
      },
      { mergeKey: g.key },
    );
  } else {
    const from = g.frame;
    const sx = from.width ? nt.width / from.width : 1;
    const sy = from.height ? nt.height / from.height : 1;
    const fs = Math.sqrt(Math.abs(sx * sy));
    s.apply(
      t('editor.history.resize'),
      (d) => {
        for (const leaf of g.leaves) {
          const l = d.layers[leaf.id];
          if (!l) continue;
          l.transform = mapTransformBetweenBoxes(leaf.t, from, nt);
          if (l.type === 'text' && leaf.fontSize) l.fontSize = Math.round(leaf.fontSize * fs * 10) / 10;
        }
        syncGroupBounds(d, g.expanded);
      },
      { mergeKey: g.key },
    );
  }
  setGuides(guides);
}

function stepRotate(g: Extract<Gesture, { kind: 'rotate' }>, e: ToolPointerEvent): void {
  const s = S();
  if (g.single) {
    const id = g.single.id;
    const rot = rotateAngle(g.center, g.start, e.point, g.frame.rotation, e.shiftKey);
    s.apply(
      t('editor.history.rotate'),
      (d) => {
        const l = d.layers[id];
        if (l) l.transform.rotation = rot;
        syncGroupBounds(d, [id]);
      },
      { mergeKey: g.key },
    );
    return;
  }
  const delta = rotateAngle(g.center, g.start, e.point, 0, e.shiftKey);
  s.apply(
    t('editor.history.rotate'),
    (d) => {
      for (const leaf of g.leaves) {
        const l = d.layers[leaf.id];
        if (!l) continue;
        const c = rotatePoint(centerOf(leaf.t), g.center, delta);
        l.transform = {
          ...leaf.t,
          x: c.x - leaf.t.width / 2,
          y: c.y - leaf.t.height / 2,
          rotation: normalizeDeg(leaf.t.rotation + delta),
        };
      }
      syncGroupBounds(d, g.expanded);
    },
    { mergeKey: g.key },
  );
  setCanvasUi({ gestureFrame: { ...g.frame, rotation: delta } });
}

function stepEndpoint(g: Extract<Gesture, { kind: 'endpoint' }>, e: ToolPointerEvent): void {
  const p = e.shiftKey ? constrainAngle(g.other, e.point) : e.point;
  const pts = g.index === 0 ? [p, g.other] : [g.other, p];
  const { rect, points } = pointsToBox(pts);
  S().apply(
    t('editor.history.resize'),
    (d) => {
      updateLayer<ShapeLayer>(d, g.id, { points });
      const l = d.layers[g.id];
      if (l) l.transform = rectToTransform(rect);
      syncGroupBounds(d, [g.id]);
    },
    { mergeKey: g.key },
  );
}

function stepMarquee(g: Extract<Gesture, { kind: 'marquee' }>, e: ToolPointerEvent): void {
  if (Math.hypot(e.screen.x - g.startScreen.x, e.screen.y - g.startScreen.y) < DRAG_PX && !canvasUi().marquee)
    return;
  const s = S();
  const r = rectFromPoints(g.start, e.point);
  setCanvasUi({ marquee: r, gesture: 'marquee' });
  const ids = layersInRect(s.doc, s.activeArtboardId, r, { containerId: canvasUi().enteredGroupId });
  const next = g.additive ? [...g.base, ...ids.filter((id) => !g.base.includes(id))] : ids;
  if (!sameIds(next, s.selection)) s.select(next);
}

function step(e: ToolPointerEvent): void {
  const g = gesture;
  if (!g) return;
  switch (g.kind) {
    case 'move':
      return stepMove(g, e);
    case 'resize':
      return stepResize(g, e);
    case 'rotate':
      return stepRotate(g, e);
    case 'endpoint':
      return stepEndpoint(g, e);
    case 'marquee':
      return stepMarquee(g, e);
  }
}

const scheduled = rafThrottle(() => {
  if (gesture) step(gesture.last);
});

/* ---------- Pointer handling ---------- */

/** Handle (or line endpoint) under the pointer for the current selection. */
function handleAt(
  p: Point,
  ctx: ToolContext,
): { kind: 'handle'; handle: HandleId } | { kind: 'endpoint'; index: 0 | 1 } | null {
  const s = ctx.get();
  const ids = editableIds(s.doc, s.selection);
  if (!ids.length || ids.length !== s.selection.length) return null;
  const frame = selectionFrame(s.doc, ids);
  if (!frame) return null;
  const zoom = s.viewport.zoom;
  if (frame.single && isTwoPointLine(frame.single)) {
    const l = frame.single as ShapeLayer;
    const pts = shapePointsToArtboard(l.transform, l.points);
    for (const i of [0, 1] as const) {
      const q = pts[i]!;
      if (Math.hypot(q.x - p.x, q.y - p.y) <= ENDPOINT_PX / zoom) return { kind: 'endpoint', index: i };
    }
    return null;
  }
  const h = hitHandle(p, frame.box, zoom, { rotate: true });
  return h ? { kind: 'handle', handle: h } : null;
}

function startTransform(
  e: ToolPointerEvent,
  ctx: ToolContext,
  h: NonNullable<ReturnType<typeof handleAt>>,
): void {
  const s = ctx.get();
  const ids = editableIds(s.doc, s.selection);
  const frame = selectionFrame(s.doc, ids)!;
  const key = `gesture:select:${++gestureSeq}`;
  if (h.kind === 'endpoint') {
    const l = frame.single as ShapeLayer;
    const pts = shapePointsToArtboard(l.transform, l.points);
    gesture = {
      kind: 'endpoint',
      id: l.id,
      index: h.index,
      other: pts[h.index === 0 ? 1 : 0]!,
      key,
      last: e,
    };
    setCanvasUi({ gesture: 'resize' });
    return;
  }
  const leaves = frame.single ? [] : snapshotLeaves(s.doc, ids);
  const expanded = withDescendants(s.doc, ids);
  if (h.handle === 'rotate') {
    gesture = {
      kind: 'rotate',
      start: e.point,
      key,
      frame: { ...frame.box },
      center: centerOf(frame.box),
      single: frame.single,
      leaves,
      expanded,
      last: e,
    };
    setCanvasUi({ gesture: 'rotate' });
    ctx.setCursor(ROTATE_CURSOR);
    return;
  }
  gesture = {
    kind: 'resize',
    handle: h.handle,
    start: e.point,
    key,
    frame: { ...frame.box },
    single: frame.single,
    leaves,
    expanded,
    targets: s.ui.snapping ? snapTargets(s.doc, s.activeArtboardId, ids) : [],
    last: e,
  };
  setCanvasUi({ gesture: 'resize' });
}

function startMove(e: ToolPointerEvent, ctx: ToolContext): void {
  const s = ctx.get();
  const ids = editableIds(s.doc, s.selection);
  if (!ids.length) return;
  const frame = selectionFrame(s.doc, ids);
  if (!frame) return;
  const b = frame.single
    ? (() => {
        const tr = frame.single.transform;
        if (!tr.rotation) return { x: tr.x, y: tr.y, width: tr.width, height: tr.height };
        const xs: number[] = [];
        const ys: number[] = [];
        for (const sign of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const) {
          const c = centerOf(tr);
          const v = rotateVec({ x: (sign[0] * tr.width) / 2, y: (sign[1] * tr.height) / 2 }, tr.rotation);
          xs.push(c.x + v.x);
          ys.push(c.y + v.y);
        }
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
      })()
    : frame.box;
  gesture = {
    kind: 'move',
    start: e.point,
    startScreen: e.screen,
    ids,
    expanded: withDescendants(s.doc, ids),
    startBounds: b,
    applied: { x: 0, y: 0 },
    targets: s.ui.snapping ? snapTargets(s.doc, s.activeArtboardId, ids) : [],
    key: `gesture:select:${++gestureSeq}`,
    started: false,
    alt: e.altKey,
    clickSelect: null,
    last: e,
  };
}

function pathAt(p: Point, ctx: ToolContext): Id[] | null {
  const s = ctx.get();
  const hidden = new Set<Id>(canvasUi().hidden);
  const te = canvasUi().textEdit;
  if (te && !te.isNew) hidden.add(te.layer.id);
  return hitPath(s.doc, s.activeArtboardId, p, { tolerance: HIT_TOLERANCE_PX / s.viewport.zoom, hidden });
}

function onPointerDown(e: ToolPointerEvent, ctx: ToolContext): void {
  if (e.button !== 0) return;
  scheduled.cancel();
  const s = ctx.get();
  const h = handleAt(e.point, ctx);
  if (h) {
    startTransform(e, ctx, h);
    return;
  }
  const entered = canvasUi().enteredGroupId;
  const path = pathAt(e.point, ctx);
  if (path) {
    if (entered && !path.includes(entered)) setCanvasUi({ enteredGroupId: null });
    const hit = resolveHitPath(path, { enteredGroupId: canvasUi().enteredGroupId });
    if (e.shiftKey) {
      if (s.selection.includes(hit)) {
        s.select(s.selection.filter((id) => id !== hit));
        return;
      }
      // Do not mix a layer with its own ancestor / descendant.
      const anc = ancestorsOf(s.doc, hit);
      s.select([
        ...s.selection.filter((id) => !anc.includes(id) && !ancestorsOf(s.doc, id).includes(hit)),
        hit,
      ]);
    } else if (!s.selection.includes(hit)) {
      s.select([hit]);
    }
    startMove(e, ctx);
    if (gesture?.kind === 'move' && !e.shiftKey && s.selection.length > 1 && s.selection.includes(hit))
      gesture.clickSelect = hit;
    return;
  }
  // Inside the multi-selection box: drag the whole selection.
  const frame = selectionFrame(s.doc, s.selection);
  if (frame && !e.shiftKey && s.selection.length > 1 && pointInTransform(e.point, frame.box)) {
    startMove(e, ctx);
    return;
  }
  if (!e.shiftKey) {
    if (entered) setCanvasUi({ enteredGroupId: null });
    if (s.selection.length) s.select([]);
  }
  gesture = {
    kind: 'marquee',
    start: e.point,
    startScreen: e.screen,
    base: e.shiftKey ? [...s.selection] : [],
    additive: e.shiftKey,
    last: e,
  };
}

function updateHover(e: ToolPointerEvent, ctx: ToolContext): void {
  const h = handleAt(e.point, ctx);
  if (h) {
    if (h.kind === 'endpoint') ctx.setCursor('move');
    else if (h.handle === 'rotate') ctx.setCursor(ROTATE_CURSOR);
    else {
      const s = ctx.get();
      const frame = selectionFrame(s.doc, s.selection);
      ctx.setCursor(handleCursor(h.handle, frame?.box.rotation ?? 0));
    }
  } else ctx.setCursor('default');
  const path = h ? null : pathAt(e.point, ctx);
  const id = path ? resolveHitPath(path, { enteredGroupId: canvasUi().enteredGroupId }) : null;
  if (id !== lastHover) {
    lastHover = id;
    setCanvasUi({ hoverId: id });
  }
}

function onPointerMove(e: ToolPointerEvent, ctx: ToolContext): void {
  if (!gesture) {
    if (e.pointerType === 'mouse' && (e.native.buttons & 1) === 0) updateHover(e, ctx);
    return;
  }
  gesture.last = e;
  scheduled();
}

function finish(ctx: ToolContext): void {
  const g = gesture;
  gesture = null;
  scheduled.cancel();
  if (g && g.kind !== 'marquee') S().seal();
  setCanvasUi({ guides: [], marquee: null, gestureFrame: null, gesture: null });
  ctx.setCursor('default');
}

function onPointerUp(e: ToolPointerEvent, ctx: ToolContext): void {
  const g = gesture;
  if (!g) return;
  g.last = e;
  step(e);
  if (g.kind === 'move' && !g.started && g.clickSelect) S().select([g.clickSelect]);
  finish(ctx);
}

function onDoubleClick(e: ToolPointerEvent, ctx: ToolContext): void {
  const s = ctx.get();
  const path = pathAt(e.point, ctx);
  if (!path) return;
  const id = resolveHitPath(path, { enteredGroupId: canvasUi().enteredGroupId });
  const l = s.doc.layers[id];
  if (!l) return;
  if (l.type === 'group') {
    setCanvasUi({ enteredGroupId: id });
    const inner = resolveHitPath(path, { enteredGroupId: id });
    s.select([inner]);
    return;
  }
  if (l.type === 'text') {
    beginTextEdit(id);
    return;
  }
  if (l.type === 'image' && !l.locked) {
    s.select([id]);
    s.setTool('crop');
  }
}

/** Select (V): select, move, resize, rotate; marquee; double click edits text / crops images / enters groups. */
export const selectTool: EditorTool = {
  id: 'select',
  labelKey: 'tools.select',
  icon: MousePointer2,
  shortcut: 'v',
  group: 'select',
  cursor: 'default',
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onDoubleClick,
  onKeyDown(e) {
    // Esc during a drag cancels it by undoing the partial gesture.
    if (e.key === 'Escape' && gesture && gesture.kind !== 'marquee') {
      const past = S().history.past;
      const changed = past[past.length - 1]?.mergeKey === gesture.key;
      gesture = null;
      scheduled.cancel();
      setCanvasUi({ guides: [], marquee: null, gestureFrame: null, gesture: null });
      if (changed) {
        S().seal();
        S().undo();
      }
      return true;
    }
    return false;
  },
  onDeactivate(ctx) {
    if (gesture) finish(ctx);
    lastHover = null;
    setCanvasUi({ hoverId: null });
  },
};
