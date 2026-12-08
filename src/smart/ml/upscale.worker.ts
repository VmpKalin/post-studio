/// <reference lib="webworker" />
/** Upscale worker: decode-free (receives an ImageBitmap), Lanczos-3 + anti-ringing + unsharp, encodes the result. */
import { upscaleImage, upscaleSize } from './upscale';

export interface UpscaleRequest {
  id: number;
  bitmap: ImageBitmap;
  factor: number;
  maxPixels: number;
  type: 'image/png' | 'image/jpeg';
}

export type UpscaleResponse =
  | { id: number; kind: 'progress'; progress: number }
  | { id: number; kind: 'done'; blob: Blob; width: number; height: number }
  | { id: number; kind: 'error'; error: string };

const post = (m: UpscaleResponse) => (self as unknown as Worker).postMessage(m);

async function run(req: UpscaleRequest): Promise<void> {
  const { bitmap, id } = req;
  try {
    const w = bitmap.width;
    const h = bitmap.height;
    const src = new OffscreenCanvas(w, h);
    const sctx = src.getContext('2d', { willReadFrequently: true })!;
    sctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const px = sctx.getImageData(0, 0, w, h);
    src.width = 0;
    src.height = 0;
    const size = upscaleSize(w, h, req.factor, req.maxPixels);
    const out = upscaleImage(px, size.width, size.height, (p) =>
      post({ id, kind: 'progress', progress: p * 0.85 }),
    );
    const dst = new OffscreenCanvas(out.width, out.height);
    const dctx = dst.getContext('2d')!;
    dctx.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
    post({ id, kind: 'progress', progress: 0.9 });
    const blob = await dst.convertToBlob({ type: req.type, quality: 0.95 });
    dst.width = 0;
    dst.height = 0;
    post({ id, kind: 'done', blob, width: out.width, height: out.height });
  } finally {
    bitmap.close();
  }
}

self.onmessage = (e: MessageEvent<UpscaleRequest>) => {
  run(e.data).catch((err: unknown) => post({ id: e.data.id, kind: 'error', error: String(err) }));
};
