import { describe, expect, it } from 'vitest';
import {
  autoEnhance,
  contrastRatio,
  extractPalette,
  hexToRgb,
  paletteGradients,
  parseColor,
  readableOn,
  rgbToHex,
  wcagLevel,
} from './color';
import type { Pixels } from './analyze';

function solidBlocks(colors: [number, number, number][], each = 100): Pixels {
  const data = new Uint8ClampedArray(colors.length * each * 4);
  colors.forEach((c, ci) => {
    for (let i = 0; i < each; i++) {
      const o = (ci * each + i) * 4;
      data.set([...c, 255], o);
    }
  });
  return { data, width: colors.length * each, height: 1 };
}

describe('color', () => {
  it('parses and formats colors', () => {
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(rgbToHex([47, 109, 246])).toBe('#2f6df6');
    expect(parseColor('rgba(10, 20, 30, 0.5)')).toEqual([10, 20, 30]);
  });

  it('computes WCAG contrast like the spec', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1);
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 1);
    expect(wcagLevel(4.6)).toBe('AA');
    expect(wcagLevel(3.2)).toBe('AA-large');
    expect(wcagLevel(3.2, true)).toBe('AA');
    expect(wcagLevel(2)).toBe('fail');
    expect(readableOn([250, 250, 250])).toBe('#111111');
    expect(readableOn([20, 30, 60])).toBe('#ffffff');
  });

  it('extracts dominant colors sorted by share', () => {
    const px = solidBlocks(
      [
        [255, 0, 0],
        [255, 0, 0],
        [255, 0, 0],
        [0, 0, 255],
        [0, 0, 255],
        [0, 255, 0],
      ],
      50,
    );
    const pal = extractPalette(px, 3);
    expect(pal).toHaveLength(3);
    expect(pal[0]!.color).toBe('#ff0000');
    expect(pal[0]!.share).toBeCloseTo(0.5, 1);
    expect(pal.map((p) => p.color)).toContain('#0000ff');
  });

  it('auto-enhance brightens dark images and warms blue casts', () => {
    const dark = solidBlocks([
      [30, 30, 40],
      [50, 50, 70],
      [60, 60, 90],
    ]);
    const adj = autoEnhance(dark);
    expect(adj.brightness).toBeGreaterThan(0);
    expect(adj.warmth).toBeGreaterThan(0);
    const fine = autoEnhance(
      solidBlocks([
        [10, 10, 10],
        [128, 128, 128],
        [245, 245, 245],
      ]),
    );
    expect(Math.abs(fine.brightness)).toBeLessThan(0.05);
  });

  it('builds harmonious two-stop gradients from a palette', () => {
    const grads = paletteGradients(['#000000', '#ffffff', '#1e3a8a', '#3b82f6', '#f59e0b']);
    expect(grads.length).toBeGreaterThan(0);
    expect(grads.length).toBeLessThanOrEqual(3);
    for (const g of grads) {
      const ratio = contrastRatio(hexToRgb(g.from)!, hexToRgb(g.to)!);
      expect(ratio).toBeGreaterThanOrEqual(1.3);
      expect(ratio).toBeLessThanOrEqual(5);
      // Lighter color first.
      expect(contrastRatio(hexToRgb(g.from)!, [0, 0, 0])).toBeGreaterThanOrEqual(
        contrastRatio(hexToRgb(g.to)!, [0, 0, 0]),
      );
    }
    // Black to white is far too harsh to be suggested.
    expect(grads.some((g) => g.from === '#ffffff' && g.to === '#000000')).toBe(false);
    expect(paletteGradients(['#777777'])).toEqual([]);
  });
});
