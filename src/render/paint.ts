/** Fills, gradients, blurred image fills, shadows and blend modes. */
import { coverCrop } from '@/core/doc';
import type { BlendMode, Fill, Id, Shadow } from '@/core/types';
import { blurImageData } from '@/imaging/blur';
import { linearGradientLine } from './geometry';
import { Lru } from './lru';
import { sourceBitmap } from './source';
import { context2d, createCanvas, freeCanvas, type AnyCanvas } from './surfaces';
import type { Ctx2D, RenderContext, RenderQuality } from './types';

export function blendOp(mode: BlendMode): GlobalCompositeOperation {
  return mode === 'normal' ? 'source-over' : mode;
}

function addStops(g: CanvasGradient, stops: { offset: number; color: string }[]): void {
  for (const s of stops) {
    try {
      g.addColorStop(Math.min(1, Math.max(0, s.offset)), s.color);
    } catch {
      /* invalid color string: skip the stop */
    }
  }
}

/** Canvas fill style for solid / gradient fills over a w x h box; null for none and image fills. */
export function fillStyleFor(ctx: Ctx2D, fill: Fill, w: number, h: number): string | CanvasGradient | null {
  switch (fill.type) {
    case 'solid':
      return fill.color;
    case 'linear': {
      const l = linearGradientLine(fill.angle, w, h);
      const g = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1);
      addStops(g, fill.stops);
      return g;
    }
    case 'radial': {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
      addStops(g, fill.stops);
      return g;
    }
    default:
      return null;
  }
}

/**
 * Fill the path built by `trace` (in the current transform, box 0..w x 0..h) with any Fill.
 * Image-blur fills are drawn clipped to the path. Returns false when nothing was painted.
 */
export function paintFill(
  ctx: Ctx2D,
  fill: Fill,
  w: number,
  h: number,
  rc: RenderContext,
  trace: () => void,
): boolean {
  if (fill.type === 'none') return false;
  if (fill.type === 'image-blur') {
    ctx.save();
    ctx.beginPath();
    trace();
    ctx.clip();
    const ok = drawBlurredCover(ctx, fill.assetId, fill.blur, fill.dim, w, h, rc);
    ctx.restore();
    return ok;
  }
  const style = fillStyleFor(ctx, fill, w, h);
  if (!style) return false;
  ctx.fillStyle = style;
  ctx.beginPath();
  trace();
  ctx.fill();
  return true;
}

/* ---------- Shadows ---------- */

/** Canvas shadows ignore the transform, so blur and offsets are converted to device px here. */
export function applyShadow(ctx: Ctx2D, s: Shadow, ds: number): void {
  ctx.shadowColor = s.color;
  ctx.shadowBlur = Math.max(0, s.blur) * ds;
  ctx.shadowOffsetX = s.offsetX * ds;
  ctx.shadowOffsetY = s.offsetY * ds;
}

export function clearShadow(ctx: Ctx2D): void {
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

/**
 * Draw only the shadow of a shape: the shape itself is moved off the canvas in device space and the
 * shadow offset moves the shadow back. Content drawn afterwards (e.g. a clipped image) then sits on
 * a shadow that is not clipped away and that does not depend on the content's transparency.
 */
export function drawShadowOnly(
  ctx: Ctx2D,
  s: Shadow,
  ds: number,
  w: number,
  h: number,
  trace: () => void,
): void {
  const m = ctx.getTransform();
  // Rightmost device x of the box (0,0,w,h); shifting left by more than that moves the shape off canvas.
  const right = m.e + Math.max(0, m.a * w) + Math.max(0, m.c * h);
  const shift = Math.ceil(Math.max(0, right)) + 256;
  ctx.save();
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e - shift, m.f);
  ctx.shadowColor = s.color;
  ctx.shadowBlur = Math.max(0, s.blur) * ds;
  ctx.shadowOffsetX = s.offsetX * ds + shift;
  ctx.shadowOffsetY = s.offsetY * ds;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  trace();
  ctx.fill();
  ctx.restore();
}

/* ---------- Blurred image fills ---------- */

interface BlurredCover {
  canvas: AnyCanvas;
  width: number;
  height: number;
}

const blurred = new Lru<BlurredCover>(6, 192 * 1024 * 1024, (e) => freeCanvas(e.canvas));

/** Quantize the device scale (half-octave steps) so zooming does not recompute on every frame. */
function quantScale(ds: number): number {
  return Math.pow(2, Math.round(Math.log2(Math.max(ds, 1e-3)) * 2) / 2);
}

function blurredKey(assetId: Id, q: RenderQuality, blur: number, w: number, h: number, ds: number): string {
  return `${assetId}|${q}|${blur}|${Math.round(w)}x${Math.round(h)}|${quantScale(ds)}`;
}

/**
 * Cover-fit blurred copy of an asset for a w x h box, computed at a reduced working resolution:
 * a blur of sigma S device px is done as a ~4 px blur on an image downscaled by S / 4, then drawn
 * upscaled. Result is resolution independent and cheap at any export scale.
 */
function getBlurredCover(
  assetId: Id,
  quality: RenderQuality,
  blur: number,
  w: number,
  h: number,
  ds: number,
): BlurredCover | null {
  const src = sourceBitmap(assetId, quality);
  if (!src || w <= 0 || h <= 0) return null;
  const key = blurredKey(assetId, src.quality, blur, w, h, ds);
  const hit = blurred.get(key);
  if (hit) return hit;
  const qs = quantScale(ds);
  const sigmaDev = Math.max(0, blur) * qs;
  const k = Math.max(1, sigmaDev / 4);
  let ws = qs / k;
  const MAX_SIDE = 2048;
  ws = Math.min(ws, MAX_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * ws));
  const ch = Math.max(1, Math.round(h * ws));
  const bmp = src.bitmap;
  const crop = coverCrop(bmp.width, bmp.height, w, h);
  const canvas = createCanvas(cw, ch);
  const ctx = context2d(canvas);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bmp,
    crop.x * bmp.width,
    crop.y * bmp.height,
    crop.width * bmp.width,
    crop.height * bmp.height,
    0,
    0,
    cw,
    ch,
  );
  const sigmaWork = Math.max(0, blur) * ws;
  if (sigmaWork > 0.3) {
    const img = ctx.getImageData(0, 0, cw, ch);
    blurImageData(img, sigmaWork);
    ctx.putImageData(img, 0, 0);
  }
  const entry = { canvas, width: cw, height: ch };
  blurred.set(key, entry, cw * ch * 4);
  return entry;
}

/** Draw a blurred, cover-fit image into (0,0,w,h) of the current transform, then darken by dim. */
export function drawBlurredCover(
  ctx: Ctx2D,
  assetId: Id,
  blur: number,
  dim: number,
  w: number,
  h: number,
  rc: RenderContext,
): boolean {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (blur <= 0) {
    // No blur: draw the cover crop straight from the bitmap at full fidelity.
    const src = sourceBitmap(assetId, rc.opts.quality);
    if (!src) return false;
    const b = src.bitmap;
    const c = coverCrop(b.width, b.height, w, h);
    ctx.drawImage(b, c.x * b.width, c.y * b.height, c.width * b.width, c.height * b.height, 0, 0, w, h);
  } else {
    const e = getBlurredCover(assetId, rc.opts.quality, blur, w, h, rc.ds);
    if (!e) return false;
    ctx.drawImage(e.canvas, 0, 0, e.width, e.height, 0, 0, w, h);
  }
  if (dim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, dim)})`;
    ctx.fillRect(0, 0, w, h);
  }
  return true;
}

/** Precompute and pin a blurred cover (export). Returns an unpin function. */
export function pinBlurredCover(
  assetId: Id,
  quality: RenderQuality,
  blur: number,
  w: number,
  h: number,
  ds: number,
): () => void {
  if (blur <= 0) return () => {};
  const e = getBlurredCover(assetId, quality, blur, w, h, ds);
  const src = sourceBitmap(assetId, quality);
  if (!e || !src) return () => {};
  const key = blurredKey(assetId, src.quality, blur, w, h, ds);
  blurred.pin(key);
  return () => {
    blurred.unpin(key);
  };
}

export function clearBlurCache(): void {
  blurred.clear();
}
