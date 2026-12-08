import { describe, expect, it } from 'vitest';
import { exportUpsampling, looksBlurry } from './blur';

const layer = (w: number, h: number, crop = { x: 0, y: 0, width: 1, height: 1 }) => ({
  transform: { x: 0, y: 0, width: w, height: h, rotation: 0, flipX: false, flipY: false },
  crop,
});

describe('export sharpness', () => {
  it('is 1 when shown at source size', () => {
    expect(exportUpsampling(layer(800, 600), { width: 800, height: 600 })).toBeCloseTo(1);
    expect(looksBlurry(1)).toBe(false);
  });

  it('accounts for crop and export scale', () => {
    const l = layer(1080, 1080, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    // 0.5 * 1200 = 600 source px shown at 1080 px.
    expect(exportUpsampling(l, { width: 1200, height: 1200 })).toBeCloseTo(1.8);
    expect(exportUpsampling(l, { width: 1200, height: 1200 }, 2)).toBeCloseTo(3.6);
    expect(looksBlurry(1.8)).toBe(true);
  });

  it('ignores unknown sizes', () => {
    expect(exportUpsampling(layer(100, 100), null)).toBe(0);
  });
});
