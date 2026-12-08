/**
 * Crop math in the image layer's local, source-aligned frame: origin at the layer's center (at crop start),
 * axes along the layer's rotation, mirrored by its flips. In this frame the full source image is an axis
 * aligned rect and the crop frame is a rect inside it.
 */
import type { ImageLayer, Point, Rect, Transform } from '@/core/types';
import { centerOf, handleDir, rotateVec, toLocal, type ResizeHandle } from '@/editor/geometry';

export interface CropRects {
  /** Visible part (becomes the new layer box). */
  frame: Rect;
  /** Full source image placement. */
  image: Rect;
}

export const MIN_CROP = 8;

export function initCrop(l: Pick<ImageLayer, 'transform' | 'crop'>): CropRects {
  const { width: w, height: h } = l.transform;
  const c = l.crop;
  const fullW = w / Math.max(c.width, 1e-6);
  const fullH = h / Math.max(c.height, 1e-6);
  return {
    frame: { x: -w / 2, y: -h / 2, width: w, height: h },
    image: { x: -w / 2 - c.x * fullW, y: -h / 2 - c.y * fullH, width: fullW, height: fullH },
  };
}

/** Artboard point -> source-aligned local frame of the (start) transform. */
export function toCropLocal(p: Point, t: Transform): Point {
  const l = toLocal(p, t);
  return { x: t.flipX ? -l.x : l.x, y: t.flipY ? -l.y : l.y };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** New layer transform and normalized crop from the edited rects. */
export function cropResult(start: Transform, r: CropRects): { transform: Transform; crop: Rect } {
  const { frame, image } = r;
  const crop = {
    x: clamp01((frame.x - image.x) / image.width),
    y: clamp01((frame.y - image.y) / image.height),
    width: clamp01(frame.width / image.width),
    height: clamp01(frame.height / image.height),
  };
  let fc = centerOf(frame);
  fc = { x: start.flipX ? -fc.x : fc.x, y: start.flipY ? -fc.y : fc.y };
  const off = rotateVec(fc, start.rotation);
  const c0 = centerOf(start);
  const c = { x: c0.x + off.x, y: c0.y + off.y };
  return {
    transform: {
      ...start,
      x: c.x - frame.width / 2,
      y: c.y - frame.height / 2,
      width: frame.width,
      height: frame.height,
    },
    crop,
  };
}

/** Keep the image covering the frame (the frame may not show anything outside the source). */
export function clampImage(image: Rect, frame: Rect): Rect {
  const x = Math.min(frame.x, Math.max(frame.x + frame.width - image.width, image.x));
  const y = Math.min(frame.y, Math.max(frame.y + frame.height - image.height, image.y));
  return { ...image, x, y };
}

/**
 * Resize the frame by dragging a handle by `d` (local px). The frame stays inside the image.
 * With `ratio` the frame keeps that width / height ratio, anchored at the opposite side / corner.
 */
export function resizeFrame(
  start: Rect,
  handle: ResizeHandle,
  d: Point,
  image: Rect,
  ratio: number | null,
): Rect {
  const dir = handleDir(handle);
  let x1 = start.x;
  let y1 = start.y;
  let x2 = start.x + start.width;
  let y2 = start.y + start.height;
  const ix2 = image.x + image.width;
  const iy2 = image.y + image.height;
  if (dir.x < 0) x1 = Math.max(image.x, Math.min(x2 - MIN_CROP, x1 + d.x));
  if (dir.x > 0) x2 = Math.min(ix2, Math.max(x1 + MIN_CROP, x2 + d.x));
  if (dir.y < 0) y1 = Math.max(image.y, Math.min(y2 - MIN_CROP, y1 + d.y));
  if (dir.y > 0) y2 = Math.min(iy2, Math.max(y1 + MIN_CROP, y2 + d.y));
  if (!ratio) return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };

  let w = x2 - x1;
  let h = y2 - y1;
  if (dir.x && dir.y) {
    if (w / start.width >= h / start.height) h = w / ratio;
    else w = h * ratio;
  } else if (dir.x) h = w / ratio;
  else w = h * ratio;

  // Anchor: the fixed side / corner; side handles keep the perpendicular center.
  const ax = dir.x > 0 ? start.x : dir.x < 0 ? start.x + start.width : start.x + start.width / 2;
  const ay = dir.y > 0 ? start.y : dir.y < 0 ? start.y + start.height : start.y + start.height / 2;
  // Room available from the anchor inside the image.
  const roomX = dir.x > 0 ? ix2 - ax : dir.x < 0 ? ax - image.x : 2 * Math.min(ax - image.x, ix2 - ax);
  const roomY = dir.y > 0 ? iy2 - ay : dir.y < 0 ? ay - image.y : 2 * Math.min(ay - image.y, iy2 - ay);
  const s = Math.min(1, roomX / w, roomY / h);
  w *= s;
  h *= s;
  const x = dir.x > 0 ? ax : dir.x < 0 ? ax - w : ax - w / 2;
  const y = dir.y > 0 ? ay : dir.y < 0 ? ay - h : ay - h / 2;
  return { x, y, width: w, height: h };
}

/** Largest rect with `ratio` inside the image, centered on the current frame center as far as possible. */
export function fitRatio(frame: Rect, image: Rect, ratio: number): Rect {
  const c = centerOf(frame);
  const w = Math.min(image.width, image.height * ratio);
  const h = w / ratio;
  const x = Math.max(image.x, Math.min(image.x + image.width - w, c.x - w / 2));
  const y = Math.max(image.y, Math.min(image.y + image.height - h, c.y - h / 2));
  return { x, y, width: w, height: h };
}
