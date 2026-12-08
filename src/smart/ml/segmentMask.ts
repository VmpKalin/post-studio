/**
 * Mask post-processing for background removal. Pure functions over Float32 masks (0..1), worker safe,
 * unit tested.
 *
 * Pipeline: the segmenter runs on a downscaled copy; its soft mask is tightened (refineMask), feathered
 * (featherMask), then refined against the image itself with a guided filter (edges follow the photo, not
 * the 256 px model grid). The guided filter coefficients are computed at low resolution and upsampled
 * bilinearly when the alpha is applied to the full-resolution pixels ("fast guided filter").
 */
import { boxMean } from '../calm';

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Tighten a soft mask: values below `lo` become 0, above `hi` become 1, smooth in between. */
export function refineMask(mask: Float32Array, lo = 0.3, hi = 0.7): Float32Array {
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = smoothstep(lo, hi, mask[i]!);
  return out;
}

/** Feather (soften) a mask edge with two box passes (close to a Gaussian of sigma ~ radius / 1.2). */
export function featherMask(mask: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius < 1) return mask.slice();
  const r = Math.max(1, Math.round(radius / 1.5));
  return boxMean(boxMean(mask, w, h, r), w, h, r);
}

/** Luminance 0..1 of an RGBA buffer. */
export function grayOf(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) / 255;
  }
  return out;
}

/** Mean mask value (share of the image that is foreground). */
export function maskCoverage(mask: Float32Array): number {
  let s = 0;
  for (const v of mask) s += v;
  return mask.length ? s / mask.length : 0;
}

export interface GuidedCoeffs {
  a: Float32Array;
  b: Float32Array;
  width: number;
  height: number;
}

/**
 * Guided filter coefficients (He et al.): output = a * guide + b, locally linear in the guide image,
 * so mask edges snap to image edges. `eps` controls smoothing (larger = closer to a plain blur).
 */
export function guidedFilter(
  guide: Float32Array,
  src: Float32Array,
  w: number,
  h: number,
  r: number,
  eps: number,
): GuidedCoeffs {
  const n = w * h;
  const ip = new Float32Array(n);
  const ii = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    ip[i] = guide[i]! * src[i]!;
    ii[i] = guide[i]! * guide[i]!;
  }
  const mI = boxMean(guide, w, h, r);
  const mP = boxMean(src, w, h, r);
  const mIP = boxMean(ip, w, h, r);
  const mII = boxMean(ii, w, h, r);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = mII[i]! - mI[i]! * mI[i]!;
    const cov = mIP[i]! - mI[i]! * mP[i]!;
    a[i] = cov / (varI + eps);
    b[i] = mP[i]! - a[i]! * mI[i]!;
  }
  return { a: boxMean(a, w, h, r), b: boxMean(b, w, h, r), width: w, height: h };
}

/** Apply guided coefficients at low resolution (same size as the guide). */
export function guidedAlpha(guide: Float32Array, c: GuidedCoeffs): Float32Array {
  const out = new Float32Array(guide.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(1, c.a[i]! * guide[i]! + c.b[i]!));
  return out;
}

/** Source index and weight tables for bilinear upsampling from `src` to `dst` samples (pixel centers). */
function axisTable(dst: number, src: number) {
  const i0 = new Int32Array(dst);
  const i1 = new Int32Array(dst);
  const f = new Float32Array(dst);
  const s = src / dst;
  for (let d = 0; d < dst; d++) {
    const x = Math.max(0, Math.min(src - 1, (d + 0.5) * s - 0.5));
    const x0 = Math.floor(x);
    i0[d] = x0;
    i1[d] = Math.min(src - 1, x0 + 1);
    f[d] = x - x0;
  }
  return { i0, i1, f };
}

/**
 * Write the alpha into a full-resolution RGBA buffer (in place): guided coefficients are upsampled
 * bilinearly and evaluated with the full-resolution luminance, then a light edge curve removes haze.
 * Existing alpha is multiplied, so already transparent pixels stay transparent.
 */
export function applyGuidedAlpha(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  c: GuidedCoeffs,
  curve: { lo: number; hi: number } = { lo: 0.04, hi: 0.96 },
): void {
  const xs = axisTable(w, c.width);
  const ys = axisTable(h, c.height);
  const cw = c.width;
  for (let y = 0; y < h; y++) {
    const r0 = ys.i0[y]! * cw;
    const r1 = ys.i1[y]! * cw;
    const fy = ys.f[y]!;
    for (let x = 0; x < w; x++) {
      const x0 = xs.i0[x]!;
      const x1 = xs.i1[x]!;
      const fx = xs.f[x]!;
      const a =
        (c.a[r0 + x0]! * (1 - fx) + c.a[r0 + x1]! * fx) * (1 - fy) +
        (c.a[r1 + x0]! * (1 - fx) + c.a[r1 + x1]! * fx) * fy;
      const b =
        (c.b[r0 + x0]! * (1 - fx) + c.b[r0 + x1]! * fx) * (1 - fy) +
        (c.b[r1 + x0]! * (1 - fx) + c.b[r1 + x1]! * fx) * fy;
      const o = (y * w + x) * 4;
      const g = (0.299 * data[o]! + 0.587 * data[o + 1]! + 0.114 * data[o + 2]!) / 255;
      const alpha = smoothstep(curve.lo, curve.hi, Math.max(0, Math.min(1, a * g + b)));
      data[o + 3] = Math.round(data[o + 3]! * alpha);
    }
  }
}

/** Full low-resolution refinement: tighten, feather, guided filter. Returns coefficients to upsample. */
export function prepareAlpha(
  rawMask: Float32Array,
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  opts: { feather?: number; radius?: number; eps?: number } = {},
): { coeffs: GuidedCoeffs; mask: Float32Array } {
  const long = Math.max(w, h);
  const feather = opts.feather ?? Math.max(1, long / 384);
  const mask = featherMask(refineMask(rawMask), w, h, feather);
  const guide = grayOf(rgba, w, h);
  const coeffs = guidedFilter(
    guide,
    mask,
    w,
    h,
    opts.radius ?? Math.max(2, Math.round(long / 96)),
    opts.eps ?? 1e-3,
  );
  return { coeffs, mask };
}

/** Bilinear resize of a single-channel mask (used when the model returns a different mask size). */
export function resizeMask(mask: Float32Array, w: number, h: number, nw: number, nh: number): Float32Array {
  if (w === nw && h === nh) return mask;
  const xs = axisTable(nw, w);
  const ys = axisTable(nh, h);
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const r0 = ys.i0[y]! * w;
    const r1 = ys.i1[y]! * w;
    const fy = ys.f[y]!;
    for (let x = 0; x < nw; x++) {
      const x0 = xs.i0[x]!;
      const x1 = xs.i1[x]!;
      const fx = xs.f[x]!;
      out[y * nw + x] =
        (mask[r0 + x0]! * (1 - fx) + mask[r0 + x1]! * fx) * (1 - fy) +
        (mask[r1 + x0]! * (1 - fx) + mask[r1 + x1]! * fx) * fy;
    }
  }
  return out;
}
