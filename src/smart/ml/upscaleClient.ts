/** Upscale client: one short-lived worker per job (no warm state worth keeping). */
import type { UpscaleRequest, UpscaleResponse } from './upscale.worker';

/** Output limit (memory: float buffers of the intermediate pass live in the worker). */
export const UPSCALE_MAX_PIXELS = 24_000_000;

let seq = 0;

/** Upscale a bitmap (consumed: transferred to the worker). */
export function upscaleBitmap(
  bitmap: ImageBitmap,
  opts: { factor: number; type: 'image/png' | 'image/jpeg'; onProgress?: (p: number) => void },
): Promise<{ blob: Blob; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./upscale.worker.ts', import.meta.url), {
      type: 'module',
      name: 'upscale',
    });
    const id = ++seq;
    const done = () => worker.terminate();
    worker.onmessage = (e: MessageEvent<UpscaleResponse>) => {
      const m = e.data;
      if (m.kind === 'progress') opts.onProgress?.(m.progress);
      else if (m.kind === 'done') {
        done();
        resolve({ blob: m.blob, width: m.width, height: m.height });
      } else {
        done();
        reject(new Error(m.error));
      }
    };
    worker.onerror = (e) => {
      done();
      reject(new Error(e.message || 'upscale worker failed'));
    };
    const req: UpscaleRequest = {
      id,
      bitmap,
      factor: opts.factor,
      maxPixels: UPSCALE_MAX_PIXELS,
      type: opts.type,
    };
    worker.postMessage(req, [bitmap]);
  });
}
