import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createDocument, createTextLayer } from '@/core/doc';
import { addLayer } from '@/core/ops';
import type { ImageLayer, TextLayer } from '@/core/types';
import {
  applyBrandToNewDoc,
  brandDocInitializer,
  readStoredKit,
  writeStoredKit,
  BRAND_KIT_KEY,
} from '@/features/templates/brand/kit';
import { applyBrandToDoc } from './applyBrand';
import { DEFAULT_BRAND_KIT, resolveBrandTheme, sanitizeBrandKit, type BrandKit } from './brand';
import { getBuiltinTemplate } from './builtins';
import { buildScratch } from './engine';
import { EMPTY_CONTENT } from './types';

const kit: BrandKit = {
  ...DEFAULT_BRAND_KIT,
  enabled: true,
  handle: '@studio',
  palette: ['#101418', '#f5f5f5', '#ff6a00', '#7c3aed'],
  fonts: { title: 'unbounded', body: 'inter', code: 'jetbrains-mono' },
};

describe('sanitizeBrandKit', () => {
  it('repairs bad input', () => {
    const k = sanitizeBrandKit({
      enabled: true,
      handle: '  @x  ',
      fonts: { title: 'comic-sans', body: 'inter' },
      palette: ['red', '#abc', 'rgb(1,2,3)', '#zzz'],
      frameStyle: 'neon',
      logo: { width: 0, height: 10 },
    });
    expect(k.handle).toBe('@x');
    expect(k.fonts).toEqual({ title: 'manrope', body: 'inter', code: 'jetbrains-mono' });
    expect(k.palette).toEqual(['#aabbcc', '#010203', DEFAULT_BRAND_KIT.palette[2]]);
    expect(k.frameStyle).toBe('light');
    expect(k.logo).toBeNull();
    expect(sanitizeBrandKit(null).enabled).toBe(false);
    expect(sanitizeBrandKit({ palette: Array(9).fill('#000000') }).palette).toHaveLength(6);
  });
});

describe('resolveBrandTheme', () => {
  it('derives readable colors from the palette', () => {
    const th = resolveBrandTheme(kit);
    expect(th.dark).toBe(true);
    expect(th.bg).toBe('#101418');
    expect(th.text).toBe('#f5f5f5');
    expect(th.accent2).toBe('#7c3aed');
    expect(th.onAccent).toMatch(/^#/);
    // Unreadable text color is replaced.
    expect(resolveBrandTheme({ ...kit, palette: ['#ffffff', '#fefefe', '#ff0000'] }).text).toBe('#111111');
  });
});

describe('brand kit doc initializer', () => {
  it('does nothing without a saved kit', () => {
    const doc = createDocument();
    expect(applyBrandToNewDoc(doc, null)).toBe(doc);
    expect(applyBrandToNewDoc(doc, { ...kit, enabled: false })).toBe(doc);
  });

  it('sets handle and background of empty artboards', () => {
    const doc = createDocument();
    const next = applyBrandToNewDoc(doc, kit);
    expect(next.settings.handle).toBe('@studio');
    expect(next.artboards[0]!.background).toEqual({ type: 'solid', color: '#101418' });
    expect(doc.artboards[0]!.background).toEqual({ type: 'solid', color: '#ffffff' });
  });

  it('reads the kit from localStorage', () => {
    localStorage.removeItem(BRAND_KIT_KEY);
    const doc = createDocument();
    expect(brandDocInitializer(doc)).toBe(doc);
    expect(writeStoredKit(kit)).toBe(true);
    expect(readStoredKit()).toEqual(kit);
    expect(brandDocInitializer(doc).settings.handle).toBe('@studio');
    localStorage.setItem(BRAND_KIT_KEY, '{broken');
    expect(brandDocInitializer(doc)).toBe(doc);
    localStorage.removeItem(BRAND_KIT_KEY);
  });
});

describe('templates follow the brand kit', () => {
  it('builds with brand fonts and colors', () => {
    const theme = resolveBrandTheme(kit);
    const { doc } = buildScratch(
      getBuiltinTemplate('stat')!,
      { formatId: 'ig-square' },
      { theme, content: EMPTY_CONTENT },
    );
    const num = Object.values(doc.layers).find((l) => l.slot?.key === 'number') as TextLayer;
    expect(num.fontFamily).toBe('unbounded');
    expect(num.color).toBe('#ff6a00');
    expect(doc.artboards[0]!.background).toEqual({ type: 'solid', color: '#101418' });
  });
});

describe('apply brand to this post', () => {
  it('restyles template layers by role and leaves other layers alone', () => {
    const light = resolveBrandTheme({ ...DEFAULT_BRAND_KIT, handle: '@old' });
    const built = buildScratch(
      getBuiltinTemplate('quote')!,
      { formatId: 'ig-square' },
      { theme: light, content: EMPTY_CONTENT },
    ).doc;
    const withPlain = produce(built, (d) => {
      addLayer(
        d,
        createTextLayer(d.artboards[0]!.id, { x: 0, y: 0, width: 100, height: 40 }, 'mine', {
          color: '#123456',
        }),
      );
    });
    const logo = { id: 'logo9', name: 'logo', mime: 'image/png', width: 300, height: 100, bytes: 1 };
    const dark = resolveBrandTheme(kit, { logo });
    let stats = { layers: 0, artboards: 0 };
    const next = produce(withPlain, (d) => {
      stats = applyBrandToDoc(d, dark);
    });
    expect(stats.layers).toBeGreaterThan(3);
    expect(stats.artboards).toBe(1);
    expect(next.settings.handle).toBe('@studio');
    expect(next.artboards[0]!.background).toEqual({ type: 'solid', color: '#101418' });
    const layers = Object.values(next.layers);
    const quote = layers.find((l) => l.slot?.key === 'quote') as TextLayer;
    expect(quote.fontFamily).toBe('unbounded');
    expect(quote.color).toBe(dark.text);
    expect((layers.find((l) => l.role === 'tpl-handle') as TextLayer).text).toBe('@studio');
    expect((layers.find((l) => l.type === 'text' && l.text === 'mine') as TextLayer).color).toBe('#123456');
    expect(next.assets.logo9).toEqual(logo);
    expect(layers.some((l) => l.type === 'image' && (l as ImageLayer).assetId === 'logo9')).toBe(false);
  });
});
