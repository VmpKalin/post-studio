/**
 * Images for vision requests: downscale to a sensible long edge and encode as JPEG. The preview shows these
 * exact images, at the size that is sent.
 */
import type { AiImage } from './types';

/** Long edge limit. Larger images are resized by the provider anyway, so sending more only costs time. */
export const MAX_SEND_EDGE = 1568;
export const SEND_JPEG_QUALITY = 0.85;
/** Upper bound on images per request (Claude accepts more, but captions rarely need them). */
export const MAX_SEND_IMAGES = 10;

/** Target size that keeps the aspect ratio and fits maxEdge on the long side. Never upscales. */
export function downscaleSize(
  width: number,
  height: number,
  maxEdge = MAX_SEND_EDGE,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const long = Math.max(w, h);
  if (long <= maxEdge) return { width: w, height: h };
  const s = maxEdge / long;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

/** Scale factor to render an artboard of this size so its long edge is at most maxEdge. */
export function renderScaleFor(width: number, height: number, maxEdge = MAX_SEND_EDGE): number {
  const long = Math.max(1, width, height);
  return Math.min(1, maxEdge / long);
}

/** Approximate decoded size of a base64 string in bytes. */
export function base64Bytes(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

type Drawable = ImageBitmap | HTMLCanvasElement | OffscreenCanvas;

/** Draw a source onto a white JPEG of the downscaled size and return it as an AiImage. */
export async function encodeForSend(src: Drawable, label: string, maxEdge = MAX_SEND_EDGE): Promise<AiImage> {
  const { width, height } = downscaleSize(src.width, src.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src as CanvasImageSource, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('encode failed'))),
      'image/jpeg',
      SEND_JPEG_QUALITY,
    ),
  );
  const base64 = await blobToBase64(blob);
  return { label, mediaType: 'image/jpeg', base64, width, height, bytes: blob.size };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  return btoa(bin);
}

/** data: URL for previews and OpenAI-compatible requests. */
export function dataUrl(img: AiImage): string {
  return `data:${img.mediaType};base64,${img.base64}`;
}
