/**
 * Draft mutators: small, composable functions that change an Immer draft of a PostDocument.
 * Use them inside `store.apply(label, (d) => ...)` so every change becomes an undoable command.
 */
import type { Draft } from 'immer';
import { t } from '@/i18n';
import { newId } from './ids';
import {
  createArtboard,
  createGroupLayer,
  descendantsOf,
  getArtboard,
  layerBounds,
  siblingsOf,
  unionRects,
} from './doc';
import type { Artboard, Id, Layer, PostDocument, Rect } from './types';

type D = Draft<PostDocument>;

/** Keys that are layout, not content. Not propagated across linked layers. */
const NON_CONTENT_KEYS = new Set([
  'id',
  'artboardId',
  'parentId',
  'transform',
  'linkId',
  'name',
  'children',
  'locked',
]);

export function addLayer(d: D, layer: Layer, opts: { parentId?: Id | null; index?: number } = {}): void {
  const parentId = opts.parentId ?? null;
  const l = { ...layer, parentId } as Layer;
  d.layers[l.id] = l as Draft<Layer>;
  const list = parentId
    ? (d.layers[parentId] as Draft<Extract<Layer, { type: 'group' }>>).children
    : getArtboard(d as PostDocument, l.artboardId)!.children;
  const idx = opts.index ?? list.length;
  list.splice(idx, 0, l.id);
}

export function removeLayers(d: D, ids: Id[]): void {
  for (const id of ids) {
    const l = d.layers[id];
    if (!l) continue;
    for (const desc of descendantsOf(d as PostDocument, id)) delete d.layers[desc];
    const sibs = siblingsOf(d as PostDocument, l as Layer);
    const i = sibs.indexOf(id);
    if (i >= 0) sibs.splice(i, 1);
    delete d.layers[id];
  }
}

/** Size-like props scaled (not copied) when propagated to linked layers on artboards of other sizes. */
const SCALED_KEYS = new Set(['fontSize', 'cornerRadius', 'letterSpacing', 'amount']);
const SCALED_NESTED_KEYS = new Set(['width', 'paddingX', 'paddingY', 'radius', 'blur', 'offsetX', 'offsetY']);

/** Scale factor from the source layer's artboard to the target layer's artboard. */
function linkScale(d: D, from: Layer, to: Layer): number {
  if (from.artboardId === to.artboardId) return 1;
  const a = getArtboard(d as PostDocument, from.artboardId);
  const b = getArtboard(d as PostDocument, to.artboardId);
  if (!a || !b) return 1;
  return Math.min(b.width / a.width, b.height / a.height);
}

function scaledValue(k: string, v: unknown, s: number, keys: Set<string>): unknown {
  return s !== 1 && typeof v === 'number' && keys.has(k) ? v * s : v;
}

/**
 * Shallow-merge a patch into a layer. Nested objects (transform, shadow, ...) must be passed whole
 * or use updateNested. Content changes propagate to linked layers; size-like values are scaled
 * by the ratio between the artboards.
 */
export function updateLayer<T extends Layer>(d: D, id: Id, patch: Partial<T>): void {
  const l = d.layers[id];
  if (!l) return;
  Object.assign(l, patch);
  if (!l.linkId) return;
  const entries = Object.entries(patch).filter(([k]) => !NON_CONTENT_KEYS.has(k));
  if (!entries.length) return;
  for (const other of Object.values(d.layers)) {
    if (other.id === id || other.linkId !== l.linkId || other.type !== l.type) continue;
    const s = linkScale(d, l as Layer, other as Layer);
    const target = other as unknown as Record<string, unknown>;
    for (const [k, v] of entries) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        target[k] = Object.fromEntries(
          Object.entries(v as Record<string, unknown>).map(([nk, nv]) => [
            nk,
            scaledValue(nk, nv, s, SCALED_NESTED_KEYS),
          ]),
        );
      } else {
        target[k] = scaledValue(k, v, s, SCALED_KEYS);
      }
    }
  }
}

/** Merge a patch into a nested object of a layer, e.g. updateNested(d, id, 'transform', { x: 10 }). */
export function updateNested(d: D, id: Id, key: string, patch: Record<string, unknown>): void {
  const l = d.layers[id] as unknown as Record<string, Record<string, unknown>> | undefined;
  if (!l || typeof l[key] !== 'object') return;
  Object.assign(l[key]!, patch);
  const src = l as unknown as Layer;
  if (!src.linkId || NON_CONTENT_KEYS.has(key)) return;
  for (const other of Object.values(d.layers) as unknown as Record<string, Record<string, unknown>>[]) {
    const o = other as unknown as Layer;
    if (o.id === id || o.linkId !== src.linkId || typeof other[key] !== 'object') continue;
    const s = linkScale(d, src, o);
    for (const [nk, nv] of Object.entries(patch))
      other[key]![nk] = scaledValue(nk, nv, s, SCALED_NESTED_KEYS);
  }
}

/** Move layers (and group descendants) by a delta in artboard px. */
export function translateLayers(d: D, ids: Id[], dx: number, dy: number): void {
  const all = new Set<Id>();
  for (const id of ids) {
    all.add(id);
    for (const c of descendantsOf(d as PostDocument, id)) all.add(c);
  }
  for (const id of all) {
    const l = d.layers[id];
    if (!l || l.type === 'group') continue;
    l.transform.x += dx;
    l.transform.y += dy;
  }
  syncGroupBounds(d, ids);
}

/**
 * Recompute stored transforms of groups from their children (groups are logical containers).
 * Deepest groups first, so nested groups and their ancestors are all up to date.
 * `ids` is accepted for API compatibility; every group is refreshed (cheap: groups are few).
 */
export function syncGroupBounds(d: D, _ids?: Id[]): void {
  const depth = (l: Layer): number =>
    l.parentId && d.layers[l.parentId] ? 1 + depth(d.layers[l.parentId] as Layer) : 0;
  const groups = Object.values(d.layers)
    .filter((l) => l.type === 'group')
    .sort((a, b) => depth(b as Layer) - depth(a as Layer));
  for (const g of groups) {
    const b = layerBounds(d as PostDocument, g.id);
    if (!b) continue;
    const t = g.transform;
    if (t.x !== b.x || t.y !== b.y || t.width !== b.width || t.height !== b.height || t.rotation !== 0)
      Object.assign(t, { x: b.x, y: b.y, width: b.width, height: b.height, rotation: 0 });
  }
}

export type ReorderTo = 'up' | 'down' | 'top' | 'bottom';

export function reorderLayer(d: D, id: Id, to: ReorderTo | number): void {
  const l = d.layers[id];
  if (!l) return;
  const sibs = siblingsOf(d as PostDocument, l as Layer);
  const i = sibs.indexOf(id);
  if (i < 0) return;
  sibs.splice(i, 1);
  let j: number;
  if (typeof to === 'number') j = to;
  else if (to === 'up') j = i + 1;
  else if (to === 'down') j = i - 1;
  else if (to === 'top') j = sibs.length;
  else j = 0;
  j = Math.max(0, Math.min(sibs.length, j));
  sibs.splice(j, 0, id);
}

/** Move a layer to another container (artboard root or group) at an index. */
export function moveLayerTo(d: D, id: Id, parentId: Id | null, index: number): void {
  const l = d.layers[id];
  if (!l) return;
  if (parentId === id || (parentId && descendantsOf(d as PostDocument, id).includes(parentId))) return;
  const from = siblingsOf(d as PostDocument, l as Layer);
  const i = from.indexOf(id);
  if (i >= 0) from.splice(i, 1);
  l.parentId = parentId;
  const to = parentId
    ? (d.layers[parentId] as Draft<Extract<Layer, { type: 'group' }>>).children
    : getArtboard(d as PostDocument, l.artboardId)!.children;
  to.splice(Math.max(0, Math.min(to.length, index)), 0, id);
  syncGroupBounds(d);
}

/** Group layers that share a parent. Returns the new group id or null. */
export function groupLayers(d: D, ids: Id[]): Id | null {
  const layers = ids.map((id) => d.layers[id]).filter(Boolean) as Draft<Layer>[];
  if (!layers.length) return null;
  const first = layers[0]!;
  const parentId = first.parentId;
  const sibs = siblingsOf(d as PostDocument, first as Layer);
  const ordered = sibs.filter((s) => ids.includes(s));
  if (ordered.length !== layers.length) return null; // must share a parent
  const topIndex = Math.max(...ordered.map((s) => sibs.indexOf(s)));
  const rect = unionRects(
    ordered.map((s) => layerBounds(d as PostDocument, s)).filter((r): r is Rect => !!r),
  )!;
  const group = createGroupLayer(first.artboardId, [], rect);
  for (const s of ordered) sibs.splice(sibs.indexOf(s), 1);
  const insertAt = topIndex - ordered.length + 1;
  d.layers[group.id] = { ...group, parentId } as Draft<Layer>;
  sibs.splice(Math.max(0, insertAt), 0, group.id);
  const g = d.layers[group.id] as Draft<Extract<Layer, { type: 'group' }>>;
  for (const s of ordered) {
    g.children.push(s);
    d.layers[s]!.parentId = group.id;
  }
  return group.id;
}

export function ungroup(d: D, groupId: Id): Id[] {
  const g = d.layers[groupId];
  if (!g || g.type !== 'group') return [];
  const sibs = siblingsOf(d as PostDocument, g as Layer);
  const i = sibs.indexOf(groupId);
  const kids = [...g.children];
  sibs.splice(i, 1, ...kids);
  for (const k of kids) {
    const kl = d.layers[k];
    if (kl) {
      kl.parentId = g.parentId;
      kl.opacity *= g.opacity;
      if (!g.visible) kl.visible = false;
    }
  }
  delete d.layers[groupId];
  return kids;
}

/** Deep-copy layers (with descendants) into an artboard. Returns new top-level ids. */
export function duplicateLayers(
  d: D,
  ids: Id[],
  opts: { artboardId?: Id; offset?: { x: number; y: number }; link?: boolean; scale?: number } = {},
): Id[] {
  const src = d as PostDocument;
  const out: Id[] = [];
  const copy = (id: Id, parentId: Id | null, artboardId: Id): Id => {
    const l = JSON.parse(JSON.stringify(src.layers[id])) as Layer;
    const nid = newId('l');
    if (opts.link) {
      const orig = d.layers[id]!;
      if (!orig.linkId) orig.linkId = newId('lnk');
      l.linkId = orig.linkId;
    } else {
      delete l.linkId;
    }
    l.id = nid;
    l.artboardId = artboardId;
    l.parentId = parentId;
    const s = opts.scale ?? 1;
    l.transform.x = l.transform.x * s + (opts.offset?.x ?? 0);
    l.transform.y = l.transform.y * s + (opts.offset?.y ?? 0);
    l.transform.width *= s;
    l.transform.height *= s;
    if (s !== 1 && l.type === 'text') l.fontSize *= s;
    if (l.type === 'group') {
      const kids = l.children;
      l.children = [];
      d.layers[nid] = l as Draft<Layer>;
      for (const k of kids)
        (d.layers[nid] as Draft<Extract<Layer, { type: 'group' }>>).children.push(copy(k, nid, artboardId));
    } else {
      d.layers[nid] = l as Draft<Layer>;
    }
    return nid;
  };
  for (const id of ids) {
    const l = d.layers[id];
    if (!l) continue;
    const targetAb = opts.artboardId ?? l.artboardId;
    const sameContainer = targetAb === l.artboardId;
    const parentId = sameContainer ? l.parentId : null;
    const nid = copy(id, parentId, targetAb);
    const list = parentId
      ? (d.layers[parentId] as Draft<Extract<Layer, { type: 'group' }>>).children
      : getArtboard(src, targetAb)!.children;
    const at = sameContainer ? list.indexOf(id) + 1 : list.length;
    list.splice(at > 0 ? at : list.length, 0, nid);
    out.push(nid);
  }
  return out;
}

/* ---------- Artboards ---------- */

export function addArtboard(d: D, ab: Artboard, index?: number): void {
  d.artboards.splice(index ?? d.artboards.length, 0, ab as Draft<Artboard>);
}

export function removeArtboard(d: D, id: Id): void {
  if (d.artboards.length <= 1) return;
  const i = d.artboards.findIndex((a) => a.id === id);
  if (i < 0) return;
  for (const l of Object.values(d.layers)) if (l.artboardId === id) delete d.layers[l.id];
  d.artboards.splice(i, 1);
}

/**
 * Duplicate an artboard, optionally into another size. Layers are scaled uniformly to fit and centered,
 * and linked to the originals so content edits stay in sync.
 */
export function duplicateArtboard(
  d: D,
  id: Id,
  opts: { formatId?: string; width?: number; height?: number; link?: boolean } = {},
): Id | null {
  const ab = getArtboard(d as PostDocument, id);
  if (!ab) return null;
  const nb = createArtboard(opts.formatId ?? ab.formatId, t('names.copyOf', { name: ab.name }), {
    width: opts.width ?? ab.width,
    height: opts.height ?? ab.height,
  });
  nb.background = JSON.parse(JSON.stringify(ab.background));
  const i = d.artboards.findIndex((a) => a.id === id);
  addArtboard(d, nb, i + 1);
  const s = Math.min(nb.width / ab.width, nb.height / ab.height);
  const offset = { x: (nb.width - ab.width * s) / 2, y: (nb.height - ab.height * s) / 2 };
  duplicateLayers(d, [...ab.children], { artboardId: nb.id, link: opts.link ?? true, scale: s, offset });
  return nb.id;
}

export function resizeArtboard(
  d: D,
  id: Id,
  width: number,
  height: number,
  formatId = 'custom',
  scaleContent = true,
): void {
  const ab = d.artboards.find((a) => a.id === id);
  if (!ab) return;
  if (scaleContent) {
    const s = Math.min(width / ab.width, height / ab.height);
    const ox = (width - ab.width * s) / 2;
    const oy = (height - ab.height * s) / 2;
    for (const l of Object.values(d.layers)) {
      if (l.artboardId !== id) continue;
      l.transform.x = l.transform.x * s + ox;
      l.transform.y = l.transform.y * s + oy;
      l.transform.width *= s;
      l.transform.height *= s;
      if (l.type === 'text') l.fontSize *= s;
    }
  }
  ab.width = width;
  ab.height = height;
  ab.formatId = formatId;
}
