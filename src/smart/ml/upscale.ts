/**
 * Non-ML image upscaler ("improved scaling", not AI). Pure functions over RGBA buffers, worker safe,
 * unit tested.
 *
 * - Separable Lanczos-3 resampling in premultiplied alpha (no color fringes at transparent edges).
 * - Anti-ringing: every output sample is clamped to the range of its 2 x 2 source neighborhood, which
 *   removes Lanczos halos around hard edges while keeping their sharpness.
 * - A mild luminance unsharp mask with a noise threshold restores perceived crispness.
 *
 * No credible small super-resolution model runs with the packages installed here (no ONNX / TF.js
 * runtime), so this is classic signal processing and the UI says so.
 */
import { boxBlur1 } from '../analyze';

export interface RGBAImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function lanczos(x: number, a = 3): number {
  if (x === 0) return 1;
  if (x <= -a || x >= a) return 0;
  const px = Math.PI * x;
  return (a * Math.sin(px) * Math.sin(px / a)) / (px * px);
}

interface Taps {
  /** outSize * n source indices (edge clamped). */
  idx: Int32Array;
  /** outSize * n normalized weights. */
  w: Float32Array;
  n: number;
  /** Nearest two source samples per output sample (for anti-ringing). */
  near0: Int32Array;
  near1: Int32Array;
}

export function buildTaps(inSize: number, outSize: number, a = 3): Taps {
  const scale = outSize / inSize;
  const fs = Math.max(1, 1 / scale);
  const support = a * fs;
  const n = Math.ceil(support) * 2 + 1;
  const idx = new Int32Array(outSize * n);
  const w = new Float32Array(outSize * n);
  const near0 = new Int32Array(outSize);
  const near1 = new Int32Array(outSize);
  for (let d = 0; d < outSize; d++) {
    const center = (d + 0.5) / scale - 0.5;
    const first = Math.floor(center - support) + 1;
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const j = first + k;
      const wt = lanczos((center - j) / fs, a);
      idx[d * n + k] = Math.max(0, Math.min(inSize - 1, j));
      w[d * n + k] = wt;
      sum += wt;
    }
    if (sum !== 0) for (let k = 0; k < n; k++) w[d * n + k]! /= sum;
    const c0 = Math.max(0, Math.min(inSize - 1, Math.floor(center)));
    near0[d] = c0;
    near1[d] = Math.min(inSize - 1, Math.max(0, Math.floor(center) + 1));
  }
  return { idx, w, n, near0, near1 };
}

/**
 * Lanczos-3 resample to outW x outH with premultiplied alpha and anti-ringing clamp.
 * `onProgress` receives 0..1 while the vertical pass runs.
 */
export function resampleLanczos(
  src: RGBAImage,
  outW: number,
  outH: number,
  onProgress?: (p: number) => void,
): Uint8ClampedArray {
  const { data, width: iw, height: ih } = src;
  // Premultiplied float copy.
  const pm = new Float32Array(iw * ih * 4);
  for (let i = 0; i < pm.length; i += 4) {
    const a = data[i + 3]! / 255;
    pm[i] = data[i]! * a;
    pm[i + 1] = data[i + 1]! * a;
    pm[i + 2] = data[i + 2]! * a;
    pm[i + 3] = data[i + 3]!;
  }
  const tx = buildTaps(iw, outW);
  const ty = buildTaps(ih, outH);
  // Horizontal pass: ih rows x outW.
  const tmp = new Float32Array(outW * ih * 4);
  for (let y = 0; y < ih; y++) {
    const row = y * iw * 4;
    for (let x = 0; x < outW; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      const base = x * tx.n;
      for (let k = 0; k < tx.n; k++) {
        const wt = tx.w[base + k]!;
        if (wt === 0) continue;
        const o = row + tx.idx[base + k]! * 4;
        r += pm[o]! * wt;
        g += pm[o + 1]! * wt;
        b += pm[o + 2]! * wt;
        a += pm[o + 3]! * wt;
      }
      const t = (y * outW + x) * 4;
      tmp[t] = r;
      tmp[t + 1] = g;
      tmp[t + 2] = b;
      tmp[t + 3] = a;
    }
  }
  // Vertical pass + anti-ringing + unpremultiply.
  const out = new Uint8ClampedArray(outW * outH * 4);
  const acc = new Float32Array(4);
  const report = Math.max(1, Math.floor(outH / 20));
  for (let y = 0; y < outH; y++) {
    const base = y * ty.n;
    const sy0 = ty.near0[y]! * iw;
    const sy1 = ty.near1[y]! * iw;
    for (let x = 0; x < outW; x++) {
      acc.fill(0);
      for (let k = 0; k < ty.n; k++) {
        const wt = ty.w[base + k]!;
        if (wt === 0) continue;
        const o = (ty.idx[base + k]! * outW + x) * 4;
        acc[0]! += tmp[o]! * wt;
        acc[1]! += tmp[o + 1]! * wt;
        acc[2]! += tmp[o + 2]! * wt;
        acc[3]! += tmp[o + 3]! * wt;
      }
      const p00 = (sy0 + tx.near0[x]!) * 4;
      const p01 = (sy0 + tx.near1[x]!) * 4;
      const p10 = (sy1 + tx.near0[x]!) * 4;
      const p11 = (sy1 + tx.near1[x]!) * 4;
      for (let c = 0; c < 4; c++) {
        const v0 = pm[p00 + c]!,
          v1 = pm[p01 + c]!,
          v2 = pm[p10 + c]!,
          v3 = pm[p11 + c]!;
        const lo = Math.min(v0, v1, v2, v3);
        const hi = Math.max(v0, v1, v2, v3);
        acc[c] = Math.max(lo, Math.min(hi, acc[c]!));
      }
      const o = (y * outW + x) * 4;
      const a = acc[3]!;
      if (a <= 0.5) {
        out[o + 3] = 0;
        continue;
      }
      const inv = 255 / a;
      out[o] = acc[0]! * inv;
      out[o + 1] = acc[1]! * inv;
      out[o + 2] = acc[2]! * inv;
      out[o + 3] = a;
    }
    if (onProgress && y % report === 0) onProgress(y / outH);
  }
  return out;
}

/** In-place luminance unsharp mask. `amount` ~0.3..1, `radius` in px, `threshold` 0..1 (ignore noise). */
export function unsharpMask(
  img: RGBAImage,
  {
    amount = 0.5,
    radius = 1,
    threshold = 0.012,
  }: { amount?: number; radius?: number; threshold?: number } = {},
): void {
  const { data, width: w, height: h } = img;
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
    lum[j] = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
  }
  const blur = lum.slice();
  const r = Math.max(1, Math.round(radius));
  boxBlur1(blur, w, h, r);
  boxBlur1(blur, w, h, r);
  for (let j = 0, i = 0; j < lum.length; j++, i += 4) {
    if (data[i + 3] === 0) continue;
    const d = lum[j]! - blur[j]!;
    if (Math.abs(d) < threshold) continue;
    const add = amount * d * 255;
    data[i] = data[i]! + add;
    data[i + 1] = data[i + 1]! + add;
    data[i + 2] = data[i + 2]! + add;
  }
}

/** Output size for an upscale, limited to `maxPixels` (keeps the aspect ratio). */
export function upscaleSize(
  w: number,
  h: number,
  factor: number,
  maxPixels: number,
): { width: number; height: number } {
  let f = factor;
  if (w * h * f * f > maxPixels) f = Math.sqrt(maxPixels / (w * h));
  f = Math.max(1, f);
  return { width: Math.max(1, Math.round(w * f)), height: Math.max(1, Math.round(h * f)) };
}

/** Full upscale: Lanczos-3 with anti-ringing, then a mild unsharp mask. */
export function upscaleImage(
  src: RGBAImage,
  outW: number,
  outH: number,
  onProgress?: (p: number) => void,
): RGBAImage {
  const data = resampleLanczos(src, outW, outH, onProgress);
  const img = { data, width: outW, height: outH };
  const factor = outW / src.width;
  unsharpMask(img, { amount: factor >= 1.5 ? 0.6 : 0.4, radius: factor >= 1.5 ? 2 : 1 });
  return img;
}
