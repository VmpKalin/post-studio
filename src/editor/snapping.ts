/**
 * Snapping of moving / resizing boxes to artboard edges and center and to other layers' edges and centers.
 * Pure functions; the caller passes the threshold in artboard px (6 screen px / zoom).
 */
import type { Rect } from '@/core/types';

/** A guide line to draw: vertical (axis 'x', at x = pos) or horizontal (axis 'y', at y = pos). */
export interface Guide {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
}

export interface MoveSnap {
  dx: number;
  dy: number;
  guides: Guide[];
}

const EPS = 0.5;

function linesX(r: Rect): [number, number, number] {
  return [r.x, r.x + r.width / 2, r.x + r.width];
}

function linesY(r: Rect): [number, number, number] {
  return [r.y, r.y + r.height / 2, r.y + r.height];
}

/** Best offset (target - source) on one axis within threshold, or null. */
function bestOffset(
  source: readonly number[],
  targets: readonly Rect[],
  axis: 'x' | 'y',
  threshold: number,
): number | null {
  let best: number | null = null;
  let bestAbs = threshold + 1e-9;
  for (const t of targets) {
    const tl = axis === 'x' ? linesX(t) : linesY(t);
    for (const tv of tl) {
      for (const sv of source) {
        const d = tv - sv;
        const a = Math.abs(d);
        if (a <= bestAbs && (best === null || a < bestAbs)) {
          best = d;
          bestAbs = a;
        }
      }
    }
  }
  return best;
}

/** Guides for every target line that coincides with a source line after snapping. */
function guidesFor(box: Rect, targets: readonly Rect[], axis: 'x' | 'y', only?: readonly number[]): Guide[] {
  const src = only ?? (axis === 'x' ? linesX(box) : linesY(box));
  const byPos = new Map<number, Guide>();
  for (const t of targets) {
    const tl = axis === 'x' ? linesX(t) : linesY(t);
    for (const tv of tl) {
      if (!src.some((s) => Math.abs(s - tv) < EPS)) continue;
      const from = axis === 'x' ? Math.min(box.y, t.y) : Math.min(box.x, t.x);
      const to =
        axis === 'x'
          ? Math.max(box.y + box.height, t.y + t.height)
          : Math.max(box.x + box.width, t.x + t.width);
      const key = Math.round(tv * 2) / 2;
      const g = byPos.get(key);
      if (g) {
        g.from = Math.min(g.from, from);
        g.to = Math.max(g.to, to);
      } else byPos.set(key, { axis, pos: tv, from, to });
    }
  }
  return [...byPos.values()];
}

/**
 * Snap a moving box. Returns the offset to add to the box and the guides to draw.
 * `targets` should include the artboard rect itself (for edges and center).
 */
export function snapMove(box: Rect, targets: readonly Rect[], threshold: number): MoveSnap {
  const dx = bestOffset(linesX(box), targets, 'x', threshold) ?? 0;
  const dy = bestOffset(linesY(box), targets, 'y', threshold) ?? 0;
  const snapped = { ...box, x: box.x + dx, y: box.y + dy };
  return {
    dx,
    dy,
    guides: [...guidesFor(snapped, targets, 'x'), ...guidesFor(snapped, targets, 'y')],
  };
}

export interface ResizeEdges {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

/** Snap the moving edges of a box being resized. Opposite edges stay where they are. */
export function snapResize(
  box: Rect,
  edges: ResizeEdges,
  targets: readonly Rect[],
  threshold: number,
): { box: Rect; guides: Guide[] } {
  let x1 = box.x;
  let x2 = box.x + box.width;
  let y1 = box.y;
  let y2 = box.y + box.height;
  const snapped: { x: number[]; y: number[] } = { x: [], y: [] };
  const one = (v: number, axis: 'x' | 'y') => {
    const d = bestOffset([v], targets, axis, threshold);
    if (d === null) return v;
    snapped[axis].push(v + d);
    return v + d;
  };
  if (edges.left) x1 = Math.min(one(x1, 'x'), x2 - 1);
  if (edges.right) x2 = Math.max(one(x2, 'x'), x1 + 1);
  if (edges.top) y1 = Math.min(one(y1, 'y'), y2 - 1);
  if (edges.bottom) y2 = Math.max(one(y2, 'y'), y1 + 1);
  const out = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  return {
    box: out,
    guides: [
      ...(snapped.x.length ? guidesFor(out, targets, 'x', snapped.x) : []),
      ...(snapped.y.length ? guidesFor(out, targets, 'y', snapped.y) : []),
    ],
  };
}
