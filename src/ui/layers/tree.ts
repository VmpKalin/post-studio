/** Pure helpers for the layers panel: visible rows and drag and drop moves. */
import type { Draft } from 'immer';
import { descendantsOf, flattenArtboard, getArtboard, siblingsOf } from '@/core/doc';
import { moveLayerTo } from '@/core/ops';
import type { Id, Layer, PostDocument } from '@/core/types';

export interface LayerRow {
  id: Id;
  depth: number;
  layer: Layer;
  hasChildren: boolean;
  expanded: boolean;
}

/** Rows in display order: top of the list = topmost layer. Children of collapsed groups are skipped. */
export function buildLayerRows(doc: PostDocument, artboardId: Id, collapsed: ReadonlySet<Id>): LayerRow[] {
  const rows: LayerRow[] = [];
  const walk = (ids: Id[], depth: number) => {
    for (let i = ids.length - 1; i >= 0; i--) {
      const l = doc.layers[ids[i]!];
      if (!l) continue;
      const isGroup = l.type === 'group';
      const expanded = isGroup && !collapsed.has(l.id);
      rows.push({ id: l.id, depth, layer: l, hasChildren: isGroup && l.children.length > 0, expanded });
      if (isGroup && expanded) walk(l.children, depth + 1);
    }
  };
  walk(getArtboard(doc, artboardId)?.children ?? [], 0);
  return rows;
}

/** Ids between two rows (inclusive) in display order, for shift-click range selection. */
export function rangeBetween(rows: LayerRow[], a: Id, b: Id): Id[] {
  const i = rows.findIndex((r) => r.id === a);
  const j = rows.findIndex((r) => r.id === b);
  if (i < 0 || j < 0) return [b];
  const [lo, hi] = i < j ? [i, j] : [j, i];
  return rows.slice(lo, hi + 1).map((r) => r.id);
}

/** Where a drop lands relative to the row under the pointer. */
export type DropZone = 'above' | 'below' | 'inside';

/** Zone from the pointer position inside a row (0 = top edge, 1 = bottom edge). */
export function zoneFromFraction(f: number, isGroup: boolean): DropZone {
  if (isGroup) {
    if (f < 0.28) return 'above';
    if (f > 0.72) return 'below';
    return 'inside';
  }
  return f < 0.5 ? 'above' : 'below';
}

/** True when moving `ids` relative to `anchorId` would put a layer inside itself. */
export function isInvalidDrop(doc: PostDocument, ids: Id[], anchorId: Id, zone: DropZone): boolean {
  if (ids.includes(anchorId)) return true;
  for (const id of ids) if (descendantsOf(doc, id).includes(anchorId)) return true;
  const anchor = doc.layers[anchorId];
  if (!anchor) return true;
  if (zone === 'inside' && anchor.type !== 'group') return true;
  return ids.some((id) => doc.layers[id]?.artboardId !== anchor.artboardId);
}

/**
 * Move layers next to (above / below in z-order) or into (`inside` = top of the group) an anchor layer.
 * Relative z-order of the moved layers is kept. Works on an Immer draft.
 */
export function moveLayersRelative(d: Draft<PostDocument>, ids: Id[], anchorId: Id, zone: DropZone): void {
  const doc = d as PostDocument;
  if (isInvalidDrop(doc, ids, anchorId, zone)) return;
  const anchor = doc.layers[anchorId]!;
  // Skip ids whose ancestor is also moved (they travel with it).
  const set = new Set(ids);
  const roots = ids.filter((id) => {
    let p = doc.layers[id]?.parentId ?? null;
    while (p) {
      if (set.has(p)) return false;
      p = doc.layers[p]?.parentId ?? null;
    }
    return true;
  });
  // Bottom -> top order as they appear in the artboard.
  const flat = flattenArtboard(doc, anchor.artboardId);
  roots.sort((a, b) => flat.indexOf(a) - flat.indexOf(b));

  const parentId = zone === 'inside' ? anchorId : anchor.parentId;
  const targetList = (): Id[] =>
    zone === 'inside'
      ? (doc.layers[anchorId] as Extract<Layer, { type: 'group' }>).children
      : siblingsOf(doc, doc.layers[anchorId]!);

  let prev: Id | null = zone === 'above' ? anchorId : null;
  for (const id of roots) {
    const without = targetList().filter((x) => x !== id);
    let index: number;
    if (zone === 'inside') index = without.length;
    else if (prev) index = without.indexOf(prev) + 1;
    else index = without.indexOf(anchorId); // first item of a "below" drop
    moveLayerTo(d, id, parentId, index);
    prev = id;
  }
}
