/**
 * Effect layers (blur, pixelate, redact). They read the current target's pixels under their region,
 * i.e. everything already drawn in this container, so they work identically on screen and at
 * export scale. Pixel work is done in JS (no ctx.filter) for deterministic output on every browser.
 */
import type { EffectLayer, Rect } from '@/core/types';
import { blurImageData } from '@/imaging/blur';
import { pixelateImageData } from '@/imaging/pixelate';
import { boxAabb, ellipsePath, pixelRect, roundedRectPath } from './geometry';
import { acquireSurface, releaseSurface } from './surfaces';
import type { Mat, RenderContext, Target } from './types';

function traceEffectShape(ctx: Target['ctx'], l: EffectLayer): void {
  const { width: w, height: h } = l.transform;
  if (l.shape === 'ellipse') ellipsePath(ctx, w, h);
  else roundedRectPath(ctx, 0, 0, w, h, l.cornerRadius);
}

function isOpaque(d: Uint8ClampedArray): boolean {
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return false;
  return true;
}

/**
 * Draw an effect layer. The caller has saved the context and set alpha and blend mode; `m` maps the
 * layer box to the target's device pixels.
 */
export function drawEffectLayer(t: Target, l: EffectLayer, m: Mat, rc: RenderContext): void {
  const ctx = t.ctx;
  const { width: w, height: h } = l.transform;
  if (w === 0 || h === 0) return;
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);

  if (l.kind === 'redact') {
    ctx.fillStyle = l.color;
    ctx.beginPath();
    traceEffectShape(ctx, l);
    ctx.fill();
    return;
  }

  const box = boxAabb(m, w, h);
  let sample: Rect | null;
  let originX = 0;
  let originY = 0;
  let sigma = 0;
  let block = 1;
  if (l.kind === 'blur') {
    sigma = Math.max(0, l.amount) * rc.ds;
    if (sigma < 0.3) return;
    // Pad so pixels near the shape edge are blurred with their real neighbours.
    sample = pixelRect(boxAabb(m, w, h, Math.ceil(sigma * 3) + 1), t.width, t.height);
  } else {
    block = Math.max(1, Math.round(Math.max(0, l.amount) * rc.ds));
    if (block < 2) return;
    sample = pixelRect(boxAabb(m, w, h, 1), t.width, t.height);
  }
  if (!sample) return;
  if (l.kind === 'pixelate') {
    // Grid anchored at the effect's own top-left corner, independent of clipping.
    originX = Math.floor(box.x) - sample.x;
    originY = Math.floor(box.y) - sample.y;
  }

  const img = ctx.getImageData(sample.x, sample.y, sample.width, sample.height);
  const opaque = isOpaque(img.data);
  if (l.kind === 'blur') blurImageData(img, sigma);
  else pixelateImageData(img, block, originX, originY);

  const scratch = acquireSurface(sample.width, sample.height);
  try {
    scratch.ctx.putImageData(img, 0, 0);
    ctx.beginPath();
    traceEffectShape(ctx, l);
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Over transparent content the processed pixels must replace (not cover) the originals,
    // otherwise sharp details would stay visible through the semi-transparent result.
    if (!opaque && l.opacity >= 1 && l.blendMode === 'normal') {
      ctx.clearRect(sample.x, sample.y, sample.width, sample.height);
    }
    ctx.drawImage(
      scratch.canvas,
      0,
      0,
      sample.width,
      sample.height,
      sample.x,
      sample.y,
      sample.width,
      sample.height,
    );
  } finally {
    releaseSurface(scratch);
  }
}
