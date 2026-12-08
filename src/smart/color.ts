/**
 * Color utilities: palette extraction (k-means in Lab-ish space), WCAG contrast, auto-enhance.
 * Pure functions over RGBA pixels, unit tested.
 */
import type { ImageAdjustments } from '@/core/types';
import type { Pixels } from './analyze';

export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return `#${[r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** Parse "#rrggbb", "#rgb" or "rgb(a)(...)" into RGB (alpha ignored). */
export function parseColor(c: string): RGB | null {
  const hex = hexToRgb(c);
  if (hex) return hex;
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c);
  return m ? [+m[1]!, +m[2]!, +m[3]!] : null;
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance([r, g, b]: RGB): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.x contrast ratio 1..21. */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export type WcagLevel = 'AAA' | 'AA' | 'AA-large' | 'fail';

/** Rating for text; large = at least 24 px regular or 18.66 px bold. */
export function wcagLevel(ratio: number, large = false): WcagLevel {
  if (ratio >= 7 || (large && ratio >= 4.5)) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return large ? 'AA' : 'AA-large';
  return 'fail';
}

/** Best readable text color (near black or white) for a background. */
export function readableOn(bg: RGB): string {
  return contrastRatio(bg, [255, 255, 255]) >= contrastRatio(bg, [17, 17, 17]) ? '#ffffff' : '#111111';
}

/* ---------- Palette ---------- */

/**
 * Extract `k` dominant colors with k-means++ (deterministic seeding by frequency).
 * Pixels are sampled on a grid; near-transparent pixels are skipped.
 * Result is sorted by cluster size (largest first).
 */
export function extractPalette(px: Pixels, k = 5, maxSamples = 6000): { color: string; share: number }[] {
  const { data } = px;
  const total = data.length / 4;
  const step = Math.max(1, Math.floor(total / maxSamples));
  const pts: RGB[] = [];
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    if (data[o + 3]! < 128) continue;
    pts.push([data[o]!, data[o + 1]!, data[o + 2]!]);
  }
  if (!pts.length) return [];
  const dist = (a: RGB, b: RGB) =>
    (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11;
  // k-means++ with deterministic choice: farthest point weighted.
  const centers: RGB[] = [pts[Math.floor(pts.length / 2)]!];
  while (centers.length < Math.min(k, pts.length)) {
    let best = pts[0]!;
    let bestD = -1;
    for (const p of pts) {
      const d = Math.min(...centers.map((c) => dist(p, c)));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    if (bestD <= 0) break;
    centers.push([...best] as RGB);
  }
  const assign = new Int32Array(pts.length);
  for (let iter = 0; iter < 12; iter++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    pts.forEach((p, i) => {
      let bi = 0;
      let bd = Infinity;
      centers.forEach((c, ci) => {
        const d = dist(p, c);
        if (d < bd) {
          bd = d;
          bi = ci;
        }
      });
      assign[i] = bi;
      const s = sums[bi]!;
      s[0]! += p[0];
      s[1]! += p[1];
      s[2]! += p[2];
      s[3]!++;
    });
    let moved = 0;
    centers.forEach((c, ci) => {
      const s = sums[ci]!;
      if (!s[3]) return;
      const n: RGB = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!];
      moved += dist(n, c);
      centers[ci] = n;
    });
    if (moved < 1) break;
  }
  const counts = centers.map(() => 0);
  assign.forEach((a) => counts[a]!++);
  return centers
    .map((c, i) => ({ color: rgbToHex(c), share: counts[i]! / pts.length }))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share);
}

/* ---------- Auto-enhance ---------- */

/**
 * Suggest adjustments that fix exposure, white balance and contrast:
 * - brightness from mean luminance (target ~0.5)
 * - contrast from the 2..98 percentile spread
 * - warmth from the gray-world red/blue imbalance
 * - a mild saturation boost for flat images
 */
export function autoEnhance(px: Pixels): ImageAdjustments {
  const { data } = px;
  const hist = new Uint32Array(256);
  let r = 0,
    b = 0,
    n = 0;
  let satSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const R = data[i]!,
      G = data[i + 1]!,
      B = data[i + 2]!;
    const y = Math.round(0.2126 * R + 0.7152 * G + 0.0722 * B);
    hist[y]!++;
    r += R;
    b += B;
    const mx = Math.max(R, G, B);
    const mn = Math.min(R, G, B);
    satSum += mx ? (mx - mn) / mx : 0;
    n++;
  }
  if (!n) return { brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpen: 0 };
  const pct = (p: number) => {
    const target = n * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i]!;
      if (acc >= target) return i / 255;
    }
    return 1;
  };
  const lo = pct(0.02);
  const hi = pct(0.98);
  const mid = pct(0.5);
  const spread = Math.max(0.05, hi - lo);
  const clamp = (v: number, a: number, z: number) => Math.max(a, Math.min(z, v));
  const brightness = clamp((0.5 - mid) * 0.8, -0.35, 0.35);
  const contrast = clamp((0.85 - spread) * 0.6, -0.15, 0.35);
  const mr = r / n,
    mb = b / n;
  const warmth = clamp(((mb - mr) / 255) * 1.2, -0.3, 0.3);
  const sat = satSum / n;
  const saturation = clamp((0.35 - sat) * 0.6, 0, 0.2);
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    brightness: round(brightness),
    contrast: round(contrast),
    saturation: round(saturation),
    warmth: round(warmth),
    sharpen: 0.15,
  };
}

/* ---------- Palette helpers ---------- */

export interface GradientSuggestion {
  from: string;
  to: string;
  /** Degrees, 0 = left to right (same convention as Fill.linear). */
  angle: number;
}

function saturationOf([r, g, b]: RGB): number {
  const mx = Math.max(r, g, b);
  return mx ? (mx - Math.min(r, g, b)) / mx : 0;
}

/**
 * Two-stop gradients from a palette: pairs that differ enough to read as a gradient (luminance contrast
 * about 1.3..5) but stay harmonious, colorful pairs first. The lighter color starts top-left.
 */
export function paletteGradients(colors: string[], max = 3): GradientSuggestion[] {
  const rgbs = colors.map((c) => parseColor(c)).filter((c): c is RGB => !!c);
  const pairs: { g: GradientSuggestion; score: number }[] = [];
  for (let i = 0; i < rgbs.length; i++) {
    for (let j = i + 1; j < rgbs.length; j++) {
      const a = rgbs[i]!;
      const b = rgbs[j]!;
      const ratio = contrastRatio(a, b);
      if (ratio < 1.3 || ratio > 5) continue;
      const harmony = -Math.abs(Math.log(ratio) - Math.log(2.2));
      const color = (saturationOf(a) + saturationOf(b)) / 2;
      const [light, dark] = relativeLuminance(a) >= relativeLuminance(b) ? [a, b] : [b, a];
      pairs.push({
        g: { from: rgbToHex(light), to: rgbToHex(dark), angle: 135 },
        score: harmony + 0.8 * color,
      });
    }
  }
  return pairs
    .sort((x, y) => y.score - x.score)
    .slice(0, max)
    .map((p) => p.g);
}
