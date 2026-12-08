/**
 * Calm-region finder for title placement. Pure functions over a small RGBA buffer (typically the
 * artboard rendered at ~320 px long side), safe to run in a worker and unit tested.
 *
 * "Busy" = blurred gradient energy (texture, edges) plus a share of the saliency map (subjects that are
 * smooth but important, e.g. skin). Candidate boxes of several sizes and aspect ratios are scored with
 * integral images: mean busyness + luminance spread inside the box (uniform backgrounds give stable
 * text contrast) + a small preference for larger boxes, with a strong penalty for overlapping faces.
 */
import type { Rect } from '@/core/types';
import { luminance, saliencyMap, type Pixels } from './analyze';

export interface CalmOptions {
  /** Search only inside this normalized rect (0..1 of the buffer). Default: everything. */
  within?: Rect;
  /** Normalized rects to stay away from (faces). */
  avoid?: Rect[];
  /** Box aspect ratios (width / height, in pixels) to try. */
  aspects?: number[];
  /** Smallest box area as a share of the search region. */
  minArea?: number;
  /** Largest box area as a share of the search region. */
  maxArea?: number;
  /** Inset from the search region edges, as a share of its shorter side. */
  margin?: number;
}

export interface CalmResult {
  /** Suggested box, normalized 0..1 of the buffer. */
  rect: Rect;
  /** Lower is calmer. */
  score: number;
  /** 0..1, 1 = perfectly flat area. */
  calmness: number;
}

const DEFAULTS: Required<Omit<CalmOptions, 'within' | 'avoid'>> = {
  aspects: [1.6, 2.4, 3.6],
  minArea: 0.07,
  maxArea: 0.3,
  margin: 0.04,
};

/** Per-pixel busyness 0..1: blurred Sobel energy (absolute scale) mixed with normalized saliency. */
export function energyMap(px: Pixels, lum = luminance(px)): Float32Array {
  const { width: w, height: h } = px;
  const edges = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1) * w;
    const y0 = y * w;
    const yp = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const gx =
        lum[ym + xp]! + 2 * lum[y0 + xp]! + lum[yp + xp]! - lum[ym + xm]! - 2 * lum[y0 + xm]! - lum[yp + xm]!;
      const gy =
        lum[yp + xm]! + 2 * lum[yp + x]! + lum[yp + xp]! - lum[ym + xm]! - 2 * lum[ym + x]! - lum[ym + xp]!;
      // Sobel magnitude is at most ~5.7 on a 0..1 image; texture is usually well below 1.
      edges[y0 + x] = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 1.6);
    }
  }
  const blurred = boxMean(edges, w, h, Math.max(1, Math.round(Math.min(w, h) / 48)));
  const sal = saliencyMap(px, lum);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, 0.75 * blurred[i]! + 0.25 * sal[i]!);
  return out;
}

/** Exact box mean (window clipped at the borders) via an integral image. */
export function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const ii = integral(src, w, h);
  const out = new Float32Array(w * h);
  const W = w + 1;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const s = ii[y1 * W + x1]! - ii[y0 * W + x1]! - ii[y1 * W + x0]! + ii[y0 * W + x0]!;
      out[y * w + x] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** (w + 1) x (h + 1) summed-area table. */
export function integral(src: ArrayLike<number>, w: number, h: number, square = false): Float64Array {
  const W = w + 1;
  const ii = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const v = src[y * w + x]!;
      row += square ? v * v : v;
      ii[(y + 1) * W + x + 1] = ii[y * W + x + 1]! + row;
    }
  }
  return ii;
}

function rectSum(ii: Float64Array, W: number, x0: number, y0: number, x1: number, y1: number): number {
  return ii[y1 * W + x1]! - ii[y0 * W + x1]! - ii[y1 * W + x0]! + ii[y0 * W + x0]!;
}

function overlapShare(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.max(1e-9, a.width * a.height);
}

/** Find the calmest box in a busyness map (see energyMap). Returns null for an empty region. */
export function findCalmRegion(
  energy: Float32Array,
  lum: Float32Array,
  w: number,
  h: number,
  options: CalmOptions = {},
): CalmResult | null {
  // Explicit `undefined` options fall back to the defaults.
  const o = {
    aspects: options.aspects?.length ? options.aspects : DEFAULTS.aspects,
    minArea: options.minArea ?? DEFAULTS.minArea,
    maxArea: options.maxArea ?? DEFAULTS.maxArea,
    margin: options.margin ?? DEFAULTS.margin,
  };
  const within = options.within ?? { x: 0, y: 0, width: 1, height: 1 };
  const rx0 = Math.max(0, Math.floor(within.x * w));
  const ry0 = Math.max(0, Math.floor(within.y * h));
  const rx1 = Math.min(w, Math.ceil((within.x + within.width) * w));
  const ry1 = Math.min(h, Math.ceil((within.y + within.height) * h));
  const rw = rx1 - rx0;
  const rh = ry1 - ry0;
  if (rw < 4 || rh < 4) return null;
  const m = Math.round(Math.min(rw, rh) * o.margin);
  const sx0 = rx0 + m;
  const sy0 = ry0 + m;
  const sw = rw - 2 * m;
  const sh = rh - 2 * m;
  if (sw < 4 || sh < 4) return null;

  const W = w + 1;
  const eI = integral(energy, w, h);
  const lI = integral(lum, w, h);
  const l2I = integral(lum, w, h, true);
  // Faces, grown a little so a title does not touch them.
  const avoid = (options.avoid ?? []).map((f) => {
    const px = f.width * 0.2;
    const py = f.height * 0.25;
    return {
      x: (f.x - px) * w,
      y: (f.y - py) * h,
      width: (f.width + 2 * px) * w,
      height: (f.height + 2 * py) * h,
    };
  });

  const regionArea = rw * rh;
  const areas: number[] = [];
  const steps = 5;
  for (let i = 0; i < steps; i++) {
    areas.push(o.minArea * (o.maxArea / o.minArea) ** (i / (steps - 1)));
  }

  let best: CalmResult | null = null;
  for (const aspect of o.aspects) {
    for (const share of areas) {
      const area = share * regionArea;
      let bw = Math.round(Math.sqrt(area * aspect));
      let bh = Math.round(area / Math.max(1, bw));
      if (bw > sw) {
        bw = sw;
        bh = Math.round(area / bw);
      }
      if (bh > sh || bh < 2 || bw < 2) continue;
      const step = Math.max(1, Math.round(Math.min(sw, sh) / 32));
      const n = bw * bh;
      const minAreaPx = o.minArea * regionArea;
      const sizePenalty = 0.04 * (minAreaPx / n);
      for (let y = sy0; y + bh <= sy0 + sh; y += step) {
        for (let x = sx0; x + bw <= sx0 + sw; x += step) {
          const e = rectSum(eI, W, x, y, x + bw, y + bh) / n;
          const lm = rectSum(lI, W, x, y, x + bw, y + bh) / n;
          const l2 = rectSum(l2I, W, x, y, x + bw, y + bh) / n;
          const std = Math.sqrt(Math.max(0, l2 - lm * lm));
          let score = e + 0.6 * std + sizePenalty;
          if (avoid.length) {
            const r = { x, y, width: bw, height: bh };
            for (const f of avoid) score += 3 * overlapShare(r, f);
          }
          if (!best || score < best.score - 1e-9) {
            best = {
              rect: { x: x / w, y: y / h, width: bw / w, height: bh / h },
              score,
              calmness: Math.max(0, Math.min(1, 1 - (e + 0.6 * std) * 2.5)),
            };
          }
        }
      }
    }
  }
  return best;
}

/** Convenience: busyness map + search in one call. */
export function findCalmRegionInPixels(px: Pixels, options: CalmOptions = {}): CalmResult | null {
  const lum = luminance(px);
  return findCalmRegion(energyMap(px, lum), lum, px.width, px.height, options);
}
