/** Apply helpers for the properties panel. Every change is one undoable command; gestures merge by key. */
import type { Draft } from 'immer';
import { descendantsOf, layerBounds, unionRects } from '@/core/doc';
import { syncGroupBounds, translateLayers, updateLayer, updateNested } from '@/core/ops';
import { editor } from '@/core/store';
import type { Id, Layer, PostDocument, Rect } from '@/core/types';
import { t } from '@/i18n';
import { alignDeltas, distributeDeltas, mapRect, type AlignMode } from './align';

type D = Draft<PostDocument>;

const key = (ids: Id[], prop: string) => `props:${ids.join(',')}:${prop}`;

/** Run a recipe over several layers as one command. */
export function editLayers(
  ids: Id[],
  prop: string,
  fn: (d: D, id: Id) => void,
  label = t('ui.cmd.edit'),
): void {
  if (!ids.length) return;
  editor().apply(
    label,
    (d) => {
      for (const id of ids) fn(d, id);
    },
    { mergeKey: key(ids, prop) },
  );
}

/** Shallow patch (content props propagate to linked layers). */
export function setProps(
  ids: Id[],
  patch: Record<string, unknown>,
  prop = Object.keys(patch).join('+'),
): void {
  editLayers(ids, prop, (d, id) => updateLayer(d, id, patch as Partial<Layer>));
}

/** Patch a nested object (adjustments, pill, ...). */
export function setNested(ids: Id[], nested: string, patch: Record<string, unknown>, prop = nested): void {
  editLayers(ids, `${nested}.${prop}`, (d, id) => updateNested(d, id, nested, patch));
}

/** The shared value of a prop across layers, or null when values differ. */
export function common<T>(layers: Layer[], get: (l: Layer) => T): T | null {
  if (!layers.length) return null;
  const v = get(layers[0]!);
  for (const l of layers) if (get(l) !== v) return null;
  return v;
}

/* ---------- Transform ---------- */

/** Move so the box x (or y) equals v. Groups move their children. */
export function setPosition(ids: Id[], axis: 'x' | 'y', v: number): void {
  editLayers(ids, `pos.${axis}`, (d, id) => {
    const l = d.layers[id];
    if (!l) return;
    const cur =
      l.type === 'group'
        ? (layerBounds(d as PostDocument, id)?.[axis] ?? l.transform[axis])
        : l.transform[axis];
    translateLayers(d, [id], axis === 'x' ? v - cur : 0, axis === 'y' ? v - cur : 0);
  });
}

/** Resize keeping the top-left corner. Groups scale their children. */
export function setSize(ids: Id[], width: number, height: number): void {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  editLayers(ids, 'size', (d, id) => {
    const l = d.layers[id];
    if (!l) return;
    if (l.type !== 'group') {
      l.transform.width = w;
      l.transform.height = h;
      return;
    }
    const from = layerBounds(d as PostDocument, id);
    if (!from) return;
    const to: Rect = { x: from.x, y: from.y, width: w, height: h };
    for (const c of descendantsOf(d as PostDocument, id)) {
      const cl = d.layers[c];
      if (!cl || cl.type === 'group') continue;
      Object.assign(cl.transform, mapRect(cl.transform, from, to));
    }
    syncGroupBounds(d);
  });
}

export function setRotation(ids: Id[], deg: number): void {
  const r = ((((deg + 180) % 360) + 360) % 360) - 180;
  editLayers(ids, 'rotation', (d, id) => {
    const l = d.layers[id];
    if (l && l.type !== 'group') l.transform.rotation = r;
  });
}

/** Mirror layers. A group mirrors its children inside its bounds. */
export function flip(ids: Id[], axis: 'x' | 'y'): void {
  editor().apply(t('ui.cmd.flip'), (d) => {
    for (const id of ids) {
      const l = d.layers[id];
      if (!l) continue;
      if (l.type !== 'group') {
        if (axis === 'x') l.transform.flipX = !l.transform.flipX;
        else l.transform.flipY = !l.transform.flipY;
        continue;
      }
      const b = layerBounds(d as PostDocument, id);
      if (!b) continue;
      for (const c of descendantsOf(d as PostDocument, id)) {
        const cl = d.layers[c];
        if (!cl || cl.type === 'group') continue;
        const tr = cl.transform;
        if (axis === 'x') {
          tr.x = b.x + b.width - (tr.x - b.x) - tr.width;
          tr.flipX = !tr.flipX;
        } else {
          tr.y = b.y + b.height - (tr.y - b.y) - tr.height;
          tr.flipY = !tr.flipY;
        }
        tr.rotation = tr.rotation ? -tr.rotation : 0;
      }
      syncGroupBounds(d);
    }
  });
}

/** Align layers to the artboard, or to the selection bounds when `toSelection`. */
export function align(
  ids: Id[],
  mode: AlignMode,
  artboard: { width: number; height: number },
  toSelection: boolean,
): void {
  const doc = editor().doc;
  const rects = ids.map((id) => layerBounds(doc, id)).filter((r): r is Rect => !!r);
  if (rects.length !== ids.length) return;
  const target = toSelection
    ? unionRects(rects)!
    : { x: 0, y: 0, width: artboard.width, height: artboard.height };
  const deltas = alignDeltas(rects, target, mode);
  editor().apply(t('ui.cmd.align'), (d) => {
    ids.forEach((id, i) => {
      const dl = deltas[i]!;
      if (dl.dx || dl.dy) translateLayers(d, [id], dl.dx, dl.dy);
    });
  });
}

export function distribute(ids: Id[], axis: 'x' | 'y'): void {
  const doc = editor().doc;
  const rects = ids.map((id) => layerBounds(doc, id)).filter((r): r is Rect => !!r);
  if (rects.length !== ids.length) return;
  const deltas = distributeDeltas(rects, axis);
  editor().apply(t('ui.cmd.distribute'), (d) => {
    ids.forEach((id, i) => {
      const dl = deltas[i]!;
      if (dl.dx || dl.dy) translateLayers(d, [id], dl.dx, dl.dy);
    });
  });
}
