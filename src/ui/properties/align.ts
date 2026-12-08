/** Pure alignment / distribution math. Input rects are axis aligned bounds; output is a delta per rect. */
import type { Rect } from '@/core/types';

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

export interface Delta {
  dx: number;
  dy: number;
}

/** Deltas that align each rect to `target` (artboard or selection bounds). */
export function alignDeltas(rects: Rect[], target: Rect, mode: AlignMode): Delta[] {
  return rects.map((r) => {
    switch (mode) {
      case 'left':
        return { dx: target.x - r.x, dy: 0 };
      case 'center':
        return { dx: target.x + target.width / 2 - (r.x + r.width / 2), dy: 0 };
      case 'right':
        return { dx: target.x + target.width - (r.x + r.width), dy: 0 };
      case 'top':
        return { dx: 0, dy: target.y - r.y };
      case 'middle':
        return { dx: 0, dy: target.y + target.height / 2 - (r.y + r.height / 2) };
      case 'bottom':
        return { dx: 0, dy: target.y + target.height - (r.y + r.height) };
    }
  });
}

/**
 * Deltas that distribute rects with equal gaps along an axis, keeping the outermost two in place.
 * Returns deltas in the input order. Fewer than 3 rects: no change.
 */
export function distributeDeltas(rects: Rect[], axis: 'x' | 'y'): Delta[] {
  const out: Delta[] = rects.map(() => ({ dx: 0, dy: 0 }));
  if (rects.length < 3) return out;
  const pos = (r: Rect) => (axis === 'x' ? r.x : r.y);
  const size = (r: Rect) => (axis === 'x' ? r.width : r.height);
  const order = rects.map((r, i) => ({ r, i })).sort((a, b) => pos(a.r) - pos(b.r));
  const first = order[0]!.r;
  const last = order[order.length - 1]!.r;
  const span = pos(last) + size(last) - pos(first);
  const total = order.reduce((s, o) => s + size(o.r), 0);
  const gap = (span - total) / (order.length - 1);
  let cursor = pos(first);
  for (const { r, i } of order) {
    const d = cursor - pos(r);
    out[i] = axis === 'x' ? { dx: d, dy: 0 } : { dx: 0, dy: d };
    cursor += size(r) + gap;
  }
  return out;
}

/** Scale a rect relative to an origin box: maps `from` box onto `to` box. Used to resize groups. */
export function mapRect(r: Rect, from: Rect, to: Rect): Rect {
  const sx = from.width ? to.width / from.width : 1;
  const sy = from.height ? to.height / from.height : 1;
  return {
    x: to.x + (r.x - from.x) * sx,
    y: to.y + (r.y - from.y) * sy,
    width: r.width * sx,
    height: r.height * sy,
  };
}
