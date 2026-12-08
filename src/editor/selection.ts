/**
 * Selection helpers shared by the overlay, the select tool and edit actions.
 */
import { descendantsOf, getArtboard, layerBounds, unionRects } from '@/core/doc';
import type { Id, Layer, PostDocument, Rect, Transform } from '@/core/types';
import { rectToTransform } from './geometry';
import { isEffectivelyLocked } from './hitTest';

export interface SelectionFrame {
  /** Rotated box for a single non-group layer, otherwise the axis aligned union. */
  box: Transform;
  /** The single selected non-group layer, if any. */
  single: Layer | null;
}

export function selectionFrame(doc: PostDocument, ids: readonly Id[]): SelectionFrame | null {
  const layers = ids.map((id) => doc.layers[id]).filter((l): l is Layer => !!l);
  if (!layers.length) return null;
  if (layers.length === 1 && layers[0]!.type !== 'group') {
    return { box: layers[0]!.transform, single: layers[0]! };
  }
  const r = unionRects(layers.map((l) => layerBounds(doc, l.id)).filter((b): b is Rect => !!b));
  return r ? { box: rectToTransform(r), single: null } : null;
}

/** Non-group layers affected by transforming `ids` (groups expand to their descendants). */
export function leafIds(doc: PostDocument, ids: readonly Id[]): Id[] {
  const out = new Set<Id>();
  for (const id of ids) {
    const l = doc.layers[id];
    if (!l) continue;
    if (l.type !== 'group') out.add(id);
    for (const d of descendantsOf(doc, id)) if (doc.layers[d]?.type !== 'group') out.add(d);
  }
  return [...out];
}

/** ids plus all their descendants (for syncGroupBounds). */
export function withDescendants(doc: PostDocument, ids: readonly Id[]): Id[] {
  const out = new Set<Id>(ids);
  for (const id of ids) for (const d of descendantsOf(doc, id)) out.add(d);
  return [...out];
}

/** Selected ids that may be transformed (not locked themselves or through a group). */
export function editableIds(doc: PostDocument, ids: readonly Id[]): Id[] {
  return ids.filter((id) => doc.layers[id] && !isEffectivelyLocked(doc, id));
}

/** True when a line / arrow shape with exactly two points (edited by its endpoints). */
export function isTwoPointLine(l: Layer | null | undefined): boolean {
  return !!l && l.type === 'shape' && (l.kind === 'line' || l.kind === 'arrow') && l.points.length === 2;
}

/** Rects to snap against: the artboard plus visible layers not being moved. */
export function snapTargets(doc: PostDocument, artboardId: Id, exclude: readonly Id[], limit = 400): Rect[] {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return [];
  const ex = new Set<Id>(withDescendants(doc, exclude));
  // Groups containing moving layers change while moving: do not snap to them.
  for (const id of exclude) {
    let p = doc.layers[id]?.parentId ?? null;
    while (p) {
      ex.add(p);
      p = doc.layers[p]?.parentId ?? null;
    }
  }
  const out: Rect[] = [{ x: 0, y: 0, width: ab.width, height: ab.height }];
  const walk = (ids: readonly Id[]) => {
    for (const id of ids) {
      if (out.length > limit) return;
      const l = doc.layers[id];
      if (!l || !l.visible || ex.has(id)) {
        if (l?.type === 'group' && l.visible) walk(l.children);
        continue;
      }
      const b = layerBounds(doc, id);
      if (b) out.push(b);
      if (l.type === 'group') walk(l.children);
    }
  };
  walk(ab.children);
  return out;
}
