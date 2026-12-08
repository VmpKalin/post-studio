/**
 * Background removal client (main thread): model consent, cached downloads, worker lifecycle.
 *
 * Model: MediaPipe "selfie multiclass 256x256" (float32, 16.4 MB) from the official
 * storage.googleapis.com/mediapipe-models bucket. It separates background, hair, body skin, face skin,
 * clothes and accessories, which gives clearly better person cut-outs (hair, shoulders, full body) than
 * the 250 KB selfie segmenter built for video calls. Runtime: MediaPipe tasks-vision wasm (module
 * build, ~3.4 MB compressed) from jsDelivr, same version as the npm package.
 */
import { ensureModelConsent, fetchModelFile, MEDIAPIPE_WASM_BASE, type ModelSpec } from './models';
import type { SegmentRequest, SegmentResponse } from './segment.worker';

export const SEGMENT_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
const WASM_LOADER_URL = `${MEDIAPIPE_WASM_BASE}/vision_wasm_module_internal.js`;
const WASM_BINARY_URL = `${MEDIAPIPE_WASM_BASE}/vision_wasm_module_internal.wasm`;

const MODEL_BYTES = 16_371_837;
const WASM_BYTES = 3_403_331;
const LOADER_BYTES = 81_890;

export const SEGMENT_MODEL: ModelSpec = {
  id: 'mediapipe-selfie-multiclass-256',
  labelKey: 'imagetools.models.segment',
  purposeKey: 'imagetools.models.segmentPurpose',
  bytes: MODEL_BYTES + WASM_BYTES + LOADER_BYTES,
};

/** Output limit for cut-outs (memory: RGBA buffers of this size live in the worker). */
export const CUTOUT_MAX_PIXELS = 36_000_000;
/** Long side of the copy the model and mask refinement run on. */
const WORK_SIDE = 768;
/** Free the worker (and the ~60 MB wasm heap) after this idle time. */
const IDLE_MS = 90_000;

export type SegmentErrorCode = 'declined' | 'download' | 'init' | 'no-subject' | 'failed';

export class SegmentError extends Error {
  readonly code: SegmentErrorCode;
  constructor(code: SegmentErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'SegmentError';
    this.code = code;
  }
}

export interface SegmentProgress {
  phase: 'download' | 'init' | 'process';
  /** 0..1, or null when unknown. */
  progress: number | null;
}

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
const listeners = new Map<number, (m: SegmentResponse) => void>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./segment.worker.ts', import.meta.url), { type: 'module', name: 'segment' });
    worker.onmessage = (e: MessageEvent<SegmentResponse>) => listeners.get(e.data.id)?.(e.data);
    worker.onerror = (e) => {
      console.warn('[segment] worker error', e.message);
      const err: SegmentResponse = { id: 0, kind: 'error', code: 'failed', error: e.message };
      for (const [id, l] of listeners) l({ ...err, id });
      dispose();
    };
  }
  return worker;
}

function dispose(): void {
  worker?.terminate();
  worker = null;
  ready = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

function touch(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!listeners.size) dispose();
  }, IDLE_MS);
}

function request(
  msg: SegmentRequest,
  transfer: Transferable[],
  onProgress?: (p: number) => void,
): Promise<SegmentResponse> {
  return new Promise((resolve) => {
    listeners.set(msg.id, (m) => {
      if (m.kind === 'progress') {
        onProgress?.(m.progress);
        return;
      }
      listeners.delete(msg.id);
      resolve(m);
    });
    getWorker().postMessage(msg, transfer);
  });
}

async function download(
  onProgress: (p: SegmentProgress) => void,
): Promise<[ArrayBuffer, ArrayBuffer, ArrayBuffer]> {
  const sizes = [LOADER_BYTES, WASM_BYTES, MODEL_BYTES];
  const loaded = [0, 0, 0];
  const total = sizes.reduce((a, b) => a + b, 0);
  const track = (i: number) => (l: number, t: number) => {
    loaded[i] = t > 0 ? (l / t) * sizes[i]! : Math.min(l, sizes[i]!);
    onProgress({ phase: 'download', progress: Math.min(1, loaded.reduce((a, b) => a + b, 0) / total) });
  };
  try {
    return await Promise.all([
      fetchModelFile(WASM_LOADER_URL, track(0)),
      fetchModelFile(WASM_BINARY_URL, track(1)),
      fetchModelFile(SEGMENT_MODEL_URL, track(2)),
    ]);
  } catch (err) {
    throw new SegmentError('download', String(err));
  }
}

function ensureReady(onProgress: (p: SegmentProgress) => void): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const [loader, wasm, model] = await download(onProgress);
      onProgress({ phase: 'init', progress: null });
      const res = await request(
        {
          id: ++seq,
          kind: 'init',
          loader,
          wasm,
          model,
          loaderUrl: WASM_LOADER_URL,
          wasmUrl: WASM_BINARY_URL,
        },
        [loader, wasm, model],
      );
      if (res.kind !== 'ready') throw new SegmentError('init', res.kind === 'error' ? res.error : undefined);
    })();
    ready.catch(() => dispose());
  }
  return ready;
}

/**
 * Cut the person out of a bitmap (consumed: transferred to the worker). Asks for model consent on first
 * use. Resolves with a PNG with alpha at full resolution (limited to CUTOUT_MAX_PIXELS).
 */
export async function cutoutBitmap(
  bitmap: ImageBitmap,
  onProgress: (p: SegmentProgress) => void = () => {},
): Promise<{ blob: Blob; width: number; height: number }> {
  let sent = false;
  try {
    if (!(await ensureModelConsent(SEGMENT_MODEL))) throw new SegmentError('declined');
    await ensureReady(onProgress);
    onProgress({ phase: 'process', progress: 0 });
    sent = true;
    const res = await request(
      { id: ++seq, kind: 'cutout', bitmap, maxPixels: CUTOUT_MAX_PIXELS, workSide: WORK_SIDE },
      [bitmap],
      (p) => onProgress({ phase: 'process', progress: p }),
    );
    if (res.kind === 'done') return { blob: res.blob, width: res.width, height: res.height };
    if (res.kind === 'error')
      throw new SegmentError(res.code === 'no-subject' ? 'no-subject' : 'failed', res.error);
    throw new SegmentError('failed');
  } finally {
    if (!sent) bitmap.close();
    touch();
  }
}
