/** Gather the images a vision request will send: selected photos (their visible crop) or rendered artboards. */
import { encodeForSend, MAX_SEND_IMAGES, renderScaleFor } from '@/ai/image';
import type { AiImage } from '@/ai/types';
import { ensureProxy } from '@/core/assets';
import { getArtboard } from '@/core/doc';
import type { Id, ImageLayer, PostDocument } from '@/core/types';
import { renderToCanvas } from '@/render';
import { t } from '@/i18n';

/** Image layers in the selection (top-level only; groups are not expanded). */
export function selectedImageLayers(doc: PostDocument, selection: Id[]): ImageLayer[] {
  return selection
    .map((id) => doc.layers[id])
    .filter((l): l is ImageLayer => !!l && l.type === 'image' && !!doc.assets[l.assetId]);
}

/** Encode the visible part (crop) of each photo, downscaled. */
export async function photoImages(layers: ImageLayer[]): Promise<AiImage[]> {
  const out: AiImage[] = [];
  for (const [i, l] of layers.slice(0, MAX_SEND_IMAGES).entries()) {
    const bmp = await ensureProxy(l.assetId);
    const c = l.crop;
    const sx = Math.max(0, Math.round(c.x * bmp.width));
    const sy = Math.max(0, Math.round(c.y * bmp.height));
    const sw = Math.max(1, Math.min(bmp.width - sx, Math.round(c.width * bmp.width)));
    const sh = Math.max(1, Math.min(bmp.height - sy, Math.round(c.height * bmp.height)));
    const full = sx === 0 && sy === 0 && sw === bmp.width && sh === bmp.height;
    const src = full ? bmp : await createImageBitmap(bmp, sx, sy, sw, sh);
    try {
      out.push(await encodeForSend(src, t('ai.images.photo', { n: i + 1 })));
    } finally {
      if (src !== bmp) src.close();
    }
  }
  return out;
}

/** Render artboards (as exported, proxy quality) and encode them, downscaled. */
export async function artboardImages(doc: PostDocument, ids: Id[]): Promise<AiImage[]> {
  const out: AiImage[] = [];
  for (const id of ids.slice(0, MAX_SEND_IMAGES)) {
    const ab = getArtboard(doc, id);
    if (!ab) continue;
    const canvas = await renderToCanvas(doc, id, {
      scale: renderScaleFor(ab.width, ab.height),
      quality: 'proxy',
    });
    out.push(await encodeForSend(canvas, ab.name));
  }
  return out;
}

/** Encode whole assets (make a post: all photos). */
export async function assetImages(assetIds: Id[]): Promise<AiImage[]> {
  const out: AiImage[] = [];
  for (const [i, id] of assetIds.slice(0, MAX_SEND_IMAGES).entries()) {
    const bmp = await ensureProxy(id);
    out.push(await encodeForSend(bmp, t('ai.images.photo', { n: i + 1 })));
  }
  return out;
}
