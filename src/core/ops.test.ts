import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { createDocument, createShapeLayer, createTextLayer, flattenArtboard, layerBounds } from './doc';
import {
  addLayer,
  duplicateArtboard,
  duplicateLayers,
  groupLayers,
  moveLayerTo,
  removeLayers,
  reorderLayer,
  resizeArtboard,
  translateLayers,
  ungroup,
  updateLayer,
} from './ops';
import type { GroupLayer, PostDocument, TextLayer } from './types';

function docWith3() {
  const doc = createDocument();
  const ab = doc.artboards[0]!.id;
  const a = createShapeLayer(ab, 'rect', { x: 0, y: 0, width: 10, height: 10 });
  const b = createShapeLayer(ab, 'ellipse', { x: 20, y: 20, width: 10, height: 10 });
  const c = createTextLayer(ab, { x: 50, y: 50, width: 100, height: 40 }, 'Hi');
  const d = produce(doc, (x) => {
    addLayer(x, a);
    addLayer(x, b);
    addLayer(x, c);
  });
  return { doc: d, ab, a, b, c };
}

describe('ops', () => {
  it('reorders layers', () => {
    const { doc, ab, a, b, c } = docWith3();
    const d = produce(doc, (x) => reorderLayer(x, a.id, 'top'));
    expect(d.artboards[0]!.children).toEqual([b.id, c.id, a.id]);
    const d2 = produce(d, (x) => reorderLayer(x, a.id, 'down'));
    expect(d2.artboards[0]!.children).toEqual([b.id, a.id, c.id]);
    expect(ab).toBeTruthy();
  });

  it('groups and ungroups keeping order', () => {
    const { doc, a, b, c } = docWith3();
    let gid = '';
    const d = produce(doc, (x) => {
      gid = groupLayers(x, [a.id, b.id])!;
    });
    expect(d.artboards[0]!.children).toEqual([gid, c.id]);
    const g = d.layers[gid] as GroupLayer;
    expect(g.children).toEqual([a.id, b.id]);
    expect(d.layers[a.id]!.parentId).toBe(gid);
    expect(layerBounds(d, gid)).toEqual({ x: 0, y: 0, width: 30, height: 30 });
    expect(flattenArtboard(d, d.artboards[0]!.id)).toEqual([gid, a.id, b.id, c.id]);

    const u = produce(d, (x) => void ungroup(x, gid));
    expect(u.artboards[0]!.children).toEqual([a.id, b.id, c.id]);
    expect(u.layers[gid]).toBeUndefined();
    expect(u.layers[a.id]!.parentId).toBeNull();
  });

  it('moves a group with its children', () => {
    const { doc, a, b } = docWith3();
    let gid = '';
    let d = produce(doc, (x) => {
      gid = groupLayers(x, [a.id, b.id])!;
    });
    d = produce(d, (x) => translateLayers(x, [gid], 5, 7));
    expect(d.layers[a.id]!.transform.x).toBe(5);
    expect(d.layers[b.id]!.transform.y).toBe(27);
    expect(d.layers[gid]!.transform.x).toBe(5);
  });

  it('removes a group with descendants', () => {
    const { doc, a, b, c } = docWith3();
    let gid = '';
    let d = produce(doc, (x) => {
      gid = groupLayers(x, [a.id, b.id])!;
    });
    d = produce(d, (x) => removeLayers(x, [gid]));
    expect(Object.keys(d.layers)).toEqual([c.id]);
  });

  it('moves a layer into a group and refuses cycles', () => {
    const { doc, a, b, c } = docWith3();
    let gid = '';
    let d = produce(doc, (x) => {
      gid = groupLayers(x, [a.id, b.id])!;
    });
    d = produce(d, (x) => moveLayerTo(x, c.id, gid, 0));
    expect((d.layers[gid] as GroupLayer).children).toEqual([c.id, a.id, b.id]);
    const same = produce(d, (x) => moveLayerTo(x, gid, gid, 0));
    expect(same).toBe(d);
  });

  it('propagates content edits to linked layers but not transforms', () => {
    const { doc, c } = docWith3();
    let d: PostDocument = produce(doc, (x) => {
      const abId = duplicateArtboard(x, x.artboards[0]!.id, { formatId: 'ig-story', link: true })!;
      expect(abId).toBeTruthy();
    });
    const copies = Object.values(d.layers).filter((l) => l.linkId && l.id !== c.id && l.type === 'text');
    expect(copies).toHaveLength(1);
    const copy = copies[0] as TextLayer;
    d = produce(d, (x) => {
      updateLayer<TextLayer>(x, c.id, { text: 'Changed' });
      x.layers[c.id]!.transform.x = 999;
    });
    expect((d.layers[copy.id] as TextLayer).text).toBe('Changed');
    expect(d.layers[copy.id]!.transform.x).not.toBe(999);
  });

  it('duplicates layers next to originals with new ids', () => {
    const { doc, a } = docWith3();
    let ids: string[] = [];
    const d = produce(doc, (x) => {
      ids = duplicateLayers(x, [a.id], { offset: { x: 20, y: 20 } });
    });
    expect(ids).toHaveLength(1);
    expect(d.artboards[0]!.children[1]).toBe(ids[0]);
    expect(d.layers[ids[0]!]!.transform.x).toBe(20);
  });

  it('resizes an artboard scaling content to fit', () => {
    const { doc, c } = docWith3();
    const ab = doc.artboards[0]!;
    const d = produce(doc, (x) => resizeArtboard(x, ab.id, ab.width / 2, ab.height / 2));
    expect(d.artboards[0]!.width).toBe(ab.width / 2);
    expect((d.layers[c.id] as TextLayer).fontSize).toBe(c.fontSize / 2);
  });
});

describe('serialization', () => {
  it('round-trips a document through JSON unchanged', () => {
    const { doc } = docWith3();
    const json = JSON.stringify(doc);
    expect(JSON.parse(json)).toEqual(doc);
  });
});

describe('linked layers across sizes', () => {
  it('scales size-like props by the artboard ratio', () => {
    const { doc, c } = docWith3();
    let d: PostDocument = produce(doc, (x) => {
      duplicateArtboard(x, x.artboards[0]!.id, { width: 540, height: 675, link: true });
    });
    const copy = Object.values(d.layers).find(
      (l) => l.linkId && l.id !== c.id && l.type === 'text',
    ) as TextLayer;
    d = produce(d, (x) => updateLayer<TextLayer>(x, c.id, { fontSize: 100, text: 'Big' }));
    const updated = d.layers[copy.id] as TextLayer;
    expect(updated.text).toBe('Big');
    expect(updated.fontSize).toBeCloseTo(50);
    d = produce(d, (x) =>
      updateLayer<TextLayer>(x, c.id, {
        shadow: { enabled: true, color: '#000', blur: 20, offsetX: 0, offsetY: 10 },
      }),
    );
    expect((d.layers[copy.id] as TextLayer).shadow.blur).toBeCloseTo(10);
  });
});
