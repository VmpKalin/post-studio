import { describe, expect, it } from 'vitest';
import {
  chooseFixColor,
  displayedTextPx,
  isLargeText,
  measureContrast,
  parseRgba,
  requiredContrast,
  sampleLuminances,
} from './contrast';

function pixels(colors: [number, number, number, number][], each = 50): Uint8ClampedArray {
  const out = new Uint8ClampedArray(colors.length * each * 4);
  colors.forEach((c, ci) => {
    for (let i = 0; i < each; i++) out.set(c, (ci * each + i) * 4);
  });
  return out;
}

describe('contrast', () => {
  it('parses colors with alpha', () => {
    expect(parseRgba('#ff000080')!.alpha).toBeCloseTo(0.5, 2);
    expect(parseRgba('#ff0000')).toEqual({ rgb: [255, 0, 0], alpha: 1 });
    expect(parseRgba('rgba(0, 0, 0, 0.25)')).toEqual({ rgb: [0, 0, 0], alpha: 0.25 });
    expect(parseRgba('nope')).toBeNull();
  });

  it('classifies large text and required ratio', () => {
    expect(isLargeText(24, 400)).toBe(true);
    expect(isLargeText(19, 700)).toBe(true);
    expect(isLargeText(19, 400)).toBe(false);
    expect(requiredContrast(true)).toBe(3);
    expect(requiredContrast(false)).toBe(4.5);
    expect(displayedTextPx(108, 1080)).toBeCloseTo(40);
    expect(displayedTextPx(20, 300)).toBe(20);
  });

  it('measures white on black as 21:1', () => {
    const lums = sampleLuminances(pixels([[0, 0, 0, 255]]));
    expect(measureContrast([255, 255, 255], lums).ratio).toBeCloseTo(21, 0);
  });

  it('uses a low percentile on mixed backgrounds', () => {
    // 80% black, 20% white: white text fails on the white part.
    const lums = sampleLuminances(
      pixels([
        [0, 0, 0, 255],
        [0, 0, 0, 255],
        [0, 0, 0, 255],
        [0, 0, 0, 255],
        [255, 255, 255, 255],
      ]),
    );
    const m = measureContrast([255, 255, 255], lums);
    expect(m.ratio).toBeLessThan(1.5);
    expect(m.median).toBeCloseTo(21, 0);
  });

  it('composites transparent pixels over white and pills on top', () => {
    const transparent = sampleLuminances(pixels([[0, 0, 0, 0]]));
    expect(transparent[0]).toBeCloseTo(1, 3);
    const withPill = sampleLuminances(pixels([[255, 255, 255, 255]]), 100, { rgb: [0, 0, 0], alpha: 1 });
    expect(withPill[0]).toBeCloseTo(0, 3);
  });

  it('prefers a passing palette color', () => {
    const lums = sampleLuminances(pixels([[15, 20, 40, 255]]));
    const fix = chooseFixColor(lums, ['#203050', '#f5d76e', '#ffe9a8'], 4.5);
    expect(fix.source).toBe('palette');
    expect(['#f5d76e', '#ffe9a8']).toContain(fix.color);
    expect(fix.ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('falls back to black or white', () => {
    const light = sampleLuminances(pixels([[240, 240, 240, 255]]));
    const fix = chooseFixColor(light, ['#dddddd', '#cccccc'], 4.5);
    expect(fix).toMatchObject({ color: '#111111', source: 'bw' });
    expect(fix.pill).toBeUndefined();
  });

  it('adds a pill when no color can pass on a busy background', () => {
    const busy = sampleLuminances(
      pixels([
        [0, 0, 0, 255],
        [255, 255, 255, 255],
      ]),
    );
    const fix = chooseFixColor(busy, [], 4.5);
    expect(fix.pill).toBeDefined();
    expect(fix.pill).not.toBe(fix.color);
    expect(fix.ratio).toBeGreaterThan(15);
  });
});
