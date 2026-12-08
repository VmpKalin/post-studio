/**
 * Renderer contract. `renderArtboard` is a pure, synchronous function over the scene graph.
 * `prepareArtboard` does the async work (decode, fonts, worker filters) before a final export render.
 *
 * Phase 0 stub: solid backgrounds, images (crop), rects/ellipses, plain text. The render module replaces it.
 */
import { getArtboard } from '@/core/doc';
import { canvasFont } from '@/core/fonts';
import { ensureProxy, getFull, getProxy, loadFull } from '@/core/assets';
import type { Fill, Id, Layer, PostDocument } from '@/core/types';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface RenderOptions {
  /** Output px per artboard px. */
  scale: number;
  quality: 'proxy' | 'full';
  /** Skip these layers (e.g. text being edited in a DOM overlay). */
  hidden?: Set<Id>;
  /** Draw the artboard background. Default true. */
  background?: boolean;
  /** Called when some async cache (adjusted image, font) became ready and a re-render would change pixels. */
  onAsyncReady?: () => void;
}

export function getBitmap(assetId: Id, quality: RenderOptions['quality']): CanvasImageSource | null {
  if (quality === 'full') return getFull(assetId) ?? getProxy(assetId);
  return getProxy(assetId);
}

export async function prepareArtboard(
  doc: PostDocument,
  artboardId: Id,
  quality: RenderOptions['quality'],
): Promise<() => void> {
  const ids = new Set<Id>();
  for (const l of Object.values(doc.layers))
    if (l.artboardId === artboardId && l.type === 'image') ids.add(l.assetId);
  const ab = getArtboard(doc, artboardId);
  if (ab?.background.type === 'image-blur') ids.add(ab.background.assetId);
  if (quality === 'full') {
    await Promise.all([...ids].map((id) => loadFull(id)));
  } else {
    await Promise.all([...ids].map((id) => ensureProxy(id)));
  }
  await document.fonts?.ready;
  return () => {
    /* release handled by the render module */
  };
}

function fillStyle(ctx: Ctx2D, fill: Fill, w: number, h: number): string | CanvasGradient | null {
  if (fill.type === 'solid') return fill.color;
  if (fill.type === 'linear') {
    const g = ctx.createLinearGradient(0, 0, w, h);
    fill.stops.forEach((s) => g.addColorStop(s.offset, s.color));
    return g;
  }
  return null;
}

function drawLayer(ctx: Ctx2D, doc: PostDocument, l: Layer, opts: RenderOptions): void {
  if (!l.visible || opts.hidden?.has(l.id)) return;
  const t = l.transform;
  ctx.save();
  ctx.globalAlpha *= l.opacity;
  ctx.translate(t.x + t.width / 2, t.y + t.height / 2);
  ctx.rotate((t.rotation * Math.PI) / 180);
  ctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);
  ctx.translate(-t.width / 2, -t.height / 2);
  switch (l.type) {
    case 'image': {
      const bmp = getBitmap(l.assetId, opts.quality) as ImageBitmap | null;
      if (bmp) {
        const c = l.crop;
        ctx.drawImage(
          bmp,
          c.x * bmp.width,
          c.y * bmp.height,
          c.width * bmp.width,
          c.height * bmp.height,
          0,
          0,
          t.width,
          t.height,
        );
      }
      break;
    }
    case 'shape': {
      const fs = fillStyle(ctx, l.fill, t.width, t.height);
      ctx.beginPath();
      if (l.kind === 'ellipse')
        ctx.ellipse(t.width / 2, t.height / 2, t.width / 2, t.height / 2, 0, 0, Math.PI * 2);
      else ctx.rect(0, 0, t.width, t.height);
      if (fs) {
        ctx.fillStyle = fs;
        ctx.fill();
      }
      if (l.stroke.enabled) {
        ctx.strokeStyle = l.stroke.color;
        ctx.lineWidth = l.stroke.width;
        ctx.stroke();
      }
      break;
    }
    case 'text': {
      ctx.font = canvasFont(l.fontFamily, l.fontSize, l.fontWeight, l.italic);
      ctx.fillStyle = l.color;
      ctx.textBaseline = 'top';
      l.text.split('\n').forEach((line, i) => ctx.fillText(line, 0, i * l.fontSize * l.lineHeight));
      break;
    }
    case 'effect': {
      if (l.kind === 'redact') {
        ctx.fillStyle = l.color;
        ctx.fillRect(0, 0, t.width, t.height);
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
  if (l.type === 'group') for (const c of l.children) drawLayer(ctx, doc, doc.layers[c]!, opts);
}

export function renderArtboard(ctx: Ctx2D, doc: PostDocument, artboardId: Id, opts: RenderOptions): void {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return;
  ctx.save();
  ctx.scale(opts.scale, opts.scale);
  if (opts.background !== false) {
    const fs = fillStyle(ctx, ab.background, ab.width, ab.height);
    if (fs) {
      ctx.fillStyle = fs;
      ctx.fillRect(0, 0, ab.width, ab.height);
    }
  }
  for (const id of ab.children) {
    const l = doc.layers[id];
    if (l) drawLayer(ctx, doc, l, opts);
  }
  ctx.restore();
}
