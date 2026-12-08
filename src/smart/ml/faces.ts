/**
 * Face detection API (MediaPipe Tasks, BlazeFace short range) running in a module worker.
 *
 *   await ensureModelConsent(FACE_MODEL)   // once, shows the download size
 *   const faces = await detectFaces(assetId)   // normalized rects, cached per asset
 *
 * Files come from official CDNs only (runtime: jsDelivr mirror of the npm package, model: Google's
 * mediapipe-models bucket) and are kept in the Cache API. Images never leave the device: detection
 * runs on the proxy bitmap (long side up to 2048 px) inside the worker.
 */
import { ensureProxy } from '@/core/assets';
import type { Id } from '@/core/types';
import { fetchModelFile, hasModelConsent, MEDIAPIPE_WASM_BASE, type ModelSpec } from './models';
import { ModelConsentError, type FaceBox } from './vision';
import type { FacesRequest, FacesResponse } from './faces.worker';

export type { FaceBox } from './vision';

const LOADER_URL = `${MEDIAPIPE_WASM_BASE}/vision_wasm_module_internal.js`;
const WASM_URL = `${MEDIAPIPE_WASM_BASE}/vision_wasm_module_internal.wasm`;
export const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

/** Transfer sizes (compressed where the CDN compresses): wasm ~3.4 MB, loader ~0.1 MB, model ~0.23 MB. */
const FILES: { url: string; bytes: number }[] = [
  { url: WASM_URL, bytes: 3_403_000 },
  { url: LOADER_URL, bytes: 82_000 },
  { url: FACE_MODEL_URL, bytes: 230_000 },
];

export const FACE_MODEL: ModelSpec = {
  id: 'faces.blazeface-short.v1',
  labelKey: 'autoredact.models.faces',
  bytes: FILES.reduce((s, f) => s + f.bytes, 0),
  purposeKey: 'autoredact.models.facesPurpose',
};

export function hasFaceConsent(): boolean {
  return hasModelConsent(FACE_MODEL.id);
}

/** 0..1 while the runtime and model download (first use only). */
export type FacesProgress = (loaded: number) => void;

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let seq = 0;
const pending = new Map<number, { resolve(r: FacesResponse): void; reject(e: Error): void }>();
const cache = new Map<Id, Promise<FaceBox[]>>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const IDLE_MS = 120_000;

function call(req: FacesRequest, transfer: Transferable[]): Promise<FacesResponse> {
  const w = worker;
  if (!w) return Promise.reject(new Error('face worker is not running'));
  return new Promise((resolve, reject) => {
    pending.set(req.id, { resolve, reject });
    w.postMessage(req, transfer);
  });
}

function failAll(err: Error) {
  for (const p of pending.values()) p.reject(err);
  pending.clear();
}

function startWorker(onProgress?: FacesProgress): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    const loaded = FILES.map(() => 0);
    const total = FILES.reduce((s, f) => s + f.bytes, 0);
    const report = () => onProgress?.(Math.min(0.99, loaded.reduce((a, b) => a + b, 0) / total));
    const buffers = await Promise.all(
      FILES.map((f, i) =>
        fetchModelFile(f.url, (got, all) => {
          // `got` counts decoded bytes, `all` may be the compressed size: cap each file at its share.
          loaded[i] = f.bytes * Math.min(1, got / (all || f.bytes));
          report();
        }).then((buf) => {
          loaded[i] = f.bytes;
          report();
          return buf;
        }),
      ),
    );
    const [wasm, loader, model] = buffers as [ArrayBuffer, ArrayBuffer, ArrayBuffer];
    worker = new Worker(new URL('./faces.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FacesResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error) p.reject(new Error(e.data.error));
      else p.resolve(e.data);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      failAll(new Error(e.message || 'face worker failed'));
      stopFaceWorker();
    };
    await call({ id: ++seq, type: 'init', loader, wasm, model }, [loader, wasm, model]);
    onProgress?.(1);
  })();
  ready.catch(() => stopFaceWorker());
  return ready;
}

function touchIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(stopFaceWorker, IDLE_MS);
}

/** Terminate the worker (it restarts on the next call; files are cached). */
export function stopFaceWorker(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  worker?.terminate();
  worker = null;
  ready = null;
  failAll(new Error('face worker stopped'));
}

/** Download (first time) and start the detector. Requires consent. */
export async function prepareFaceDetector(onProgress?: FacesProgress): Promise<void> {
  if (!hasFaceConsent()) throw new ModelConsentError(FACE_MODEL.id);
  await startWorker(onProgress);
}

/**
 * Faces in an asset, normalized 0..1 to the full source image (any crop is the caller's business).
 * Cached per asset. Throws ModelConsentError when the user has not agreed to the download.
 */
export function detectFaces(assetId: Id, opts: { onProgress?: FacesProgress } = {}): Promise<FaceBox[]> {
  if (!hasFaceConsent()) return Promise.reject(new ModelConsentError(FACE_MODEL.id));
  let p = cache.get(assetId);
  if (!p) {
    p = (async () => {
      await startWorker(opts.onProgress);
      const proxy = await ensureProxy(assetId);
      // Copy: the proxy belongs to the asset registry; the copy is transferred and closed in the worker.
      const bitmap = await createImageBitmap(proxy);
      touchIdle();
      const res = await call({ id: ++seq, type: 'detect', bitmap }, [bitmap]);
      touchIdle();
      return res.faces ?? [];
    })();
    p.catch(() => cache.delete(assetId));
    cache.set(assetId, p);
  }
  return p;
}

export function clearFaceCache(): void {
  cache.clear();
}
