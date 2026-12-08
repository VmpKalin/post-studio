import { describe, expect, it } from 'vitest';
import {
  analyzePixels,
  calmestBand,
  focusWithFaces,
  laplacianVariance,
  luminance,
  saliencyMap,
  suggestHero,
  type Pixels,
} from './analyze';

function canvas(w: number, h: number, fill: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
}

describe('photo analysis', () => {
  it('finds a bright object on a flat background', () => {
    // Red square in the top-left quadrant on gray.
    const px = canvas(128, 96, (x, y) =>
      x > 10 && x < 40 && y > 10 && y < 40 ? [230, 30, 30] : [120, 120, 120],
    );
    const a = analyzePixels(px);
    const cx = a.focus.x + a.focus.width / 2;
    const cy = a.focus.y + a.focus.height / 2;
    expect(cx).toBeLessThan(0.45);
    expect(cy).toBeLessThan(0.5);
  });

  it('sharp images score higher than flat ones', () => {
    const flat = canvas(64, 64, () => [128, 128, 128]);
    const sharp = canvas(64, 64, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0]));
    const lf = luminance(flat);
    const ls = luminance(sharp);
    expect(laplacianVariance(ls, 64, 64)).toBeGreaterThan(laplacianVariance(lf, 64, 64));
    expect(analyzePixels(sharp).sharpness).toBeGreaterThan(analyzePixels(flat).sharpness);
  });

  it('calmest band avoids busy areas', () => {
    // Busy noise in the top half, calm bottom half.
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 255;
    const px = canvas(100, 100, (_x, y) => (y < 50 ? [rand(), rand(), rand()] : [200, 200, 200]));
    const map = saliencyMap(px);
    const band = calmestBand(map, 100, 100);
    expect(band.y).toBeGreaterThanOrEqual(0.5);
  });

  it('suggests the sharpest, face-bearing photo as hero', () => {
    const base = { brightness: 0.5, colorfulness: 0.5, focus: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 } };
    const blurry = { ...base, sharpness: 0.1, faces: [] };
    const sharpFace = { ...base, sharpness: 0.8, faces: [{ x: 0.4, y: 0.3, width: 0.1, height: 0.1 }] };
    expect(suggestHero([blurry, sharpFace, blurry], [1.5, 1.5, 1.5])).toBe(1);
  });

  it('focus with faces includes headroom and stays in bounds', () => {
    const r = focusWithFaces({
      sharpness: 0,
      brightness: 0,
      colorfulness: 0,
      focus: { x: 0, y: 0, width: 1, height: 1 },
      faces: [{ x: 0.9, y: 0.05, width: 0.1, height: 0.1 }],
    });
    expect(r.x + r.width).toBeLessThanOrEqual(1);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.width).toBeGreaterThan(0.1);
  });
});
