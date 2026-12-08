/** Pure transform math for animated layers. All functions return new objects and never mutate inputs. */
import type { Layer, Point, Rect, Transform } from '@/core/types';

export function center(t: Transform): Point {
  return { x: t.x + t.width / 2, y: t.y + t.height / 2 };
}

function rotate(p: Point, deg: number): Point {
  if (!deg) return p;
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Move / scale (about the box center) / rotate a transform. */
export function transformAboutCenter(
  t: Transform,
  dx: number,
  dy: number,
  scale: number,
  rotation: number,
): Transform {
  const c = center(t);
  const w = t.width * scale;
  const h = t.height * scale;
  return {
    ...t,
    x: c.x + dx - w / 2,
    y: c.y + dy - h / 2,
    width: w,
    height: h,
    rotation: t.rotation + rotation,
  };
}

/**
 * Apply a parent (group) animation to a descendant: scale and rotate the child's center about the pivot,
 * then translate. Child size scales, child rotation adds.
 */
export function transformAboutPivot(
  t: Transform,
  pivot: Point,
  dx: number,
  dy: number,
  scale: number,
  rotation: number,
): Transform {
  const c = center(t);
  const rel = rotate({ x: (c.x - pivot.x) * scale, y: (c.y - pivot.y) * scale }, rotation);
  const w = t.width * scale;
  const h = t.height * scale;
  const nx = pivot.x + rel.x + dx;
  const ny = pivot.y + rel.y + dy;
  return { ...t, x: nx - w / 2, y: ny - h / 2, width: w, height: h, rotation: t.rotation + rotation };
}

/** Shrink the box width to `fraction`, keeping its left edge (in the box's own rotated frame). */
export function growFromLeft(t: Transform, fraction: number): Transform {
  const f = Math.max(0, fraction);
  const w = t.width * f;
  const shift = rotate({ x: (w - t.width) / 2, y: 0 }, t.rotation);
  const c = center(t);
  return { ...t, x: c.x + shift.x - w / 2, y: c.y + shift.y - t.height / 2, width: w };
}

/** Scale size-like content props (font size, stroke widths, radii, shadows) so a scaled box looks scaled. */
export function scaleLayerContent<L extends Layer>(l: L, s: number): L {
  if (s === 1) return l;
  const shadow = <T extends { blur: number; offsetX: number; offsetY: number }>(x: T): T => ({
    ...x,
    blur: x.blur * s,
    offsetX: x.offsetX * s,
    offsetY: x.offsetY * s,
  });
  switch (l.type) {
    case 'text':
      return {
        ...l,
        fontSize: l.fontSize * s,
        letterSpacing: l.letterSpacing * s,
        outline: { ...l.outline, width: l.outline.width * s },
        pill: {
          ...l.pill,
          paddingX: l.pill.paddingX * s,
          paddingY: l.pill.paddingY * s,
          radius: l.pill.radius * s,
        },
        shadow: shadow(l.shadow),
      };
    case 'image':
      return {
        ...l,
        cornerRadius: l.cornerRadius * s,
        stroke: { ...l.stroke, width: l.stroke.width * s },
        shadow: shadow(l.shadow),
      };
    case 'shape':
      return {
        ...l,
        cornerRadius: l.cornerRadius * s,
        stroke: { ...l.stroke, width: l.stroke.width * s },
        shadow: shadow(l.shadow),
      };
    case 'effect':
      return {
        ...l,
        cornerRadius: l.cornerRadius * s,
        amount: l.kind === 'redact' ? l.amount : l.amount * s,
      };
    case 'mask':
      return { ...l, cornerRadius: l.cornerRadius * s };
    default:
      return l;
  }
}

/**
 * Ken Burns: zoom (scale > 1) and pan (dx / dy in artboard px of the box) inside a normalized crop rect.
 * The window stays inside the original crop when zooming in, inside the image when zooming out.
 */
export function zoomCrop(
  crop: Rect,
  box: { width: number; height: number },
  scale: number,
  dx: number,
  dy: number,
): Rect {
  const s = Math.max(0.05, scale);
  const w = crop.width / s;
  const h = crop.height / s;
  let cx = crop.x + crop.width / 2 - (box.width ? (dx / box.width) * w : 0);
  let cy = crop.y + crop.height / 2 - (box.height ? (dy / box.height) * h : 0);
  const lo = s >= 1 ? crop : { x: 0, y: 0, width: 1, height: 1 };
  const fit = (c: number, size: number, start: number, len: number) =>
    size >= len ? start + len / 2 : Math.min(start + len - size / 2, Math.max(start + size / 2, c));
  cx = fit(cx, w, lo.x, lo.width);
  cy = fit(cy, h, lo.y, lo.height);
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}
