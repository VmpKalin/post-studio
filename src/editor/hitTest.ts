/**
 * Pure hit testing over the scene graph. Topmost first, skipping hidden and (by default) locked layers.
 */
import { getArtboard, layerBounds } from '@/core/doc';
import type { Id, Layer, Point, PostDocument, Rect } from '@/core/types';
import { distToPolyline, pointInTransform, rectsIntersect, shapePointsToArtboard, toLocal } from './geometry';

export interface HitOptions {
  /** Tolerance in artboard px (6 screen px / zoom). */
  tolerance: number;
  /** Return the leaf layer instead of the selectable ancestor. */
  deep?: boolean;
  includeLocked?: boolean;
  /** Layers not drawn right now (e.g. text being edited). */
  hidden?: ReadonlySet<Id> | null;
  /** Group the user entered with a double click: hits resolve to its direct children. */
  enteredGroupId?: Id | null;
}

const POLY_KINDS = new Set(['line', 'arrow', 'path', 'highlighter']);

/** Geometry test for one non-group layer. */
export function hitLayerGeometry(l: Layer, p: Point, tol: number): boolean {
  const t = l.transform;
  if (l.type === 'shape') {
    const sw = l.stroke.enabled ? l.stroke.width : 0;
    if (POLY_KINDS.has(l.kind) && l.points.length >= 2) {
      const pts = shapePointsToArtboard(t, l.points);
      return distToPolyline(p, pts) <= Math.max(l.stroke.width, 1) / 2 + tol;
    }
    const filled = l.fill.type !== 'none';
    if (!filled && (l.kind === 'rect' || l.kind === 'ellipse')) {
      const band = sw / 2 + tol;
      if (l.kind === 'rect') {
        if (!pointInTransform(p, t, band)) return false;
        return !pointInTransform(p, t, -band);
      }
      const a = t.width / 2;
      const b = t.height / 2;
      if (a <= 0 || b <= 0) return pointInTransform(p, t, band);
      const lp = toLocal(p, t);
      const r = Math.sqrt((lp.x / a) ** 2 + (lp.y / b) ** 2);
      return Math.abs(r - 1) * Math.min(a, b) <= band;
    }
    if (l.kind === 'ellipse' || l.kind === 'badge') {
      const a = t.width / 2 + tol;
      const b = t.height / 2 + tol;
      const lp = toLocal(p, t);
      return (lp.x / a) ** 2 + (lp.y / b) ** 2 <= 1;
    }
    return pointInTransform(p, t, sw / 2);
  }
  return pointInTransform(p, t, 0);
}

/**
 * Path from the artboard root down to the topmost leaf under the point: [topAncestor, ..., leaf].
 * Null when nothing is hit.
 */
export function hitPath(doc: PostDocument, artboardId: Id, p: Point, opts: HitOptions): Id[] | null {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return null;
  const walk = (ids: readonly Id[], trail: Id[]): Id[] | null => {
    for (let i = ids.length - 1; i >= 0; i--) {
      const id = ids[i]!;
      const l = doc.layers[id];
      if (!l || !l.visible || opts.hidden?.has(id)) continue;
      if (l.locked && !opts.includeLocked) continue;
      if (l.type === 'group') {
        const r = walk(l.children, [...trail, id]);
        if (r) return r;
        continue;
      }
      if (hitLayerGeometry(l, p, opts.tolerance)) return [...trail, id];
    }
    return null;
  };
  return walk(ab.children, []);
}

/** Pick the selectable layer from a hit path. */
export function resolveHitPath(path: readonly Id[], opts: Pick<HitOptions, 'deep' | 'enteredGroupId'>): Id {
  if (opts.deep) return path[path.length - 1]!;
  if (opts.enteredGroupId) {
    const i = path.indexOf(opts.enteredGroupId);
    if (i >= 0 && i < path.length - 1) return path[i + 1]!;
  }
  return path[0]!;
}

export function hitTest(doc: PostDocument, artboardId: Id, p: Point, opts: HitOptions): Id | null {
  const path = hitPath(doc, artboardId, p, opts);
  return path ? resolveHitPath(path, opts) : null;
}

/**
 * Selectable layers whose bounds intersect a rect: direct children of `containerId`
 * (a group) or of the artboard root.
 */
export function layersInRect(
  doc: PostDocument,
  artboardId: Id,
  rect: Rect,
  opts: { containerId?: Id | null; includeLocked?: boolean } = {},
): Id[] {
  const container = opts.containerId ? doc.layers[opts.containerId] : null;
  const ids =
    container && container.type === 'group'
      ? container.children
      : (getArtboard(doc, artboardId)?.children ?? []);
  const out: Id[] = [];
  for (const id of ids) {
    const l = doc.layers[id];
    if (!l || !l.visible) continue;
    if (l.locked && !opts.includeLocked) continue;
    const b = layerBounds(doc, id);
    if (b && rectsIntersect(b, rect)) out.push(id);
  }
  return out;
}

/** Ancestors of a layer, nearest first. */
export function ancestorsOf(doc: PostDocument, id: Id): Id[] {
  const out: Id[] = [];
  let cur = doc.layers[id]?.parentId ?? null;
  while (cur) {
    out.push(cur);
    cur = doc.layers[cur]?.parentId ?? null;
  }
  return out;
}

/** True when the layer or any ancestor is locked. */
export function isEffectivelyLocked(doc: PostDocument, id: Id): boolean {
  if (doc.layers[id]?.locked) return true;
  return ancestorsOf(doc, id).some((a) => doc.layers[a]?.locked);
}
