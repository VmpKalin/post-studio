import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createDocument, createShapeLayer } from '@/core/doc';
import { addLayer, groupLayers } from '@/core/ops';
import type { PostDocument } from '@/core/types';
import { buildLayerRows, isInvalidDrop, moveLayersRelative, rangeBetween, zoneFromFraction } from './tree';

function setup() {
  let doc = createDocument();
  const ab = doc.artboards[0]!.id;
  const r = { x: 0, y: 0, width: 10, height: 10 };
  const a = createShapeLayer(ab, 'rect', r);
  const b = createShapeLayer(ab, 'rect', r);
  const c = createShapeLayer(ab, 'rect', r);
  const e = createShapeLayer(ab, 'rect', r);
  let gid = '';
  doc = produce(doc, (d) => {
    addLayer(d, a);
    addLayer(d, b);
    addLayer(d, c);
    addLayer(d, e);
    gid = groupLayers(d, [b.id, c.id])!;
  });
  return { doc, ab, a: a.id, b: b.id, c: c.id, e: e.id, g: gid };
}

const children = (doc: PostDocument, ab: string) => doc.artboards.find((x) => x.id === ab)!.children;

describe('buildLayerRows', () => {
  it('lists topmost first with group children indented', () => {
    const { doc, ab, a, b, c, e, g } = setup();
    const rows = buildLayerRows(doc, ab, new Set());
    expect(rows.map((r) => r.id)).toEqual([e, g, c, b, a]);
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 1, 0]);
    expect(rangeBetween(rows, a, g)).toEqual([g, c, b, a]);
  });
  it('hides children of collapsed groups', () => {
    const { doc, ab, a, e, g } = setup();
    expect(buildLayerRows(doc, ab, new Set([g])).map((r) => r.id)).toEqual([e, g, a]);
  });
});

describe('moveLayersRelative', () => {
  it('moves a layer above another at root', () => {
    const { doc, ab, a, e, g } = setup();
    const next = produce(doc, (d) => moveLayersRelative(d, [a], e, 'above'));
    expect(children(next, ab)).toEqual([g, e, a]);
  });
  it('moves a layer below another at root', () => {
    const { doc, ab, a, e, g } = setup();
    const next = produce(doc, (d) => moveLayersRelative(d, [e], g, 'below'));
    expect(children(next, ab)).toEqual([a, e, g]);
  });
  it('moves into a group (top of the group) and out again', () => {
    const { doc, ab, a, b, c, e, g } = setup();
    const inside = produce(doc, (d) => moveLayersRelative(d, [e], g, 'inside'));
    const grp = inside.layers[g] as Extract<PostDocument['layers'][string], { type: 'group' }>;
    expect(grp.children).toEqual([b, c, e]);
    expect(inside.layers[e]!.parentId).toBe(g);
    const out = produce(inside, (d) => moveLayersRelative(d, [b], a, 'below'));
    expect(children(out, ab)).toEqual([b, a, g]);
    expect(out.layers[b]!.parentId).toBeNull();
  });
  it('keeps the relative order of several moved layers', () => {
    const { doc, ab, a, e, g } = setup();
    const next = produce(doc, (d) => moveLayersRelative(d, [e, a], g, 'below'));
    expect(children(next, ab)).toEqual([a, e, g]);
  });
  it('rejects dropping a group into its own child', () => {
    const { doc, b, g } = setup();
    expect(isInvalidDrop(doc, [g], b, 'above')).toBe(true);
    expect(zoneFromFraction(0.5, true)).toBe('inside');
    expect(zoneFromFraction(0.9, false)).toBe('below');
  });
});
