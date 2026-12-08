import { describe, expect, it } from 'vitest';
import {
  applyGuidedAlpha,
  featherMask,
  guidedAlpha,
  guidedFilter,
  maskCoverage,
  prepareAlpha,
  refineMask,
  smoothstep,
} from './segmentMask';

/** Horizontal step: 0 for x < edge, 1 otherwise. */
function step(w: number, h: number, edge: number): Float32Array {
  const m = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = edge; x < w; x++) m[y * w + x] = 1;
  return m;
}

function rgbaFromGray(g: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(g.length * 4);
  g.forEach((v, i) => out.set([v * 255, v * 255, v * 255, 255], i * 4));
  return out;
}

describe('segment mask', () => {
  it('smoothstep and refine tighten a soft mask', () => {
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
    const r = refineMask(Float32Array.from([0.1, 0.3, 0.5, 0.7, 0.95]));
    const want = [0, 0, 0.5, 1, 1];
    want.forEach((v, i) => expect(r[i]).toBeCloseTo(v, 5));
  });

  it('feathering turns a hard edge into a ramp and keeps far areas', () => {
    const w = 32;
    const m = featherMask(step(w, 4, 16), w, 4, 4);
    const row = Array.from(m.subarray(w, 2 * w));
    expect(row[0]).toBe(0);
    expect(row[31]).toBe(1);
    expect(row[15]!).toBeGreaterThan(0.2);
    expect(row[15]!).toBeLessThan(0.8);
    for (let x = 1; x < w; x++) expect(row[x]!).toBeGreaterThanOrEqual(row[x - 1]! - 1e-6);
    for (const v of m) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('guided filter snaps a blurred mask back to the image edge', () => {
    const w = 40;
    const h = 6;
    const guide = step(w, h, 20);
    const blurry = featherMask(step(w, h, 20), w, h, 9);
    const c = guidedFilter(guide, blurry, w, h, 3, 1e-4);
    const out = guidedAlpha(guide, c);
    const y = 3 * w;
    // The transition at the image edge becomes a sharp step (much larger jump than the blurred input).
    const jumpIn = blurry[y + 20]! - blurry[y + 19]!;
    const jumpOut = out[y + 20]! - out[y + 19]!;
    expect(jumpOut).toBeGreaterThan(jumpIn * 3);
    expect(out[y + 21]!).toBeGreaterThan(blurry[y + 21]!);
    expect(out[y + 18]!).toBeLessThan(blurry[y + 18]!);
  });

  it('applies upsampled coefficients to full-resolution pixels', () => {
    const c = {
      a: new Float32Array(16),
      b: new Float32Array(16).fill(1),
      width: 4,
      height: 4,
    };
    const data = new Uint8ClampedArray(8 * 8 * 4).fill(200);
    applyGuidedAlpha(data, 8, 8, c);
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(200);
    c.b.fill(0);
    applyGuidedAlpha(data, 8, 8, c);
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(0);
  });

  it('prepareAlpha keeps the subject and coverage', () => {
    const w = 48;
    const h = 24;
    const guide = step(w, h, 24);
    const raw = step(w, h, 24);
    const { coeffs, mask } = prepareAlpha(raw, rgbaFromGray(guide), w, h);
    expect(maskCoverage(mask)).toBeCloseTo(0.5, 1);
    const full = rgbaFromGray(step(w * 2, h * 2, 48));
    applyGuidedAlpha(full, w * 2, h * 2, coeffs);
    const row = (h + 1) * w * 2;
    expect(full[(row + 4) * 4 + 3]).toBe(0);
    expect(full[(row + 90) * 4 + 3]).toBe(255);
  });
});
