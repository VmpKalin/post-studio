/**
 * Pure pixel adjustments (brightness, contrast, saturation, warmth, sharpen) on RGBA ImageData.
 * Runs inside the adjust worker and, as a fallback, on the main thread. Alpha is never changed.
 */
import type { ImageAdjustments } from '@/core/types';
import type { ImageDataLike } from './types';

const EPS = 1e-4;

export function isIdentityAdjustments(a: ImageAdjustments): boolean {
  return (
    Math.abs(a.brightness) < EPS &&
    Math.abs(a.contrast) < EPS &&
    Math.abs(a.saturation) < EPS &&
    Math.abs(a.warmth) < EPS &&
    a.sharpen < EPS
  );
}

const clamp1 = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : v);

/**
 * Per channel lookup tables for the point operations: warmth, then brightness, then contrast.
 * Identity adjustments produce identity tables exactly.
 */
export function buildChannelLuts(
  adj: ImageAdjustments,
): [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] {
  const b = clamp1(adj.brightness);
  const c = clamp1(adj.contrast);
  const w = clamp1(adj.warmth);
  // Classic contrast factor; c = 1 gives ~3x, c = -1 gives ~1/3x around mid grey.
  const C = c * 128;
  const factor = (259 * (C + 255)) / (255 * (259 - C));
  // Warmth: push red up and blue down (or the reverse), green slightly.
  const shift = [28 * w, 6 * w, -28 * w] as const;
  const luts: [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray] = [
    new Uint8ClampedArray(256),
    new Uint8ClampedArray(256),
    new Uint8ClampedArray(256),
  ];
  for (let ch = 0; ch < 3; ch++) {
    const lut = luts[ch]!;
    const s = shift[ch]!;
    for (let v = 0; v < 256; v++) {
      let x = v + s;
      // Brightness: lighten toward white / darken toward black, at most half way.
      x = b >= 0 ? x + (255 - x) * b * 0.5 : x * (1 + b * 0.5);
      x = factor * (x - 128) + 128;
      lut[v] = Math.round(x);
    }
  }
  return luts;
}

/** Apply all adjustments in place. */
export function applyAdjustments(img: ImageDataLike, adj: ImageAdjustments): void {
  if (isIdentityAdjustments(adj)) return;
  const d = img.data;
  const n = d.length;
  const pointOps =
    Math.abs(adj.brightness) >= EPS || Math.abs(adj.contrast) >= EPS || Math.abs(adj.warmth) >= EPS;
  if (pointOps) {
    const [lr, lg, lb] = buildChannelLuts(adj);
    for (let i = 0; i < n; i += 4) {
      d[i] = lr[d[i]!]!;
      d[i + 1] = lg[d[i + 1]!]!;
      d[i + 2] = lb[d[i + 2]!]!;
    }
  }
  const s = clamp1(adj.saturation);
  if (Math.abs(s) >= EPS) saturate(img, 1 + s);
  if (adj.sharpen >= EPS) sharpen(img, Math.min(1, adj.sharpen));
}

/** Scale chroma around Rec. 709 luma. factor 0 = greyscale, 1 = unchanged. */
export function saturate(img: ImageDataLike, factor: number): void {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]!;
    const g = d[i + 1]!;
    const b = d[i + 2]!;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    d[i] = l + (r - l) * factor;
    d[i + 1] = l + (g - l) * factor;
    d[i + 2] = l + (b - l) * factor;
  }
}

/** 3x3 cross sharpen (center 1 + 4k, neighbours -k), edges clamped. amount 0..1 maps to k. */
export function sharpen(img: ImageDataLike, amount: number): void {
  const { width: w, height: h } = img;
  if (w < 1 || h < 1 || amount <= 0) return;
  const d = img.data;
  const src = d.slice();
  const k = amount;
  const center = 1 + 4 * k;
  const row = w * 4;
  for (let y = 0; y < h; y++) {
    const up = y > 0 ? -row : 0;
    const down = y < h - 1 ? row : 0;
    for (let x = 0; x < w; x++) {
      const i = y * row + x * 4;
      const left = x > 0 ? -4 : 0;
      const right = x < w - 1 ? 4 : 0;
      for (let c = 0; c < 3; c++) {
        const j = i + c;
        d[j] = center * src[j]! - k * (src[j + up]! + src[j + down]! + src[j + left]! + src[j + right]!);
      }
    }
  }
}
