import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createDocument, createImageLayer, createTextLayer } from '@/core/doc';
import { addLayer } from '@/core/ops';
import type { PhotoInfo } from '@/plugins/registry';
import { applyCollage, COLLAGE_ROLE } from './apply';
import { suggestLayouts } from './index';

describe('applyCollage', () => {
  it('replaces plain copies of the collage photos and keeps annotations and other images', () => {
    let doc = createDocument({ formatId: 'ig-square' });
    const ab = doc.artboards[0]!.id;
    const photos: PhotoInfo[] = ['a1', 'a2', 'a3'].map((id) => ({ assetId: id, width: 1200, height: 900 }));
    const imported = createImageLayer(ab, 'a1', { x: 0, y: 0, width: 1080, height: 810 });
    const other = createImageLayer(ab, 'zz', { x: 0, y: 0, width: 100, height: 100 });
    const lockedCopy = createImageLayer(ab, 'a2', { x: 0, y: 0, width: 100, height: 100 });
    lockedCopy.locked = true;
    const note = createTextLayer(ab, { x: 10, y: 10, width: 200, height: 60 }, 'hello');
    doc = produce(doc, (d) => {
      for (const p of photos)
        d.assets[p.assetId] = {
          id: p.assetId,
          name: p.assetId,
          mime: 'image/png',
          width: 1200,
          height: 900,
          bytes: 1,
        };
      for (const l of [imported, other, lockedCopy, note]) addLayer(d, l);
    });
    // Generators register themselves on first use.
    const [variant] = suggestLayouts({ photos, width: 1080, height: 1080, gap: 16, padding: 32, seed: 1 }, 1);
    expect(variant).toBeDefined();
    let cells: string[] = [];
    doc = produce(doc, (d) => {
      cells = applyCollage(d, ab, variant!, photos, {
        cornerRadius: 0,
        background: { type: 'solid', color: '#fff' },
        polaroid: false,
      });
    });
    const children = doc.artboards[0]!.children;
    expect(children).not.toContain(imported.id);
    expect(children).toEqual(expect.arrayContaining([other.id, lockedCopy.id, note.id, ...cells]));
    expect(cells.every((id) => doc.layers[id]!.role === COLLAGE_ROLE)).toBe(true);
    // Cells sit below everything else.
    expect(children.slice(0, cells.length)).toEqual(cells);
  });
});
