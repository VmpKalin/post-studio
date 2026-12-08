/**
 * Photo analysis client: runs src/smart/analyze.worker.ts and caches results per asset.
 */
import { ensureProxy } from '@/core/assets';
import type { Id, Rect } from '@/core/types';
import type { PhotoAnalysis } from './analyze';
import type { AnalyzeRequest, AnalyzeResponse } from './analyze.worker';

export type AnalysisResult = PhotoAnalysis & { calm?: Rect };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (r: AnalysisResult) => void; reject: (e: Error) => void }>();
const cache = new Map<Id, Promise<AnalysisResult>>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<AnalyzeResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.result) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error ?? 'analysis failed'));
    };
  }
  return worker;
}

async function run(bitmap: ImageBitmap, calm: boolean): Promise<AnalysisResult> {
  const copy = await createImageBitmap(bitmap, {
    resizeWidth: Math.min(256, bitmap.width),
    resizeHeight: Math.max(1, Math.round((Math.min(256, bitmap.width) / bitmap.width) * bitmap.height)),
  });
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, bitmap: copy, calm } satisfies AnalyzeRequest, [copy]);
  });
}

/** Analyze an asset (cached). */
export function analyzeAsset(assetId: Id): Promise<AnalysisResult> {
  let p = cache.get(assetId);
  if (!p) {
    p = ensureProxy(assetId).then((bmp) => run(bmp, true));
    p.catch(() => cache.delete(assetId));
    cache.set(assetId, p);
  }
  return p;
}

export function clearAnalysisCache(): void {
  cache.clear();
}
