/** Small pixel helpers on the main thread: proxy pixels of an asset, a small render of an artboard. */
import { ensureProxy } from '@/core/assets';
import { getArtboard } from '@/core/doc';
import type { Id, PostDocument, Rect } from '@/core/types';
import { context2d, createCanvas, prepareArtboard, renderArtboard } from '@/render';

const FULL: Rect = { x: 0, y: 0, width: 1, height: 1 };

/** RGBA of an asset's visible crop, long side at most `maxSide` (from the editing proxy). */
export async function assetPixels(assetId: Id, crop: Rect = FULL, maxSide = 160): Promise<ImageData> {
  const bmp = await ensureProxy(assetId);
  const sx = crop.x * bmp.width;
  const sy = crop.y * bmp.height;
  const sw = Math.max(1, crop.width * bmp.width);
  const sh = Math.max(1, crop.height * bmp.height);
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * s));
  const h = Math.max(1, Math.round(sh * s));
  const canvas = createCanvas(w, h);
  const ctx = context2d(canvas);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

export interface ArtboardPixels {
  image: ImageData;
  /** Pixels per artboard px. */
  scale: number;
}

/** Render an artboard (editing proxies) at a small size, skipping `hidden` layers. */
export async function renderArtboardPixels(
  doc: PostDocument,
  artboardId: Id,
  maxSide: number,
  hidden: Set<Id> = new Set(),
): Promise<ArtboardPixels> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
  const scale = Math.min(1, maxSide / Math.max(ab.width, ab.height));
  const w = Math.max(1, Math.round(ab.width * scale));
  const h = Math.max(1, Math.round(ab.height * scale));
  const canvas = createCanvas(w, h);
  const ctx = context2d(canvas);
  const release = await prepareArtboard(doc, artboardId, 'proxy', { scale });
  try {
    renderArtboard(ctx, doc, artboardId, { scale, quality: 'proxy', hidden });
  } finally {
    release();
  }
  return { image: ctx.getImageData(0, 0, w, h), scale };
}

/** Copy the pixels of an artboard-space rect out of a render. Null when the rect is outside. */
export function pixelsIn(art: ArtboardPixels, r: Rect): Uint8ClampedArray | null {
  const { image, scale } = art;
  const x0 = Math.max(0, Math.floor(r.x * scale));
  const y0 = Math.max(0, Math.floor(r.y * scale));
  const x1 = Math.min(image.width, Math.ceil((r.x + r.width) * scale));
  const y1 = Math.min(image.height, Math.ceil((r.y + r.height) * scale));
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0;
  const out = new Uint8ClampedArray(w * (y1 - y0) * 4);
  for (let y = y0; y < y1; y++) {
    const from = (y * image.width + x0) * 4;
    out.set(image.data.subarray(from, from + w * 4), (y - y0) * w * 4);
  }
  return out;
}

/** PNG object URL of an ImageData (for small previews). Revoke it when done. */
export async function imageDataUrl(img: ImageData): Promise<string> {
  const canvas = createCanvas(img.width, img.height);
  context2d(canvas).putImageData(img, 0, 0);
  const blob =
    typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas
      ? await canvas.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((res, rej) =>
          (canvas as HTMLCanvasElement).toBlob(
            (b) => (b ? res(b) : rej(new Error('toBlob failed'))),
            'image/png',
          ),
        );
  return URL.createObjectURL(blob);
}
