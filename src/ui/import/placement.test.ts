import { describe, expect, it } from 'vitest';
import { fitInArtboard, nextArtboardName, ON_TOP_FACTOR, planImport } from './placement';

const AB = { width: 1080, height: 1350 };

describe('fitInArtboard', () => {
  it('contain-fits a landscape photo to the full width, centered vertically', () => {
    const r = fitInArtboard({ width: 4000, height: 3000 }, AB);
    expect(r.width).toBeCloseTo(1080);
    expect(r.height).toBeCloseTo(810);
    expect(r.x).toBeCloseTo(0);
    expect(r.y).toBeCloseTo((1350 - 810) / 2);
  });

  it('contain-fits a tall photo to the full height, centered horizontally', () => {
    const r = fitInArtboard({ width: 1000, height: 3000 }, AB);
    expect(r.height).toBeCloseTo(1350);
    expect(r.width).toBeCloseTo(450);
    expect(r.x).toBeCloseTo((1080 - 450) / 2);
    expect(r.y).toBeCloseTo(0);
  });

  it('upscales small photos to fit (keep simple: always contain)', () => {
    const r = fitInArtboard({ width: 100, height: 100 }, AB);
    expect(r.width).toBeCloseTo(1080);
    expect(r.height).toBeCloseTo(1080);
  });

  it('uses a factor of the artboard and stays centered', () => {
    const r = fitInArtboard({ width: 1000, height: 1000 }, AB, ON_TOP_FACTOR);
    expect(r.width).toBeCloseTo(1080 * 0.8);
    expect(r.x + r.width / 2).toBeCloseTo(540);
    expect(r.y + r.height / 2).toBeCloseTo(675);
  });
});

describe('planImport', () => {
  const img = { width: 3000, height: 2000 };

  it('single image into an empty artboard fills it', () => {
    const p = planImport([img], AB, true);
    expect(p).toHaveLength(1);
    expect(p[0]!.target).toBe('active');
    expect(p[0]!.rect.width).toBeCloseTo(1080);
  });

  it('single image on top of content uses 80%', () => {
    const p = planImport([img], AB, false);
    expect(p[0]!.target).toBe('active');
    expect(p[0]!.rect.width).toBeCloseTo(864);
  });

  it('several images: first into the empty active artboard, others into new artboards', () => {
    const p = planImport([img, img, img], AB, true);
    expect(p.map((s) => s.target)).toEqual(['active', 'new', 'new']);
    for (const s of p) expect(s.rect.width).toBeCloseTo(1080);
  });

  it('several images onto a non-empty artboard all get new artboards', () => {
    const p = planImport([img, img], AB, false);
    expect(p.map((s) => s.target)).toEqual(['new', 'new']);
  });
});

describe('nextArtboardName', () => {
  it('replaces a trailing number', () => {
    expect(nextArtboardName('Artboard 1', 3)).toBe('Artboard 3');
    expect(nextArtboardName('Слайд 12', 13)).toBe('Слайд 13');
  });
  it('appends a number when there is none', () => {
    expect(nextArtboardName('Cover', 2)).toBe('Cover 2');
  });
});
