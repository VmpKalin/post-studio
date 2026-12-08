/**
 * Geometry for the auto-redact assistant: map boxes found in image pixels (OCR words, faces) into
 * artboard space through an image layer's crop and transform. Pure and unit tested.
 */
import type { Point, Rect, Transform } from '@/core/types';

/** Box in artboard pixels. Rotation (degrees) is about the box center, like Transform. */
export interface RedactBox extends Rect {
  rotation: number;
}

/** Intersect a normalized rect with the unit square. Null when nothing is left. */
export function clipUnit(r: Rect): Rect | null {
  const x1 = Math.max(0, r.x);
  const y1 = Math.max(0, r.y);
  const x2 = Math.min(1, r.x + r.width);
  const y2 = Math.min(1, r.y + r.height);
  if (x2 - x1 <= 1e-4 || y2 - y1 <= 1e-4) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Pixel rect inside a w x h image -> normalized 0..1 rect. */
export function pxToUnit(r: Rect, w: number, h: number): Rect {
  return { x: r.x / w, y: r.y / h, width: r.width / w, height: r.height / h };
}

/** Rect normalized to the whole source image -> normalized inside the visible crop of an image layer. */
export function sourceToCrop(r: Rect, crop: Rect): Rect {
  const cw = crop.width || 1;
  const ch = crop.height || 1;
  return {
    x: (r.x - crop.x) / cw,
    y: (r.y - crop.y) / ch,
    width: r.width / cw,
    height: r.height / ch,
  };
}

/** Grow a normalized rect by a fraction of its size on each side (not clipped). */
export function expandRect(r: Rect, fx: number, fy: number): Rect {
  return {
    x: r.x - r.width * fx,
    y: r.y - r.height * fy,
    width: r.width * (1 + 2 * fx),
    height: r.height * (1 + 2 * fy),
  };
}

/**
 * Rect normalized inside a layer box -> box in artboard pixels. The layer flip mirrors content inside
 * the box, then the box rotates about its center (same order as the renderer).
 */
export function unitToArtboard(t: Transform, r: Rect): RedactBox {
  let ux = r.x;
  let uy = r.y;
  if (t.flipX) ux = 1 - r.x - r.width;
  if (t.flipY) uy = 1 - r.y - r.height;
  const w = r.width * t.width;
  const h = r.height * t.height;
  // Center of the rect relative to the layer box center, before rotation.
  const cx = (ux + r.width / 2 - 0.5) * t.width;
  const cy = (uy + r.height / 2 - 0.5) * t.height;
  const a = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const ax = t.x + t.width / 2 + cx * cos - cy * sin;
  const ay = t.y + t.height / 2 + cx * sin + cy * cos;
  return { x: ax - w / 2, y: ay - h / 2, width: w, height: h, rotation: t.rotation };
}

/** A transform covering the whole artboard (used when OCR runs on the rendered artboard). */
export function artboardFrame(width: number, height: number): Transform {
  return { x: 0, y: 0, width, height, rotation: 0, flipX: false, flipY: false };
}

export function boxCenter(b: RedactBox): Point {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Is an artboard point inside a (possibly rotated) box? */
export function pointInBox(p: Point, b: RedactBox): boolean {
  const c = boxCenter(b);
  const a = (-b.rotation * Math.PI) / 180;
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= b.width / 2 && Math.abs(ly) <= b.height / 2;
}

/** Axis-aligned bounds of a rotated box. */
export function aabb(b: RedactBox): Rect {
  if (!b.rotation) return { x: b.x, y: b.y, width: b.width, height: b.height };
  const a = (b.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const w = b.width * cos + b.height * sin;
  const h = b.width * sin + b.height * cos;
  const c = boxCenter(b);
  return { x: c.x - w / 2, y: c.y - h / 2, width: w, height: h };
}

export function area(r: Rect): number {
  return Math.max(0, r.width) * Math.max(0, r.height);
}

export function intersectArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function iou(a: Rect, b: Rect): number {
  const i = intersectArea(a, b);
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
}

export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
