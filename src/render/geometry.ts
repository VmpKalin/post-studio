/** Pure geometry helpers: matrices, rounded rects, smooth paths, arrow heads, gradient lines. */
import type { Point, Rect, Transform } from '@/core/types';
import type { Mat } from './types';

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/** m * n: apply n first, then m. */
export function multiply(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function translateMat(m: Mat, tx: number, ty: number): Mat {
  return [m[0], m[1], m[2], m[3], m[4] + tx, m[5] + ty];
}

/**
 * Matrix mapping a layer's local box (0..width, 0..height) to device space:
 * base * T(center) * R(rotation) * S(flip) * T(-size / 2).
 */
export function layerMatrix(base: Mat, t: Transform): Mat {
  const r = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const sx = t.flipX ? -1 : 1;
  const sy = t.flipY ? -1 : 1;
  const a = cos * sx;
  const b = sin * sx;
  const c = -sin * sy;
  const d = cos * sy;
  const hw = t.width / 2;
  const hh = t.height / 2;
  const e = t.x + hw - (a * hw + c * hh);
  const f = t.y + hh - (b * hw + d * hh);
  return multiply(base, [a, b, c, d, e, f]);
}

export function applyMat(m: Mat, x: number, y: number): Point {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** Uniform scale factor of a matrix (sqrt of |det|). */
export function matScale(m: Mat): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
}

/** Axis aligned bounds of the box (0,0,w,h) under m, expanded by pad device px. */
export function boxAabb(m: Mat, w: number, h: number, pad = 0): Rect {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (let i = 0; i < 4; i++) {
    const lx = i & 1 ? w : 0;
    const ly = i & 2 ? h : 0;
    const x = m[0] * lx + m[2] * ly + m[4];
    const y = m[1] * lx + m[3] * ly + m[5];
    if (x < x1) x1 = x;
    if (x > x2) x2 = x;
    if (y < y1) y1 = y;
    if (y > y2) y2 = y;
  }
  return { x: x1 - pad, y: y1 - pad, width: x2 - x1 + 2 * pad, height: y2 - y1 + 2 * pad };
}

/** Integer pixel rect of r intersected with (0,0,maxW,maxH); null when empty. */
export function pixelRect(r: Rect, maxW: number, maxH: number): Rect | null {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(maxW, Math.ceil(r.x + r.width));
  const y1 = Math.min(maxH, Math.ceil(r.y + r.height));
  if (!(x1 > x0 && y1 > y0)) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Path building subset shared by CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D and Path2D. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    start: number,
    end: number,
    ccw?: boolean,
  ): void;
  closePath(): void;
}

export function clampRadius(r: number, w: number, h: number): number {
  return Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
}

/** Rounded rectangle subpath (radius clamped to half the shorter side). */
export function roundedRectPath(p: PathSink, x: number, y: number, w: number, h: number, r: number): void {
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  const rr = clampRadius(r, w, h);
  if (rr <= 0) {
    p.moveTo(x, y);
    p.lineTo(x + w, y);
    p.lineTo(x + w, y + h);
    p.lineTo(x, y + h);
    p.closePath();
    return;
  }
  p.moveTo(x + rr, y);
  p.lineTo(x + w - rr, y);
  p.arcTo(x + w, y, x + w, y + rr, rr);
  p.lineTo(x + w, y + h - rr);
  p.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  p.lineTo(x + rr, y + h);
  p.arcTo(x, y + h, x, y + h - rr, rr);
  p.lineTo(x, y + rr);
  p.arcTo(x, y, x + rr, y, rr);
  p.closePath();
}

/** Ellipse inscribed in (0,0,w,h). */
export function ellipsePath(p: PathSink, w: number, h: number): void {
  p.moveTo(w, h / 2);
  p.ellipse(w / 2, h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
  p.closePath();
}

/**
 * Polyline through points. smooth = quadratic curves through segment midpoints (control points are
 * the input points), which turns jittery freehand input into a soft stroke.
 */
export function tracePoints(p: PathSink, pts: readonly Point[], smooth: boolean, closed: boolean): void {
  const n = pts.length;
  if (n === 0) return;
  const first = pts[0]!;
  if (n === 1) {
    p.moveTo(first.x, first.y);
    p.lineTo(first.x, first.y);
    return;
  }
  if (!smooth || n === 2) {
    p.moveTo(first.x, first.y);
    for (let i = 1; i < n; i++) p.lineTo(pts[i]!.x, pts[i]!.y);
    if (closed) p.closePath();
    return;
  }
  if (closed) {
    const last = pts[n - 1]!;
    p.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      p.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    p.closePath();
    return;
  }
  p.moveTo(first.x, first.y);
  for (let i = 1; i < n - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    p.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  const last = pts[n - 1]!;
  p.lineTo(last.x, last.y);
}

export interface ArrowHeadGeometry {
  tip: Point;
  left: Point;
  right: Point;
  /** Center of the head's base; a line ending under a filled head should stop here. */
  base: Point;
  length: number;
  halfWidth: number;
}

/** Head length for a stroke width: grows with the stroke, never tiny. */
export function arrowHeadLength(strokeWidth: number): number {
  return Math.max(10, strokeWidth * 3.5);
}

/**
 * Arrow head at `tip`, pointing away from `from`. Length is derived from the stroke width and capped
 * at `maxLength` (e.g. a share of the segment length) so short arrows keep a visible shaft.
 */
export function arrowHead(
  tip: Point,
  from: Point,
  strokeWidth: number,
  maxLength = Infinity,
): ArrowHeadGeometry {
  let dx = tip.x - from.x;
  let dy = tip.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) {
    dx = 1;
    dy = 0;
  } else {
    dx /= len;
    dy /= len;
  }
  const length = Math.max(0, Math.min(arrowHeadLength(strokeWidth), maxLength));
  const halfWidth = length * 0.6;
  const base = { x: tip.x - dx * length, y: tip.y - dy * length };
  // Perpendicular (-dy, dx).
  return {
    tip: { x: tip.x, y: tip.y },
    base,
    left: { x: base.x - dy * halfWidth, y: base.y + dx * halfWidth },
    right: { x: base.x + dy * halfWidth, y: base.y - dx * halfWidth },
    length,
    halfWidth,
  };
}

/**
 * Linear gradient line for an angle (degrees, 0 = left to right, 90 = top to bottom) that spans the
 * box: like CSS, the box corners land exactly on offsets 0 and 1.
 */
export function linearGradientLine(
  angle: number,
  w: number,
  h: number,
): { x0: number; y0: number; x1: number; y1: number } {
  const r = (angle * Math.PI) / 180;
  const dx = Math.cos(r);
  const dy = Math.sin(r);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = w / 2;
  const cy = h / 2;
  return { x0: cx - dx * half, y0: cy - dy * half, x1: cx + dx * half, y1: cy + dy * half };
}
