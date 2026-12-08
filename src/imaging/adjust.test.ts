import { describe, expect, it } from 'vitest';
import { NO_ADJUSTMENTS, type ImageAdjustments } from '@/core/types';
import { applyAdjustments, buildChannelLuts, isIdentityAdjustments, sharpen } from './adjust';
import type { ImageDataLike } from './types';

function img(w: number, h: number, rgba: [number, number, number, number]): ImageDataLike {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width: w, height: h };
}

const adj = (p: Partial<ImageAdjustments>): ImageAdjustments => ({ ...NO_ADJUSTMENTS, ...p });

describe('adjustments', () => {
  it('detects identity', () => {
    expect(isIdentityAdjustments(NO_ADJUSTMENTS)).toBe(true);
    expect(isIdentityAdjustments(adj({ sharpen: 0.2 }))).toBe(false);
  });

  it('identity luts are exact', () => {
    const [r, g, b] = buildChannelLuts(NO_ADJUSTMENTS);
    for (let v = 0; v < 256; v++) {
      expect(r[v]).toBe(v);
      expect(g[v]).toBe(v);
      expect(b[v]).toBe(v);
    }
  });

  it('identity leaves pixels untouched', () => {
    const a = img(3, 3, [10, 120, 250, 200]);
    const before = a.data.slice();
    applyAdjustments(a, NO_ADJUSTMENTS);
    expect(a.data).toEqual(before);
  });

  it('brightness lightens and darkens monotonically', () => {
    const up = img(1, 1, [100, 100, 100, 255]);
    applyAdjustments(up, adj({ brightness: 0.5 }));
    expect(up.data[0]).toBeGreaterThan(100);
    const down = img(1, 1, [100, 100, 100, 255]);
    applyAdjustments(down, adj({ brightness: -0.5 }));
    expect(down.data[0]).toBeLessThan(100);
    expect(down.data[3]).toBe(255);
  });

  it('contrast pushes values away from mid grey', () => {
    const a = img(2, 1, [60, 60, 60, 255]);
    a.data.set([200, 200, 200, 255], 4);
    applyAdjustments(a, adj({ contrast: 0.5 }));
    expect(a.data[0]).toBeLessThan(60);
    expect(a.data[4]).toBeGreaterThan(200);
    const b = img(1, 1, [60, 60, 60, 255]);
    applyAdjustments(b, adj({ contrast: -0.5 }));
    expect(b.data[0]).toBeGreaterThan(60);
  });

  it('saturation -1 gives grey, +1 increases chroma', () => {
    const a = img(1, 1, [200, 80, 40, 255]);
    applyAdjustments(a, adj({ saturation: -1 }));
    expect(a.data[0]).toBe(a.data[1]);
    expect(a.data[1]).toBe(a.data[2]);
    const b = img(1, 1, [200, 80, 40, 255]);
    applyAdjustments(b, adj({ saturation: 1 }));
    expect(b.data[0]! - b.data[2]!).toBeGreaterThan(160);
  });

  it('warmth shifts red vs blue', () => {
    const warm = img(1, 1, [128, 128, 128, 255]);
    applyAdjustments(warm, adj({ warmth: 1 }));
    expect(warm.data[0]).toBeGreaterThan(warm.data[2]!);
    const cool = img(1, 1, [128, 128, 128, 255]);
    applyAdjustments(cool, adj({ warmth: -1 }));
    expect(cool.data[2]).toBeGreaterThan(cool.data[0]!);
  });

  it('sharpen keeps flat areas and boosts edges', () => {
    const flat = img(4, 4, [90, 90, 90, 255]);
    sharpen(flat, 1);
    expect([...flat.data].every((v, i) => (i % 4 === 3 ? v === 255 : v === 90))).toBe(true);

    // Vertical edge: left half dark, right half light.
    const e = img(4, 1, [50, 50, 50, 255]);
    e.data.set([150, 150, 150, 255, 150, 150, 150, 255], 8);
    sharpen(e, 1);
    expect(e.data[4]).toBeLessThan(50);
    expect(e.data[8]).toBeGreaterThan(150);
  });
});
