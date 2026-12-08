/**
 * Fast gaussian approximation: three separable box blur passes (running sums, O(1) per pixel
 * regardless of radius). Edges clamp to the nearest pixel, so borders do not darken.
 * Transparent pixels are handled in premultiplied space so colors do not bleed from them.
 */
import type { ImageDataLike } from './types';

/** Box radii whose successive application approximates a gaussian with this sigma (Kutskir). */
export function boxRadiiForSigma(sigma: number, passes = 3): number[] {
  if (!(sigma > 0.3)) return [];
  const wIdeal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - passes * wl * wl - 4 * passes * wl - 3 * passes) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const out: number[] = [];
  for (let i = 0; i < passes; i++) out.push(Math.max(0, ((i < m ? wl : wu) - 1) / 2));
  return out;
}

/** Horizontal box blur of an interleaved RGBA buffer. */
export function boxBlurH(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  w: number,
  h: number,
  r: number,
): void {
  if (r <= 0 || w < 2) {
    dst.set(src);
    return;
  }
  const inv = 1 / (2 * r + 1);
  const last = w - 1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let c = 0; c < 4; c++) {
      const base = row + c;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[base + (k < 0 ? 0 : k > last ? last : k) * 4]!;
      for (let x = 0; x < w; x++) {
        dst[base + x * 4] = sum * inv; // Uint8ClampedArray rounds to nearest
        const add = x + r + 1;
        const sub = x - r;
        sum += src[base + (add > last ? last : add) * 4]! - src[base + (sub < 0 ? 0 : sub) * 4]!;
      }
    }
  }
}

/** Vertical box blur of an interleaved RGBA buffer. */
export function boxBlurV(
  src: Uint8ClampedArray,
  dst: Uint8ClampedArray,
  w: number,
  h: number,
  r: number,
): void {
  if (r <= 0 || h < 2) {
    dst.set(src);
    return;
  }
  const inv = 1 / (2 * r + 1);
  const last = h - 1;
  const stride = w * 4;
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 4; c++) {
      const base = x * 4 + c;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[base + (k < 0 ? 0 : k > last ? last : k) * stride]!;
      for (let y = 0; y < h; y++) {
        dst[base + y * stride] = sum * inv; // Uint8ClampedArray rounds to nearest
        const add = y + r + 1;
        const sub = y - r;
        sum += src[base + (add > last ? last : add) * stride]! - src[base + (sub < 0 ? 0 : sub) * stride]!;
      }
    }
  }
}

function hasTransparency(d: Uint8ClampedArray): boolean {
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true;
  return false;
}

/** Gaussian-like blur in place. sigma in pixels of this image. */
export function blurImageData(img: ImageDataLike, sigma: number): void {
  const radii = boxRadiiForSigma(sigma);
  if (!radii.length || radii.every((r) => r === 0)) return;
  const { width: w, height: h } = img;
  const d = img.data;
  const premul = hasTransparency(d);
  if (premul) {
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]! / 255;
      d[i] = d[i]! * a;
      d[i + 1] = d[i + 1]! * a;
      d[i + 2] = d[i + 2]! * a;
    }
  }
  const tmp = new Uint8ClampedArray(d.length);
  for (const r of radii) {
    boxBlurH(d, tmp, w, h, r);
    boxBlurV(tmp, d, w, h, r);
  }
  if (premul) {
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3]!;
      if (a === 0) {
        d[i] = d[i + 1] = d[i + 2] = 0;
      } else if (a < 255) {
        const s = 255 / a;
        d[i] = d[i]! * s;
        d[i + 1] = d[i + 1]! * s;
        d[i + 2] = d[i + 2]! * s;
      }
    }
  }
}
