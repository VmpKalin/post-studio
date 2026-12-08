import { describe, expect, it } from 'vitest';
import type { Pixels } from './analyze';
import { boxMean, energyMap, findCalmRegionInPixels, integral } from './calm';

/** w x h image; `busy(x, y)` true = high-frequency checkerboard pixel, else flat gray. */
function synth(w: number, h: number, busy: (x: number, y: number) => boolean, flat = 120): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const v = busy(x, y) ? (((x >> 1) + (y >> 1)) % 2 === 0 ? 20 : 235) : flat;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  return { data, width: w, height: h };
}

const inside = (r: { x: number; y: number; width: number; height: number }, b: typeof r) =>
  r.x >= b.x - 1e-6 &&
  r.y >= b.y - 1e-6 &&
  r.x + r.width <= b.x + b.width + 1e-6 &&
  r.y + r.height <= b.y + b.height + 1e-6;

describe('calm region', () => {
  it('integral and box mean are exact', () => {
    const src = Float32Array.from([1, 2, 3, 4, 5, 6]);
    const ii = integral(src, 3, 2);
    expect(ii[2 * 4 + 3]).toBe(21);
    const m = boxMean(src, 3, 2, 1);
    expect(m[0]).toBeCloseTo((1 + 2 + 4 + 5) / 4);
    expect(m[4]).toBeCloseTo(21 / 6);
  });

  it('busyness is high on texture and low on flat areas', () => {
    const px = synth(64, 64, (x) => x < 32);
    const e = energyMap(px);
    expect(e[32 * 64 + 8]!).toBeGreaterThan(0.4);
    expect(e[32 * 64 + 60]!).toBeLessThan(0.3);
  });

  it('picks the flat half of a half-textured image', () => {
    const px = synth(120, 80, (x) => x < 60);
    const res = findCalmRegionInPixels(px)!;
    expect(res).not.toBeNull();
    expect(res.rect.x).toBeGreaterThanOrEqual(0.5);
    expect(res.calmness).toBeGreaterThan(0.5);
  });

  it('picks the flat band at the bottom', () => {
    const px = synth(100, 100, (_x, y) => y < 65);
    const res = findCalmRegionInPixels(px)!;
    expect(res.rect.y).toBeGreaterThanOrEqual(0.65);
  });

  it('stays inside the search region', () => {
    const px = synth(100, 100, () => false);
    const within = { x: 0.5, y: 0.5, width: 0.5, height: 0.5 };
    const res = findCalmRegionInPixels(px, { within })!;
    expect(inside(res.rect, within)).toBe(true);
  });

  it('avoids faces', () => {
    const px = synth(100, 100, () => false);
    const face = { x: 0, y: 0, width: 1, height: 0.55 };
    const res = findCalmRegionInPixels(px, { avoid: [face] })!;
    expect(res.rect.y).toBeGreaterThanOrEqual(0.55);
  });

  it('respects the requested aspect ratio and size bounds', () => {
    const px = synth(200, 100, () => false);
    const res = findCalmRegionInPixels(px, { aspects: [3], minArea: 0.1, maxArea: 0.1 })!;
    const ratio = (res.rect.width * 200) / (res.rect.height * 100);
    expect(ratio).toBeGreaterThan(2.6);
    expect(ratio).toBeLessThan(3.4);
    expect(res.rect.width * res.rect.height).toBeCloseTo(0.1, 1);
  });

  it('treats undefined options as defaults', () => {
    const px = synth(120, 80, (x) => x < 60);
    const res = findCalmRegionInPixels(px, { aspects: undefined, minArea: undefined, within: undefined })!;
    expect(res.rect.x).toBeGreaterThanOrEqual(0.5);
  });

  it('returns null for a degenerate region', () => {
    const px = synth(20, 20, () => false);
    expect(findCalmRegionInPixels(px, { within: { x: 0, y: 0, width: 0.1, height: 0.1 } })).toBeNull();
  });
});
