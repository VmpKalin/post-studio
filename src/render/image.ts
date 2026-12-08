/** Image layers: crop, adjustments (cached, worker computed), rounded corners, shadow, inner stroke. */
import type { ImageLayer } from '@/core/types';
import { isIdentityAdjustments } from '@/imaging/adjust';
import { cropPixels, getAdjusted } from './adjusted';
import { clampRadius, roundedRectPath } from './geometry';
import { drawShadowOnly } from './paint';
import { sourceBitmap } from './source';
import type { Ctx2D, RenderContext } from './types';

interface DrawSource {
  image: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

function resolveSource(l: ImageLayer, rc: RenderContext): DrawSource | null {
  const src = sourceBitmap(l.assetId, rc.opts.quality);
  if (!src) return null;
  if (!isIdentityAdjustments(l.adjustments)) {
    // Editor: stale results are fine while a newer one is computed. Export: exact only.
    const adj = getAdjusted(l, src, rc.opts.onAsyncReady, rc.opts.quality === 'proxy');
    if (adj) return { image: adj.image, sx: 0, sy: 0, sw: adj.width, sh: adj.height };
  }
  const bmp = src.bitmap;
  const r = cropPixels(l.crop, bmp.width, bmp.height);
  return { image: bmp, sx: r.x, sy: r.y, sw: r.width, sh: r.height };
}

/** Draw an image layer in its local box (transform already applied). */
export function drawImageLayer(ctx: Ctx2D, l: ImageLayer, rc: RenderContext): void {
  const { width: w, height: h } = l.transform;
  if (w === 0 || h === 0) return;
  const radius = clampRadius(l.cornerRadius, w, h);
  const trace = () => roundedRectPath(ctx, 0, 0, w, h, radius);

  if (l.shadow.enabled) drawShadowOnly(ctx, l.shadow, rc.ds, w, h, trace);

  const src = resolveSource(l, rc);
  const clip = radius > 0;
  if (clip) {
    ctx.save();
    ctx.beginPath();
    trace();
    ctx.clip();
  }
  if (src) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = rc.opts.quality === 'full' ? 'high' : 'medium';
    ctx.drawImage(src.image, src.sx, src.sy, src.sw, src.sh, 0, 0, w, h);
  } else if (rc.opts.quality === 'proxy') {
    // Still decoding: neutral placeholder so the layer is visible and selectable.
    ctx.fillStyle = 'rgba(128,128,128,0.18)';
    ctx.fillRect(0, 0, w, h);
  }
  if (l.stroke.enabled && l.stroke.width > 0) {
    // Inner stroke: clip to the shape and stroke at double width, so the image box does not grow.
    if (!clip) {
      ctx.save();
      ctx.beginPath();
      trace();
      ctx.clip();
    }
    ctx.strokeStyle = l.stroke.color;
    ctx.lineWidth = l.stroke.width * 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    trace();
    ctx.stroke();
    if (!clip) ctx.restore();
  }
  if (clip) ctx.restore();
}
