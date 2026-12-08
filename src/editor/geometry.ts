/**
 * Pure 2D geometry for the canvas editor: rotated boxes, handles, resize / rotate math, polylines.
 * All coordinates are artboard px unless stated otherwise. "Local" = relative to the box center, unrotated.
 */
import type { Point, Rect, Transform } from '@/core/types';

export const DEG = Math.PI / 180;

export function centerOf(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Rotate a vector by degrees (screen coordinates, y down: positive = clockwise). */
export function rotateVec(v: Point, deg: number): Point {
  if (!deg) return { x: v.x, y: v.y };
  const r = deg * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

export function rotatePoint(p: Point, c: Point, deg: number): Point {
  const v = rotateVec({ x: p.x - c.x, y: p.y - c.y }, deg);
  return { x: c.x + v.x, y: c.y + v.y };
}

/** Artboard point -> box-local point (relative to center, rotation removed, flips ignored). */
export function toLocal(p: Point, t: Transform): Point {
  const c = centerOf(t);
  return rotateVec({ x: p.x - c.x, y: p.y - c.y }, -t.rotation);
}

/** Box-local point -> artboard point. */
export function fromLocal(l: Point, t: Transform): Point {
  const c = centerOf(t);
  const v = rotateVec(l, t.rotation);
  return { x: c.x + v.x, y: c.y + v.y };
}

/** Corners nw, ne, se, sw in artboard px. */
export function corners(t: Transform): [Point, Point, Point, Point] {
  const w = t.width / 2;
  const h = t.height / 2;
  return [
    fromLocal({ x: -w, y: -h }, t),
    fromLocal({ x: w, y: -h }, t),
    fromLocal({ x: w, y: h }, t),
    fromLocal({ x: -w, y: h }, t),
  ];
}

/** Point inside a rotated box, grown by `pad` on every side (negative pad shrinks). */
export function pointInTransform(p: Point, t: Transform, pad = 0): boolean {
  const l = toLocal(p, t);
  const hw = t.width / 2 + pad;
  const hh = t.height / 2 + pad;
  if (hw < 0 || hh < 0) return false;
  return Math.abs(l.x) <= hw && Math.abs(l.y) <= hh;
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let tt = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  tt = Math.max(0, Math.min(1, tt));
  const x = a.x + tt * dx - p.x;
  const y = a.y + tt * dy - p.y;
  return Math.sqrt(x * x + y * y);
}

export function distToPolyline(p: Point, pts: readonly Point[]): number {
  if (!pts.length) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0]!.x, p.y - pts[0]!.y);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = distToSegment(p, pts[i - 1]!, pts[i]!);
    if (d < best) best = d;
  }
  return best;
}

/** Normalized shape points (0..1 inside the box) -> artboard points, applying flip and rotation. */
export function shapePointsToArtboard(t: Transform, pts: readonly Point[]): Point[] {
  const fx = t.flipX ? -1 : 1;
  const fy = t.flipY ? -1 : 1;
  return pts.map((p) => fromLocal({ x: (p.x - 0.5) * t.width * fx, y: (p.y - 0.5) * t.height * fy }, t));
}

/**
 * Bounding box of artboard points plus the points normalized into it.
 * Degenerate axes (straight horizontal / vertical lines) get `minSize` and the points sit in the middle.
 */
export function pointsToBox(pts: readonly Point[], minSize = 1): { rect: Rect; points: Point[] } {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const p of pts) {
    if (p.x < x1) x1 = p.x;
    if (p.y < y1) y1 = p.y;
    if (p.x > x2) x2 = p.x;
    if (p.y > y2) y2 = p.y;
  }
  if (!pts.length) return { rect: { x: 0, y: 0, width: minSize, height: minSize }, points: [] };
  let w = x2 - x1;
  let h = y2 - y1;
  if (w < minSize) {
    x1 -= (minSize - w) / 2;
    w = minSize;
  }
  if (h < minSize) {
    y1 -= (minSize - h) / 2;
    h = minSize;
  }
  return {
    rect: { x: x1, y: y1, width: w, height: h },
    points: pts.map((p) => ({ x: (p.x - x1) / w, y: (p.y - y1) / h })),
  };
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/** Drag rectangle with modifiers: `square` keeps 1:1, `fromCenter` treats the start as the center. */
export function constrainRect(
  start: Point,
  cur: Point,
  opts: { square?: boolean; fromCenter?: boolean },
): Rect {
  let dx = cur.x - start.x;
  let dy = cur.y - start.y;
  if (opts.square) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * m;
    dy = (dy < 0 ? -1 : 1) * m;
  }
  if (opts.fromCenter) {
    return {
      x: start.x - Math.abs(dx),
      y: start.y - Math.abs(dy),
      width: Math.abs(dx) * 2,
      height: Math.abs(dy) * 2,
    };
  }
  return rectFromPoints(start, { x: start.x + dx, y: start.y + dy });
}

/** Snap the direction from `a` to `b` to multiples of `stepDeg` (default 45), keeping the length. */
export function constrainAngle(a: Point, b: Point, stepDeg = 45): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!len) return { x: b.x, y: b.y };
  const ang = Math.round(Math.atan2(dy, dx) / (stepDeg * DEG)) * stepDeg * DEG;
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}

export function normalizeDeg(d: number): number {
  let r = d % 360;
  if (r > 180) r -= 360;
  if (r <= -180) r += 360;
  return Object.is(r, -0) ? 0 : r;
}

/* ---------- Handles ---------- */

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type HandleId = ResizeHandle | 'rotate';

export const CORNER_HANDLES: ResizeHandle[] = ['nw', 'ne', 'se', 'sw'];
export const SIDE_HANDLES: ResizeHandle[] = ['n', 'e', 's', 'w'];
export const RESIZE_HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Direction of a handle: -1 = left/top edge, 1 = right/bottom edge, 0 = not moved. */
export function handleDir(h: ResizeHandle): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
  return {
    x: h.includes('w') ? -1 : h.includes('e') ? 1 : 0,
    y: h.includes('n') ? -1 : h.includes('s') ? 1 : 0,
  };
}

/** Screen px from the top edge to the rotate handle. */
export const ROTATE_OFFSET_PX = 26;

/** Handle position in box-local coordinates. */
export function handleLocal(h: HandleId, w: number, hgt: number, zoom = 1): Point {
  if (h === 'rotate') return { x: 0, y: -hgt / 2 - ROTATE_OFFSET_PX / zoom };
  const d = handleDir(h);
  return { x: (d.x * w) / 2, y: (d.y * hgt) / 2 };
}

/** Handle positions in artboard px. */
export function handlePosition(t: Transform, h: HandleId, zoom = 1): Point {
  return fromLocal(handleLocal(h, t.width, t.height, zoom), t);
}

/** Side handles are hidden when the box is too small on screen to grab them separately. */
export function showSideHandles(t: Transform, zoom: number): boolean {
  return t.width * zoom >= 28 && t.height * zoom >= 28;
}

/**
 * Which handle (if any) is under an artboard point. `tolPx` is in screen px.
 * Corners win over sides; the rotate handle is tested last.
 */
export function hitHandle(
  p: Point,
  t: Transform,
  zoom: number,
  opts: { tolPx?: number; rotate?: boolean } = {},
): HandleId | null {
  const tol = (opts.tolPx ?? 8) / zoom;
  const l = toLocal(p, t);
  const near = (h: HandleId) => {
    const hp = handleLocal(h, t.width, t.height, zoom);
    return Math.abs(l.x - hp.x) <= tol && Math.abs(l.y - hp.y) <= tol;
  };
  for (const h of CORNER_HANDLES) if (near(h)) return h;
  if (showSideHandles(t, zoom)) for (const h of SIDE_HANDLES) if (near(h)) return h;
  if (opts.rotate && near('rotate')) return 'rotate';
  return null;
}

const HANDLE_BASE_ANGLE: Record<ResizeHandle, number> = {
  e: 0,
  se: 45,
  s: 90,
  sw: 135,
  w: 180,
  nw: 225,
  n: 270,
  ne: 315,
};

/** CSS resize cursor for a handle on a box rotated by `rotation` degrees. */
export function handleCursor(h: ResizeHandle, rotation: number): string {
  let a = (HANDLE_BASE_ANGLE[h] + rotation) % 180;
  if (a < 0) a += 180;
  if (a < 22.5 || a >= 157.5) return 'ew-resize';
  if (a < 67.5) return 'nwse-resize';
  if (a < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

/* ---------- Resize / rotate ---------- */

export interface ResizeOptions {
  /** Keep the start aspect ratio. */
  keepAspect?: boolean;
  /** Resize symmetrically around the center. */
  fromCenter?: boolean;
  /** Minimum width / height in artboard px. */
  minSize?: number;
}

/**
 * Resize a (possibly rotated) box by dragging `handle` from `startPointer` to `pointer` (artboard px).
 * Rotation and flips are kept; the opposite edge / corner stays fixed unless `fromCenter`.
 */
export function resizeTransform(
  start: Transform,
  handle: ResizeHandle,
  startPointer: Point,
  pointer: Point,
  opts: ResizeOptions = {},
): Transform {
  const min = opts.minSize ?? 1;
  const dir = handleDir(handle);
  const d = rotateVec({ x: pointer.x - startPointer.x, y: pointer.y - startPointer.y }, -start.rotation);
  const w0 = Math.max(start.width, 1e-6);
  const h0 = Math.max(start.height, 1e-6);
  const k = opts.fromCenter ? 2 : 1;

  let w = start.width + dir.x * d.x * k;
  let h = start.height + dir.y * d.y * k;
  w = Math.max(min, w);
  h = Math.max(min, h);

  if (opts.keepAspect) {
    const ratio = w0 / h0;
    if (dir.x && dir.y) {
      // Corner: follow the axis that changed relatively more.
      if (w / w0 >= h / h0) h = w / ratio;
      else w = h * ratio;
    } else if (dir.x) {
      h = w / ratio;
    } else {
      w = h * ratio;
    }
    if (w < min) {
      w = min;
      h = w / ratio;
    }
    if (h < min) {
      h = min;
      w = h * ratio;
    }
  }

  // New local center: anchored edge stays put.
  let cx = 0;
  let cy = 0;
  if (!opts.fromCenter) {
    if (dir.x) cx = dir.x * ((w - start.width) / 2);
    if (dir.y) cy = dir.y * ((h - start.height) / 2);
  }
  const c0 = centerOf(start);
  const off = rotateVec({ x: cx, y: cy }, start.rotation);
  const c = { x: c0.x + off.x, y: c0.y + off.y };
  return { ...start, x: c.x - w / 2, y: c.y - h / 2, width: w, height: h };
}

/** New rotation when dragging the rotate handle around `center`. `snap` rounds to 15 degrees. */
export function rotateAngle(
  center: Point,
  startPointer: Point,
  pointer: Point,
  startRotation: number,
  snap = false,
): number {
  const a0 = Math.atan2(startPointer.y - center.y, startPointer.x - center.x);
  const a1 = Math.atan2(pointer.y - center.y, pointer.x - center.x);
  let r = startRotation + (a1 - a0) / DEG;
  if (snap) r = Math.round(r / 15) * 15;
  return normalizeDeg(r);
}

/**
 * Map a child transform from one (axis aligned) box to another, for group / multi-selection resize.
 * Non-uniform scaling of rotated children is approximated without skew.
 */
export function mapTransformBetweenBoxes(t: Transform, from: Rect, to: Rect): Transform {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  const c = centerOf(t);
  const nc = { x: to.x + (c.x - from.x) * sx, y: to.y + (c.y - from.y) * sy };
  const r = t.rotation * DEG;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const w = t.width * Math.hypot(sx * cos, sy * sin);
  const h = t.height * Math.hypot(sx * sin, sy * cos);
  return { ...t, x: nc.x - w / 2, y: nc.y - h / 2, width: w, height: h };
}

export function rectToTransform(r: Rect, rotation = 0): Transform {
  return { x: r.x, y: r.y, width: r.width, height: r.height, rotation, flipX: false, flipY: false };
}
