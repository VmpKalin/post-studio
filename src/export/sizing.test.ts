import { describe, expect, it } from 'vitest';
import {
  computeExportSize,
  exportFileName,
  extrapolateBytes,
  formatBytes,
  MAX_EXPORT_SIDE,
  slugify,
  zipFileName,
} from './sizing';

const PORTRAIT = { width: 1080, height: 1350 };

describe('computeExportSize', () => {
  it.each([
    [0.5, 540, 675],
    [1, 1080, 1350],
    [2, 2160, 2700],
    [3, 3240, 4050],
  ])('scale %s -> %sx%s', (scale, w, h) => {
    const s = computeExportSize(PORTRAIT, { scale });
    expect([s.width, s.height]).toEqual([w, h]);
    expect(s.scale).toBe(scale);
    expect(s.clamped).toBe(false);
  });

  it('defaults to 1x', () => {
    expect(computeExportSize(PORTRAIT)).toMatchObject({ width: 1080, height: 1350, scale: 1 });
  });

  it('rounds to whole pixels', () => {
    const s = computeExportSize({ width: 1200, height: 627 }, { scale: 0.5 });
    expect(s).toMatchObject({ width: 600, height: 314 }); // 313.5 rounds up
  });

  it('never returns zero size', () => {
    const s = computeExportSize({ width: 1, height: 1 }, { scale: 0.1 });
    expect(s.width).toBe(1);
    expect(s.height).toBe(1);
  });

  it('clamps the long side to 8192', () => {
    const s = computeExportSize({ width: 1080, height: 1920 }, { scale: 5 });
    expect(s.clamped).toBe(true);
    expect(s.height).toBe(MAX_EXPORT_SIDE);
    expect(s.width).toBe(Math.round(1080 * (8192 / 1920)));
  });

  it('respects a custom max side', () => {
    const s = computeExportSize(PORTRAIT, { scale: 3, maxSide: 2000 });
    expect(s.height).toBe(2000);
    expect(s.clamped).toBe(true);
  });

  it('derives the scale from a target width', () => {
    const s = computeExportSize(PORTRAIT, { targetWidth: 2160, scale: 0.5 });
    expect(s).toMatchObject({ width: 2160, height: 2700, scale: 2 });
  });

  it('falls back to 1x for invalid scales', () => {
    expect(computeExportSize(PORTRAIT, { scale: 0 }).scale).toBe(1);
    expect(computeExportSize(PORTRAIT, { scale: Number.NaN }).scale).toBe(1);
  });
});

describe('file naming', () => {
  it('builds slug-index-size names', () => {
    expect(exportFileName('My post', 0, { width: 1080, height: 1350 }, 'png')).toBe(
      'my-post-1-1080x1350.png',
    );
    expect(exportFileName('My post', 2, { width: 2160, height: 2700 }, 'jpg')).toBe(
      'my-post-3-2160x2700.jpg',
    );
  });

  it('transliterates Ukrainian names', () => {
    expect(slugify('Мій пост: Київ, весна!')).toBe('mii-post-kyiv-vesna');
    expect(slugify('Щедрик і Ґанок')).toBe('shchedryk-i-ganok');
  });

  it('strips accents and symbols, falls back when empty', () => {
    expect(slugify('Café  --  Déjà vu')).toBe('cafe-deja-vu');
    expect(slugify('!!!')).toBe('poststudio');
    expect(slugify('')).toBe('poststudio');
  });

  it('limits the slug length', () => {
    expect(slugify('a'.repeat(200)).length).toBeLessThanOrEqual(60);
  });

  it('names zip files', () => {
    expect(zipFileName('Карусель')).toBe('karusel.zip');
  });
});

describe('formatBytes', () => {
  it('formats in Ukrainian units', () => {
    expect(formatBytes(500)).toBe('500 Б');
    expect(formatBytes(820 * 1024)).toBe('820 КБ');
    expect(formatBytes(1.24 * 1024 * 1024)).toBe('1,2 МБ');
    expect(formatBytes(12.4 * 1024 * 1024)).toBe('12 МБ');
  });
});

describe('extrapolateBytes', () => {
  it('scales by pixel count', () => {
    expect(extrapolateBytes(1000, { width: 100, height: 100 }, { width: 200, height: 200 })).toBe(4000);
  });
});
