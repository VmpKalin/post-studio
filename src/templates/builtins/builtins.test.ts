import { describe, expect, it } from 'vitest';
import { flattenArtboard } from '@/core/doc';
import type { AssetMeta, Layer, PostDocument, TextLayer } from '@/core/types';
import { validateDocument } from '@/persistence/validate';
import { DEFAULT_BRAND_KIT, resolveBrandTheme } from '../brand';
import { buildScratch } from '../engine';
import { EMPTY_CONTENT, resolveOptions, type TemplateContent, type TemplateSpec } from '../types';
import { BUILTIN_TEMPLATES } from './index';

const FORMATS = [
  { formatId: 'ig-square', w: 1080, h: 1080 },
  { formatId: 'ig-portrait', w: 1080, h: 1350 },
  { formatId: 'ig-story', w: 1080, h: 1920 },
  { formatId: 'yt-thumb', w: 1280, h: 720 },
];

const theme = resolveBrandTheme(
  { ...DEFAULT_BRAND_KIT, handle: '@brand' },
  { logo: { id: 'logo1', name: 'logo', mime: 'image/png', width: 400, height: 100, bytes: 10 } },
);

const meta = (id: string, w = 1600, h = 1200): AssetMeta => ({
  id,
  name: id,
  mime: 'image/jpeg',
  width: w,
  height: h,
  bytes: 1000,
});

/** Every photo slot of the template filled with a distinct fake asset. */
function allPhotos(spec: TemplateSpec): TemplateContent {
  const photos: Record<string, AssetMeta> = {};
  spec
    .slots(resolveOptions(spec))
    .filter((s) => s.kind === 'photo')
    .forEach((s, i) => (photos[s.key] = meta(`asset-${s.key}`, i % 2 ? 900 : 1600, 1200)));
  return { ...EMPTY_CONTENT, photos };
}

function slotKeys(doc: PostDocument): string[] {
  return Object.values(doc.layers)
    .filter((l) => l.slot)
    .map((l) => l.slot!.key)
    .sort();
}

function checkDoc(doc: PostDocument, artboardIds: string[]): void {
  expect(validateDocument(doc)).toBe(true);
  // Tree consistency: every layer is reachable from its artboard and vice versa.
  const reachable = new Set(doc.artboards.flatMap((ab) => flattenArtboard(doc, ab.id)));
  expect(reachable.size).toBe(Object.keys(doc.layers).length);
  for (const abId of artboardIds) {
    const ab = doc.artboards.find((a) => a.id === abId)!;
    expect(ab).toBeTruthy();
    expect(ab.children.length).toBeGreaterThan(0);
    for (const id of flattenArtboard(doc, abId)) {
      const l = doc.layers[id]! as Layer;
      expect(l.artboardId).toBe(abId);
      const tr = l.transform;
      for (const v of [tr.x, tr.y, tr.width, tr.height]) expect(Number.isFinite(v)).toBe(true);
      expect(tr.width).toBeGreaterThan(0);
      expect(tr.height).toBeGreaterThan(0);
      // Inside or overlapping the artboard.
      expect(tr.x + tr.width).toBeGreaterThan(0);
      expect(tr.y + tr.height).toBeGreaterThan(0);
      expect(tr.x).toBeLessThan(ab.width);
      expect(tr.y).toBeLessThan(ab.height);
      if (l.type === 'image') expect(doc.assets[l.assetId]).toBeTruthy();
      if (l.type === 'text') {
        expect((l as TextLayer).text.length).toBeGreaterThan(0);
        expect((l as TextLayer).fontSize).toBeGreaterThanOrEqual(8);
      }
    }
  }
}

describe('built-in templates', () => {
  it('have unique ids and at least the nine required designs', () => {
    const ids = BUILTIN_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        'screenshot',
        'event-collage',
        'quote',
        'code',
        'before-after',
        'stat',
        'meetup',
        'carousel-tips',
        'youtube-thumb',
      ]),
    );
  });

  for (const spec of BUILTIN_TEMPLATES) {
    describe(spec.id, () => {
      for (const f of FORMATS) {
        it(`builds a valid design for ${f.formatId} with placeholders`, () => {
          const { doc, result } = buildScratch(
            spec,
            { formatId: f.formatId },
            { theme, content: EMPTY_CONTENT },
          );
          checkDoc(doc, result.artboardIds);
          const slots = spec.slots(resolveOptions(spec));
          // Every required slot is present in the design.
          for (const s of slots.filter((x) => !x.optional)) expect(slotKeys(doc)).toContain(s.key);
          // No slot the template does not declare.
          for (const k of slotKeys(doc)) expect(slots.map((s) => s.key)).toContain(k);
          for (const id of result.artboardIds) {
            const ab = doc.artboards.find((a) => a.id === id)!;
            expect([ab.width, ab.height]).toEqual([f.w, f.h]);
          }
        });

        it(`fills every photo slot for ${f.formatId}`, () => {
          const content = allPhotos(spec);
          const { doc, result } = buildScratch(spec, { formatId: f.formatId }, { theme, content });
          checkDoc(doc, result.artboardIds);
          for (const [key, m] of Object.entries(content.photos)) {
            const layer = Object.values(doc.layers).find((l) => l.slot?.key === key);
            expect(layer?.type).toBe('image');
            expect(layer && layer.type === 'image' && layer.assetId).toBe(m.id);
            expect(doc.assets[m.id]).toEqual(m);
          }
        });
      }

      it('uses filled text instead of the default copy', () => {
        const slots = spec.slots(resolveOptions(spec)).filter((s) => s.kind === 'text');
        const text = Object.fromEntries(slots.map((s) => [s.key, `Value of ${s.key}`]));
        const { doc } = buildScratch(
          spec,
          { formatId: 'ig-square' },
          { theme, content: { ...EMPTY_CONTENT, text } },
        );
        for (const s of slots) {
          const l = Object.values(doc.layers).find((x) => x.slot?.key === s.key) as TextLayer | undefined;
          if (s.code) expect(l?.text).toBe(`Value of ${s.key}`);
          else expect(l?.text).toBe(`Value of ${s.key}`);
        }
      });

      it('leaves out optional text slots that were emptied', () => {
        const opt = spec.slots(resolveOptions(spec)).filter((s) => s.kind === 'text' && s.optional);
        const text = Object.fromEntries(opt.map((s) => [s.key, '']));
        const { doc } = buildScratch(
          spec,
          { formatId: 'ig-portrait' },
          { theme, content: { ...EMPTY_CONTENT, text } },
        );
        for (const s of opt) expect(slotKeys(doc)).not.toContain(s.key);
      });
    });
  }
});

describe('template specifics', () => {
  const get = (id: string) => BUILTIN_TEMPLATES.find((t) => t.id === id)!;

  it('uses brand fonts, colors, handle and logo', () => {
    const { doc } = buildScratch(get('quote'), { formatId: 'ig-square' }, { theme, content: EMPTY_CONTENT });
    const texts = Object.values(doc.layers).filter((l): l is TextLayer => l.type === 'text');
    const quote = texts.find((l) => l.slot?.key === 'quote')!;
    expect(quote.fontFamily).toBe(theme.fonts.title);
    expect(quote.color).toBe(theme.text);
    expect(texts.some((l) => l.text === '@brand')).toBe(true);
    expect(Object.values(doc.layers).some((l) => l.type === 'image' && l.assetId === 'logo1')).toBe(true);
    expect(doc.artboards[0]!.background).toEqual({ type: 'solid', color: theme.bg });
  });

  it('code card highlights code with spans and honours language and line numbers', () => {
    const code = 'def add(a, b):\n    return a + b';
    const { doc } = buildScratch(
      get('code'),
      { formatId: 'ig-square' },
      {
        theme,
        content: { ...EMPTY_CONTENT, text: { code }, options: { lineNumbers: true, codeTheme: 'dark' } },
      },
    );
    const layer = Object.values(doc.layers).find((l) => l.slot?.key === 'code') as TextLayer;
    expect(layer.text).toBe(code);
    expect(layer.fontFamily).toBe('jetbrains-mono');
    expect(layer.spans!.length).toBeGreaterThan(2);
    expect(layer.name).toContain('Python');
    const lines = Object.values(doc.layers).find((l) => l.role === 'tpl-code-lines') as TextLayer;
    expect(lines.text).toBe('1\n2');
    expect(lines.fontSize).toBe(layer.fontSize);

    const noNumbers = buildScratch(
      get('code'),
      { formatId: 'ig-square' },
      {
        theme,
        content: { ...EMPTY_CONTENT, text: { code }, options: { lineNumbers: false, language: 'plain' } },
      },
    ).doc;
    expect(Object.values(noNumbers.layers).some((l) => l.role === 'tpl-code-lines')).toBe(false);
    const plain = Object.values(noNumbers.layers).find((l) => l.slot?.key === 'code') as TextLayer;
    expect(plain.spans).toBeUndefined();
  });

  it('carousel creates cover, N tips and a closing slide', () => {
    const { doc, result } = buildScratch(
      get('carousel-tips'),
      { formatId: 'ig-portrait' },
      { theme, content: { ...EMPTY_CONTENT, options: { count: 4 } } },
    );
    expect(result.artboardIds).toHaveLength(6);
    expect(doc.artboards).toHaveLength(6);
    for (let i = 1; i <= 4; i++) expect(slotKeys(doc)).toContain(`tip${i}Title`);
    // The last slide carries the handle.
    const last = result.artboardIds[5]!;
    expect(flattenArtboard(doc, last).some((id) => (doc.layers[id] as TextLayer).text === '@brand')).toBe(
      true,
    );
  });

  it('youtube thumbnail asks for a cut-out only when a photo is given', () => {
    const spec = get('youtube-thumb');
    expect(spec.preferredFormat).toBe('yt-thumb');
    expect(
      buildScratch(spec, { formatId: 'yt-thumb' }, { theme, content: EMPTY_CONTENT }).result.cutoutLayerId,
    ).toBeUndefined();
    const { doc, result } = buildScratch(spec, { formatId: 'yt-thumb' }, { theme, content: allPhotos(spec) });
    expect(doc.layers[result.cutoutLayerId!]?.type).toBe('image');
  });

  it('event collage uses only the photos given', () => {
    const content = {
      ...EMPTY_CONTENT,
      photos: { photo1: meta('a'), photo2: meta('b', 800, 1200), photo3: meta('c') },
    };
    const { doc } = buildScratch(get('event-collage'), { formatId: 'ig-square' }, { theme, content });
    const images = Object.values(doc.layers).filter((l) => l.type === 'image' && l.slot);
    expect(images.map((l) => l.slot!.key).sort()).toEqual(['photo1', 'photo2', 'photo3']);
  });

  it('keeps 9:16 content out of the platform UI zones', () => {
    for (const spec of BUILTIN_TEMPLATES) {
      if (spec.id === 'youtube-thumb') continue;
      const { doc, result } = buildScratch(spec, { formatId: 'ig-story' }, { theme, content: EMPTY_CONTENT });
      for (const abId of result.artboardIds) {
        for (const id of flattenArtboard(doc, abId)) {
          const l = doc.layers[id]!;
          if (l.type !== 'text') continue;
          expect(l.transform.y).toBeGreaterThanOrEqual(1920 * 0.13 - 1);
          expect(l.transform.y + l.transform.height).toBeLessThanOrEqual(1920 * 0.8 + 1);
        }
      }
    }
  });
});
