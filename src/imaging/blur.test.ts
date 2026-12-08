import { describe, expect, it } from 'vitest';
import { blurImageData, boxBlurH, boxRadiiForSigma } from './blur';
import type { ImageDataLike } from './types';

function solid(w: number, h: number, rgba: [number, number, number, number]): ImageDataLike {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width: w, height: h };
}

describe('box radii', () => {
  it('no blur for tiny sigma', () => {
    expect(boxRadiiForSigma(0)).toEqual([]);
    expect(boxRadiiForSigma(0.2)).toEqual([]);
  });
  it('three non-decreasing radii that grow with sigma', () => {
    const a = boxRadiiForSigma(2);
    const b = boxRadiiForSigma(10);
    expect(a).toHaveLength(3);
    expect(b[0]!).toBeGreaterThan(a[0]!);
    expect(a[0]!).toBeLessThanOrEqual(a[2]!);
  });
});

describe('boxBlurH', () => {
  it('averages a window with clamped edges', () => {
    const w = 5;
    const src = new Uint8ClampedArray(w * 4);
    src[2 * 4] = 255; // impulse in red at x = 2
    const dst = new Uint8ClampedArray(w * 4);
    boxBlurH(src, dst, w, 1, 1);
    expect([dst[0], dst[4], dst[8], dst[12], dst[16]]).toEqual([0, 85, 85, 85, 0]);
  });
});

describe('blurImageData', () => {
  it('keeps a uniform image uniform (edges do not darken)', () => {
    const a = solid(20, 10, [40, 80, 160, 255]);
    blurImageData(a, 4);
    for (let i = 0; i < a.data.length; i += 4) {
      expect([a.data[i], a.data[i + 1], a.data[i + 2], a.data[i + 3]]).toEqual([40, 80, 160, 255]);
    }
  });

  it('spreads an impulse symmetrically and preserves energy', () => {
    const w = 41;
    const a = solid(w, 1, [0, 0, 0, 255]);
    a.data[20 * 4] = 255;
    blurImageData(a, 3);
    const red = Array.from({ length: w }, (_, x) => a.data[x * 4]!);
    expect(red[20]).toBeLessThan(255);
    expect(red[17]).toBeGreaterThan(0);
    for (let k = 1; k < 10; k++) expect(Math.abs(red[20 - k]! - red[20 + k]!)).toBeLessThanOrEqual(1);
    const sum = red.reduce((s, v) => s + v, 0);
    expect(Math.abs(sum - 255)).toBeLessThan(20);
  });

  it('does not bleed color from transparent pixels', () => {
    const a = solid(10, 1, [255, 0, 0, 0]); // transparent red
    for (let x = 5; x < 10; x++) a.data.set([0, 0, 255, 255], x * 4);
    blurImageData(a, 2);
    // A partially covered pixel near the edge stays blue, not purple.
    const i = 4 * 4;
    expect(a.data[i + 3]).toBeGreaterThan(0);
    expect(a.data[i]).toBe(0);
    expect(a.data[i + 2]).toBeGreaterThan(200);
  });

  it('is deterministic', () => {
    const mk = () => {
      const a = solid(16, 16, [0, 0, 0, 255]);
      for (let i = 0; i < a.data.length; i += 4) a.data[i] = (i * 37) % 256;
      return a;
    };
    const a = mk();
    const b = mk();
    blurImageData(a, 2.5);
    blurImageData(b, 2.5);
    expect(a.data).toEqual(b.data);
  });
});
