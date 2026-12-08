import { describe, expect, it } from 'vitest';
import {
  buildTaps,
  lanczos,
  resampleLanczos,
  unsharpMask,
  upscaleImage,
  upscaleSize,
  type RGBAImage,
} from './upscale';

function image(
  w: number,
  h: number,
  px: (x: number, y: number) => [number, number, number, number],
): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(px(x, y), (y * w + x) * 4);
  return { data, width: w, height: h };
}

const at = (img: RGBAImage, x: number, y: number) =>
  Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

describe('upscale kernel', () => {
  it('lanczos window and normalized taps', () => {
    expect(lanczos(0)).toBe(1);
    expect(lanczos(1)).toBeCloseTo(0, 6);
    expect(lanczos(3.2)).toBe(0);
    const t = buildTaps(4, 8);
    for (let d = 0; d < 8; d++) {
      let s = 0;
      for (let k = 0; k < t.n; k++) s += t.w[d * t.n + k]!;
      expect(s).toBeCloseTo(1, 5);
    }
  });

  it('keeps a constant image constant', () => {
    const src = image(5, 3, () => [40, 120, 200, 255]);
    const out = resampleLanczos(src, 10, 6);
    for (let i = 0; i < out.length; i += 4)
      expect(Array.from(out.subarray(i, i + 4))).toEqual([40, 120, 200, 255]);
  });

  it('doubles a tiny checkerboard without overshoot', () => {
    const src = image(4, 4, (x, y) => ((x + y) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const out = upscaleImage(src, 8, 8);
    expect(out.data.length).toBe(8 * 8 * 4);
    // Corner pixels keep their source color family.
    expect(at(out, 0, 0)[0]!).toBeLessThan(90);
    expect(at(out, 7, 0)[0]!).toBeGreaterThan(165);
  });

  it('upscales a hard edge monotonically (anti-ringing)', () => {
    const src = image(8, 1, (x) => (x < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const out = resampleLanczos(src, 16, 2);
    const row = Array.from({ length: 16 }, (_, x) => out[x * 4]!);
    for (let x = 1; x < 16; x++) expect(row[x]!).toBeGreaterThanOrEqual(row[x - 1]!);
    expect(row[0]).toBe(0);
    expect(row[15]).toBe(255);
  });

  it('does not bleed the color of transparent pixels', () => {
    const src = image(2, 1, (x) => (x === 0 ? [255, 0, 0, 255] : [0, 255, 0, 0]));
    const out = resampleLanczos(src, 4, 2);
    for (let x = 0; x < 4; x++) {
      const [r, g, , a] = Array.from(out.subarray(x * 4, x * 4 + 4));
      if (a! > 0) {
        expect(g).toBe(0);
        expect(r).toBe(255);
      }
    }
  });

  it('unsharp mask increases local contrast at an edge', () => {
    const img = image(10, 3, (x) => (x < 5 ? [100, 100, 100, 255] : [150, 150, 150, 255]));
    unsharpMask(img, { amount: 1, radius: 1 });
    expect(at(img, 4, 1)[0]!).toBeLessThan(100);
    expect(at(img, 5, 1)[0]!).toBeGreaterThan(150);
    expect(at(img, 0, 1)[0]!).toBe(100);
  });

  it('limits the output size', () => {
    expect(upscaleSize(100, 50, 2, 1e9)).toEqual({ width: 200, height: 100 });
    const s = upscaleSize(1000, 1000, 2, 2_000_000);
    expect(s.width * s.height).toBeLessThanOrEqual(2_000_000 + 2000);
    expect(upscaleSize(4000, 4000, 2, 1000)).toEqual({ width: 4000, height: 4000 });
  });
});
