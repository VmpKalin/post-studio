/** Project thumbnails: small JPEG of the first artboard, rendered from proxies. */
import type { PostDocument } from '@/core/types';
import { canvasToBlob, context2d, disposeCanvas, makeCanvas, renderArtboardCanvas } from '@/export/render';

export const THUMB_MAX_SIDE = 320;

export async function renderThumbnail(doc: PostDocument): Promise<Blob | null> {
  const ab = doc.artboards[0];
  if (!ab) return null;
  const scale = THUMB_MAX_SIDE / Math.max(ab.width, ab.height);
  const src = await renderArtboardCanvas(doc, ab.id, { scale, quality: 'proxy' });
  // JPEG has no alpha: flatten onto white.
  const out = makeCanvas(src.width, src.height);
  try {
    const ctx = context2d(out);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    return await canvasToBlob(out, 'image/jpeg', 0.8);
  } finally {
    disposeCanvas(src);
    disposeCanvas(out);
  }
}
