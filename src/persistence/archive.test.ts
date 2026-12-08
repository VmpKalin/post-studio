import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createDocument, createImageLayer } from '@/core/doc';
import type { AssetMeta, PostDocument } from '@/core/types';
import { ArchiveError, packProject, unpackProject, validateDocument } from './archive';

function sampleDoc(): { doc: PostDocument; meta: AssetMeta } {
  const doc = createDocument({ name: 'Мій пост' });
  const meta: AssetMeta = {
    id: 'a_photo1',
    name: 'photo',
    mime: 'image/jpeg',
    width: 4000,
    height: 3000,
    bytes: 4,
  };
  const ab = doc.artboards[0]!;
  const layer = createImageLayer(ab.id, meta.id, { x: 0, y: 0, width: 1080, height: 810 });
  doc.layers[layer.id] = layer;
  ab.children.push(layer.id);
  doc.assets[meta.id] = meta;
  return { doc, meta };
}

const errCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ArchiveError ? e.code : 'other';
  }
  return null;
};

describe('.poststudio archive', () => {
  it('roundtrips document, history and asset bytes', () => {
    const { doc, meta } = sampleDoc();
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const extra: AssetMeta = { ...meta, id: 'a_undone', mime: 'image/png' };
    const history = {
      past: [{ label: 'Додати фото', patches: [], inverse: [], ts: 1 }],
      future: [],
    };
    const zip = packProject({
      doc,
      history,
      assets: [
        { meta, bytes },
        { meta: extra, bytes: new Uint8Array([1, 2, 3]) },
      ],
    });
    const out = unpackProject(zip);
    expect(out.doc).toEqual(doc);
    expect(out.history).toEqual(history);
    expect(out.manifest).toMatchObject({ format: 'poststudio', version: 1, name: 'Мій пост' });
    expect(out.missingAssets).toEqual([]);
    const byId = Object.fromEntries(out.assets.map((a) => [a.meta.id, a]));
    expect([...byId.a_photo1!.bytes]).toEqual([...bytes]);
    expect(byId.a_undone!.meta.mime).toBe('image/png');
    expect([...byId.a_undone!.bytes]).toEqual([1, 2, 3]);
  });

  it('stores assets under assets/<id>.<ext>', async () => {
    const { doc, meta } = sampleDoc();
    const zip = packProject({ doc, history: null, assets: [{ meta, bytes: new Uint8Array([1]) }] });
    const { unzipSync } = await import('fflate');
    const names = Object.keys(unzipSync(zip)).sort();
    expect(names).toEqual(['assets/a_photo1.jpg', 'manifest.json', 'project.json']);
  });

  it('works without history and reports missing assets', () => {
    const { doc } = sampleDoc();
    const out = unpackProject(packProject({ doc, history: null, assets: [] }));
    expect(out.history).toBeNull();
    expect(out.missingAssets).toEqual(['a_photo1']);
  });

  it('rejects files that are not zips', () => {
    expect(errCode(() => unpackProject(new Uint8Array([1, 2, 3, 4, 5])))).toBe('not-zip');
  });

  it('rejects zips without a poststudio manifest', () => {
    const zip = zipSync({ 'readme.txt': strToU8('hello') });
    expect(errCode(() => unpackProject(zip))).toBe('not-poststudio');
  });

  it('rejects newer versions', () => {
    const zip = zipSync({ 'manifest.json': strToU8(JSON.stringify({ format: 'poststudio', version: 99 })) });
    expect(errCode(() => unpackProject(zip))).toBe('newer-version');
  });

  it('rejects broken documents', () => {
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify({ format: 'poststudio', version: 1 })),
      'project.json': strToU8(JSON.stringify({ version: 1, id: 'x', artboards: [] })),
    });
    expect(errCode(() => unpackProject(zip))).toBe('corrupt');
    const bad = zipSync({
      'manifest.json': strToU8(JSON.stringify({ format: 'poststudio', version: 1 })),
      'project.json': strToU8('{not json'),
    });
    expect(errCode(() => unpackProject(bad))).toBe('corrupt');
  });

  it('validateDocument accepts real documents', () => {
    expect(validateDocument(sampleDoc().doc)).toBe(true);
    expect(validateDocument(null)).toBe(false);
    expect(validateDocument({ ...sampleDoc().doc, layers: { x: { id: 'x' } } })).toBe(false);
  });
});
