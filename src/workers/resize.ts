/** Bitmap decode / downscale helpers shared by the decode worker and the main-thread fallback. */

/** Decode a Blob honoring EXIF orientation; retries without options where the option is rejected. */
export async function decodeBlob(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch (err) {
    if (err instanceof TypeError) return createImageBitmap(blob);
    throw err;
  }
}

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

/**
 * Resize a bitmap to exactly w x h. Prefers createImageBitmap resize options (off-thread, high quality),
 * falls back to a canvas draw when the browser ignores them. Does not close the source.
 */
export async function resizeBitmap(src: ImageBitmap, w: number, h: number): Promise<ImageBitmap> {
  try {
    const out = await createImageBitmap(src, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    if (out.width === w && out.height === h) return out;
    out.close();
  } catch {
    /* fall through to canvas */
  }
  const canvas = makeCanvas(w, h);
  if (!canvas) throw new Error('No canvas available to resize');
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('No 2d context');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const out = await createImageBitmap(canvas);
  // Free canvas backing store early.
  canvas.width = 1;
  canvas.height = 1;
  return out;
}
