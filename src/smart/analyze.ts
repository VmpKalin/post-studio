/**
 * Fast, model-free photo analysis on a small RGBA buffer (typically 256 px long side).
 * Runs in a worker. Used by the collage engine (smart crop, hero choice) and title placement.
 */
import type { Rect } from '@/core/types';

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface PhotoAnalysis {
  /** Variance of the Laplacian on luminance, normalized roughly to 0..1. */
  sharpness: number;
  /** Mean luminance 0..1. */
  brightness: number;
  /** Colorfulness (Hasler-Susstrunk) normalized 0..1. */
  colorfulness: number;
  /** Important region, normalized 0..1. */
  focus: Rect;
  /** Faces, normalized 0..1 (filled by the face detector when available). */
  faces: Rect[];
}

export function luminance(px: Pixels): Float32Array {
  const { data, width, height } = px;
  const out = new Float32Array(width * height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
  }
  return out;
}

export function laplacianVariance(lum: Float32Array, w: number, h: number): number {
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * lum[i]! - lum[i - 1]! - lum[i + 1]! - lum[i - w]! - lum[i + w]!;
      sum += v;
      sum2 += v * v;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

export function colorfulness(px: Pixels): number {
  const { data } = px;
  let srg = 0,
    srg2 = 0,
    syb = 0,
    syb2 = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!,
      g = data[i + 1]!,
      b = data[i + 2]!;
    const rg = r - g;
    const yb = 0.5 * (r + g) - b;
    srg += rg;
    srg2 += rg * rg;
    syb += yb;
    syb2 += yb * yb;
  }
  const mrg = srg / n,
    myb = syb / n;
  const sdrg = Math.sqrt(Math.max(0, srg2 / n - mrg * mrg));
  const sdyb = Math.sqrt(Math.max(0, syb2 / n - myb * myb));
  const c = Math.sqrt(sdrg ** 2 + sdyb ** 2) + 0.3 * Math.sqrt(mrg ** 2 + myb ** 2);
  return Math.min(1, c / 110);
}

/**
 * Saliency map: local contrast (gradient magnitude, blurred) + color distinctiveness + mild center bias.
 * Returns a Float32Array of the same size, 0..1.
 */
export function saliencyMap(px: Pixels, lum = luminance(px)): Float32Array {
  const { data, width: w, height: h } = px;
  const map = new Float32Array(w * h);
  // Mean color
  let mr = 0,
    mg = 0,
    mb = 0;
  for (let i = 0; i < data.length; i += 4) {
    mr += data[i]!;
    mg += data[i + 1]!;
    mb += data[i + 2]!;
  }
  const n = w * h;
  mr /= n;
  mg /= n;
  mb /= n;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = x > 0 && x < w - 1 ? lum[i + 1]! - lum[i - 1]! : 0;
      const gy = y > 0 && y < h - 1 ? lum[i + w]! - lum[i - w]! : 0;
      const grad = Math.sqrt(gx * gx + gy * gy);
      const k = i * 4;
      const cd = Math.sqrt((data[k]! - mr) ** 2 + (data[k + 1]! - mg) ** 2 + (data[k + 2]! - mb) ** 2) / 441;
      const dx = (x / w - 0.5) * 2;
      const dy = (y / h - 0.5) * 2;
      const center = 1 - Math.min(1, Math.sqrt(dx * dx + dy * dy) / 1.4);
      map[i] = grad * 2 + cd + center * 0.35;
    }
  }
  boxBlur1(map, w, h, Math.max(2, Math.round(Math.min(w, h) / 24)));
  let max = 0;
  for (const v of map) if (v > max) max = v;
  if (max > 0) for (let i = 0; i < map.length; i++) map[i]! /= max;
  return map;
}

/** In-place separable box blur of a single channel float map. */
export function boxBlur1(map: Float32Array, w: number, h: number, r: number): void {
  const tmp = new Float32Array(map.length);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += map[y * w + Math.min(w - 1, Math.max(0, x))]!;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / win;
      const add = Math.min(w - 1, x + r + 1);
      const sub = Math.max(0, x - r);
      acc += map[y * w + add]! - map[y * w + sub]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]!;
    for (let y = 0; y < h; y++) {
      map[y * w + x] = acc / win;
      const add = Math.min(h - 1, y + r + 1);
      const sub = Math.max(0, y - r);
      acc += tmp[add * w + x]! - tmp[sub * w + x]!;
    }
  }
}

/** Smallest box containing `share` of the total saliency mass, normalized 0..1. */
export function focusRect(map: Float32Array, w: number, h: number, share = 0.6): Rect {
  const colSum = new Float64Array(w);
  const rowSum = new Float64Array(h);
  let total = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = map[y * w + x]! ** 2; // emphasize peaks
      colSum[x]! += v;
      rowSum[y]! += v;
      total += v;
    }
  const trim = (arr: Float64Array) => {
    const cut = (total * (1 - share)) / 2;
    let a = 0,
      b = arr.length - 1,
      s = 0;
    while (a < b && s + arr[a]! < cut) s += arr[a++]!;
    s = 0;
    while (b > a && s + arr[b]! < cut) s += arr[b--]!;
    return [a, b + 1] as const;
  };
  if (total <= 0) return { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
  const [x0, x1] = trim(colSum);
  const [y0, y1] = trim(rowSum);
  return { x: x0 / w, y: y0 / h, width: Math.max(1, x1 - x0) / w, height: Math.max(1, y1 - y0) / h };
}

export function analyzePixels(px: Pixels): PhotoAnalysis {
  const lum = luminance(px);
  let b = 0;
  for (const v of lum) b += v;
  const sal = saliencyMap(px, lum);
  return {
    sharpness: Math.min(1, laplacianVariance(lum, px.width, px.height) * 40),
    brightness: b / lum.length,
    colorfulness: colorfulness(px),
    focus: focusRect(sal, px.width, px.height),
    faces: [],
  };
}

/**
 * Find the calmest region for a title: a band (top / middle / bottom) of the image with the lowest
 * saliency. Returns a normalized rect.
 */
export function calmestBand(map: Float32Array, w: number, h: number, bandShare = 0.3): Rect {
  const bandH = Math.max(1, Math.round(h * bandShare));
  let best = 0;
  let bestScore = Infinity;
  for (let y0 = 0; y0 + bandH <= h; y0 += Math.max(1, Math.round(h / 20))) {
    let s = 0;
    for (let y = y0; y < y0 + bandH; y++) for (let x = 0; x < w; x++) s += map[y * w + x]!;
    if (s < bestScore) {
      bestScore = s;
      best = y0;
    }
  }
  return { x: 0, y: best / h, width: 1, height: bandH / h };
}

/** Hero score: sharp, has faces, colorful, well exposed, and a clear subject. */
export function heroScore(a: PhotoAnalysis, aspectRatio: number): number {
  const exposure = 1 - Math.min(1, Math.abs(a.brightness - 0.5) * 2);
  const subject = 1 - Math.min(1, a.focus.width * a.focus.height * 1.5);
  const faces = Math.min(1, a.faces.length * 0.5);
  const shape = aspectRatio >= 1 ? 1 : 0.85; // landscape photos make better heroes in most layouts
  return (
    0.35 * a.sharpness + 0.25 * faces + 0.15 * a.colorfulness + 0.1 * exposure + 0.1 * subject + 0.05 * shape
  );
}

/** Index of the best hero candidate. */
export function suggestHero(analyses: PhotoAnalysis[], aspects: number[]): number {
  let best = 0;
  let bestScore = -Infinity;
  analyses.forEach((a, i) => {
    const s = heroScore(a, aspects[i] ?? 1);
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  });
  return best;
}

/** Merge faces into the focus rect so smart crop keeps them visible. */
export function focusWithFaces(a: PhotoAnalysis): Rect {
  if (!a.faces.length) return a.focus;
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const f of a.faces) {
    x1 = Math.min(x1, f.x);
    y1 = Math.min(y1, f.y);
    x2 = Math.max(x2, f.x + f.width);
    y2 = Math.max(y2, f.y + f.height);
  }
  // Add headroom around faces.
  const padX = (x2 - x1) * 0.25;
  const padY = (y2 - y1) * 0.35;
  x1 = Math.max(0, x1 - padX);
  y1 = Math.max(0, y1 - padY);
  x2 = Math.min(1, x2 + padX);
  y2 = Math.min(1, y2 + padY);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}
