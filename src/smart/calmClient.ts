/** Calm-region search in a worker (falls back to the main thread when workers are unavailable). */
import type { Pixels } from './analyze';
import type { CalmOptions, CalmResult } from './calm';
import type { CalmRequest, CalmResponse } from './calm.worker';

let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
const pending = new Map<number, { resolve(r: CalmResult | null): void; reject(e: Error): void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./calm.worker.ts', import.meta.url), { type: 'module', name: 'calm' });
    worker.onmessage = (e: MessageEvent<CalmResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data.result ?? null);
    };
  }
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => {
    if (pending.size) return;
    worker?.terminate();
    worker = null;
  }, 30_000);
  return worker;
}

/** Find the calmest box. The pixel data is copied, the caller keeps its buffer. */
export async function findCalmRegionAsync(px: Pixels, options: CalmOptions = {}): Promise<CalmResult | null> {
  if (typeof Worker === 'undefined') {
    const { findCalmRegionInPixels } = await import('./calm');
    return findCalmRegionInPixels(px, options);
  }
  const data = px.data.slice();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const req: CalmRequest = { id, data, width: px.width, height: px.height, options };
    getWorker().postMessage(req, [data.buffer]);
  });
}
