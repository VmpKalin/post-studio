import type { Point } from '@/core/types';
import { distToSegment } from './geometry';

/**
 * Ramer-Douglas-Peucker polyline simplification. Keeps the first and last point and every point
 * farther than `epsilon` from the simplified line. Iterative (no recursion depth limits).
 */
export function simplifyPoints(points: readonly Point[], epsilon: number): Point[] {
  const n = points.length;
  if (n < 3) return points.map((p) => ({ x: p.x, y: p.y }));
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: number[] = [0, n - 1];
  while (stack.length) {
    const last = stack.pop()!;
    const first = stack.pop()!;
    let maxD = -1;
    let idx = -1;
    const a = points[first]!;
    const b = points[last]!;
    for (let i = first + 1; i < last; i++) {
      const d = distToSegment(points[i]!, a, b);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx > 0 && maxD > epsilon) {
      keep[idx] = 1;
      stack.push(first, idx, idx, last);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push({ x: points[i]!.x, y: points[i]!.y });
  return out;
}

/** Drop consecutive points closer than `minDist` (cheap pre-pass while drawing). */
export function dedupePoints(points: readonly Point[], minDist: number): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= minDist) out.push({ x: p.x, y: p.y });
  }
  const last = points[points.length - 1];
  if (last && out.length > 1) {
    const tail = out[out.length - 1]!;
    if (tail.x !== last.x || tail.y !== last.y) out.push({ x: last.x, y: last.y });
  }
  return out;
}
