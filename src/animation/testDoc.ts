/** Test helpers: a document with one 1000 x 1000 artboard. Only imported by *.test.ts files. */
import { produce } from 'immer';
import { createDocument } from '@/core/doc';
import { addLayer } from '@/core/ops';
import type { Layer, PostDocument } from '@/core/types';

export function docWith(layers: Layer[], opts: { parents?: Record<string, string> } = {}): PostDocument {
  const doc = createDocument();
  const ab = doc.artboards[0]!;
  return produce(doc, (d) => {
    d.artboards[0]!.width = 1000;
    d.artboards[0]!.height = 1000;
    for (const l of layers) {
      const parentId = opts.parents?.[l.id] ?? null;
      addLayer(d, { ...l, artboardId: ab.id }, { parentId });
    }
  });
}

export const abId = (doc: PostDocument) => doc.artboards[0]!.id;
