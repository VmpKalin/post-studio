import { describe, expect, it } from 'vitest';
import { createDocument, createImageLayer, createTextLayer, flattenArtboard } from '@/core/doc';
import { addLayer } from '@/core/ops';
import type { AssetMeta, ImageLayer, PostDocument, TextLayer } from '@/core/types';
import { produce } from 'immer';
import { DEFAULT_BRAND_KIT, resolveBrandTheme } from '../brand';
import { buildScratch } from '../engine';
import { EMPTY_CONTENT } from '../types';
import { exportTemplatesFile, importTemplatesFile } from './archive';
import {
  autoSlots,
  captureArtboard,
  requiredAssetIds,
  userTemplateSpec,
  type UserTemplateRecord,
} from './model';
import { MemoryTemplateStore, renameTemplate } from './storage';

const theme = resolveBrandTheme(DEFAULT_BRAND_KIT);
const meta = (id: string, w = 1200, h = 800): AssetMeta => ({
  id,
  name: id,
  mime: 'image/png',
  width: w,
  height: h,
  bytes: 4,
});

/** A design: background photo slot, logo (design image), title, caption and a handle. */
function sampleDoc(): PostDocument {
  const base = createDocument({ formatId: 'ig-square' });
  return produce(base, (d) => {
    const ab = d.artboards[0]!;
    d.assets.photo = meta('photo');
    d.assets.logo = meta('logo', 200, 100);
    addLayer(d, createImageLayer(ab.id, 'photo', { x: 0, y: 0, width: 1080, height: 700 }, 'Hero'));
    const logo = createImageLayer(ab.id, 'logo', { x: 40, y: 980, width: 120, height: 60 }, 'Logo');
    logo.role = 'tpl-logo';
    addLayer(d, logo);
    addLayer(
      d,
      createTextLayer(ab.id, { x: 40, y: 740, width: 1000, height: 100 }, 'Old title', { fontSize: 60 }),
    );
    addLayer(
      d,
      createTextLayer(ab.id, { x: 40, y: 860, width: 1000, height: 60 }, 'Caption', { fontSize: 30 }),
    );
    const handle = createTextLayer(ab.id, { x: 700, y: 990, width: 340, height: 40 }, '@me', {
      fontSize: 28,
    });
    handle.role = 'tpl-handle';
    addLayer(d, handle);
  });
}

async function saveSample(store: MemoryTemplateStore, uncheck: string[] = []): Promise<UserTemplateRecord> {
  const doc = sampleDoc();
  const abId = doc.artboards[0]!.id;
  const slots = autoSlots(doc, abId).map((s) => (uncheck.includes(s.sample) ? { ...s, enabled: false } : s));
  const rec = captureArtboard(doc, abId, { name: 'Promo', slots, now: 1000 });
  const assets = requiredAssetIds(doc, abId, rec.slots).map((id) => ({
    meta: doc.assets[id]!,
    blob: new Blob([id], { type: 'image/png' }),
  }));
  const full: UserTemplateRecord = { ...rec, assets, thumbnail: new Blob(['thumb'], { type: 'image/jpeg' }) };
  await store.put(full);
  return full;
}

describe('autoSlots', () => {
  it('marks text and image layers, with logo and handle off by default', () => {
    const doc = sampleDoc();
    const slots = autoSlots(doc, doc.artboards[0]!.id);
    expect(slots.map((s) => [s.kind, s.key, s.enabled])).toEqual([
      ['photo', 'photo1', true],
      ['photo', 'photo2', false],
      ['text', 'text1', true],
      ['text', 'text2', true],
      ['text', 'text3', false],
    ]);
    expect(slots[0]!.label).toBe('Hero');
  });

  it('keeps keys and labels of existing template slots', () => {
    const doc = produce(sampleDoc(), (d) => {
      const title = Object.values(d.layers).find((l) => l.type === 'text')!;
      title.slot = { kind: 'text', key: 'title', label: 'Headline' };
    });
    const s = autoSlots(doc, doc.artboards[0]!.id).find((x) => x.key === 'title')!;
    expect(s.label).toBe('Headline');
  });
});

describe('user template save / load round trip', () => {
  it('stores only design assets, not slot photos', async () => {
    const store = new MemoryTemplateStore();
    const rec = await saveSample(store);
    expect(rec.assets.map((a) => a.meta.id)).toEqual(['logo']);
    expect(rec.slots.map((s) => s.key)).toEqual(['photo1', 'text1', 'text2']);
    expect(rec.layers.find((l) => l.slot?.key === 'text1')).toMatchObject({
      type: 'text',
      text: 'Old title',
    });
  });

  it('builds the saved design with new content in one draft', async () => {
    const store = new MemoryTemplateStore();
    const saved = await saveSample(store);
    const rec = (await store.get(saved.id))!;
    const spec = userTemplateSpec(rec, { logo: meta('logo-new', 200, 100) });
    expect(spec.label).toBe('Promo');
    expect(spec.slots({}).map((s) => s.key)).toEqual(['photo1', 'text1', 'text2']);
    expect(spec.defaults({})).toEqual({ text1: 'Old title', text2: 'Caption' });

    const content = {
      ...EMPTY_CONTENT,
      text: { text1: 'New title' },
      photos: { photo1: meta('fresh', 800, 800) },
    };
    const { doc, result } = buildScratch(spec, { formatId: 'ig-square' }, { theme, content });
    const ids = flattenArtboard(doc, result.artboardIds[0]!);
    expect(ids).toHaveLength(5);
    const layers = ids.map((id) => doc.layers[id]!);
    // New ids, slots kept.
    for (const l of layers) expect(rec.layers.map((x) => x.id)).not.toContain(l.id);
    const photo = layers.find((l) => l.slot?.key === 'photo1') as ImageLayer;
    expect(photo.assetId).toBe('fresh');
    expect(photo.transform).toMatchObject({ x: 0, y: 0, width: 1080, height: 700 });
    // Cover crop of a square photo into a wide box.
    expect(photo.crop.width).toBe(1);
    expect(photo.crop.height).toBeLessThan(1);
    expect((layers.find((l) => l.slot?.key === 'text1') as TextLayer).text).toBe('New title');
    expect((layers.find((l) => l.slot?.key === 'text2') as TextLayer).text).toBe('Caption');
    const logo = layers.find((l) => l.role === 'tpl-logo') as ImageLayer;
    expect(logo.assetId).toBe('logo-new');
    expect(doc.assets['logo-new']).toBeTruthy();
    expect(doc.assets.fresh).toBeTruthy();
  });

  it('turns an unfilled photo slot into a placeholder and drops missing design images', async () => {
    const store = new MemoryTemplateStore();
    const rec = await saveSample(store);
    const { doc, result } = buildScratch(
      userTemplateSpec(rec, {}),
      { formatId: 'ig-square' },
      { theme, content: EMPTY_CONTENT },
    );
    const layers = flattenArtboard(doc, result.artboardIds[0]!).map((id) => doc.layers[id]!);
    expect(layers.find((l) => l.slot?.key === 'photo1')?.type).toBe('shape');
    expect(layers.some((l) => l.role === 'tpl-logo')).toBe(false);
  });

  it('scales into a different artboard size', async () => {
    const store = new MemoryTemplateStore();
    const rec = await saveSample(store);
    const { doc, result } = buildScratch(
      userTemplateSpec(rec),
      { formatId: 'ig-story' },
      { theme, content: EMPTY_CONTENT },
    );
    const title = flattenArtboard(doc, result.artboardIds[0]!)
      .map((id) => doc.layers[id]!)
      .find((l) => l.slot?.key === 'text1') as TextLayer;
    expect(title.fontSize).toBe(60);
    expect(title.transform.y).toBeCloseTo((1920 - 1080) / 2 + 740);
  });

  it('re-highlights code slots with spans', async () => {
    const doc = produce(sampleDoc(), (d) => {
      const t = Object.values(d.layers).find((l) => l.type === 'text') as TextLayer;
      t.text = 'const a = 1;';
      t.color = '#ffffff';
      t.spans = [{ start: 0, end: 5, color: '#c678dd' }];
    });
    const abId = doc.artboards[0]!.id;
    const rec = {
      ...captureArtboard(doc, abId, { name: 'Code', slots: autoSlots(doc, abId) }),
      assets: [],
      thumbnail: null,
    };
    const spec = userTemplateSpec(rec);
    expect(spec.slots({}).find((s) => s.key === 'text1')?.code).toBe(true);
    const built = buildScratch(
      spec,
      { formatId: 'ig-square' },
      {
        theme,
        content: { ...EMPTY_CONTENT, text: { text1: 'def f(x):\n    return None' } },
      },
    ).doc;
    const code = Object.values(built.layers).find((l) => l.slot?.key === 'text1') as TextLayer;
    expect(code.spans!.length).toBeGreaterThan(1);
    expect(code.spans![0]).toMatchObject({ start: 0, end: 3 });
  });

  it('lists newest first, renames and deletes', async () => {
    const store = new MemoryTemplateStore();
    const a = await saveSample(store);
    await store.put({ ...a, id: 'b', name: 'Second', updatedAt: 5000 });
    expect((await store.list()).map((r) => r.name)).toEqual(['Second', 'Promo']);
    expect(await renameTemplate(store, a.id, '  Renamed ')).toBe(true);
    expect((await store.get(a.id))!.name).toBe('Renamed');
    expect(await renameTemplate(store, a.id, '  ')).toBe(false);
    await store.delete('b');
    expect((await store.list()).map((r) => r.id)).toEqual([a.id]);
  });

  it('exports and imports templates as a file with new ids', async () => {
    const store = new MemoryTemplateStore();
    const rec = await saveSample(store);
    const file = await exportTemplatesFile([rec]);
    const [back] = await importTemplatesFile(file, 42);
    expect(back!.id).not.toBe(rec.id);
    expect(back!.name).toBe('Promo');
    expect(back!.layers).toEqual(rec.layers);
    expect(back!.slots).toEqual(rec.slots);
    expect(back!.assets[0]!.meta).toEqual(rec.assets[0]!.meta);
    expect(await back!.assets[0]!.blob.text()).toBe('logo');
    expect(await back!.thumbnail!.text()).toBe('thumb');
    await expect(importTemplatesFile(new Blob(['nope']))).rejects.toThrow();
  });
});
