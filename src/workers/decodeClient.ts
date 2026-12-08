/**
 * Decode pool: a few module workers decode images off the main thread, with a concurrency limit so
 * 20 large photos do not decode at once. Falls back to the main thread when workers (or
 * createImageBitmap inside workers) are unavailable, and for formats only the main thread can decode
 * (e.g. HEIC through an <img> in Safari).
 */
import { proxySize, type DecodeMode, type DecodeRequest, type DecodeResponse } from './decode.protocol';
import { decodeBlob, resizeBitmap } from './resize';

export interface DecodedImage {
  bitmap: ImageBitmap;
  /** Original pixel size (after EXIF orientation). */
  width: number;
  height: number;
}

export class DecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecodeError';
  }
}

const CONCURRENCY = Math.max(
  1,
  Math.min(3, Math.floor(((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) / 2)),
);

interface Task {
  blob: Blob;
  mode: DecodeMode;
  maxSide: number;
  resolve(v: DecodedImage): void;
  reject(e: unknown): void;
}

interface Slot {
  worker: Worker | null;
  busy: boolean;
}

const queue: Task[] = [];
const slots: Slot[] = [];
let workersBroken = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined';
let seq = 0;

function createWorker(): Worker | null {
  if (workersBroken) return null;
  try {
    return new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module', name: 'decode' });
  } catch {
    workersBroken = true;
    return null;
  }
}

function runInWorker(worker: Worker, task: Task): Promise<DecodeResponse> {
  return new Promise((resolve) => {
    const id = ++seq;
    const onMessage = (e: MessageEvent<DecodeResponse>) => {
      if (e.data.id !== id) return;
      cleanup();
      resolve(e.data);
    };
    const onError = (e: Event) => {
      cleanup();
      resolve({ id, ok: false, code: 'unsupported-env', message: String((e as ErrorEvent).message ?? e) });
    };
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    const req: DecodeRequest = { id, blob: task.blob, mode: task.mode, maxSide: task.maxSide };
    worker.postMessage(req);
  });
}

/** Load an <img> from a Blob (main thread only). Used for formats createImageBitmap rejects. */
async function decodeViaImageElement(blob: Blob): Promise<ImageBitmap> {
  if (typeof Image === 'undefined') throw new DecodeError('No image element');
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new DecodeError('Empty image');
    return await createImageBitmap(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function decodeOnMainThread(
  blob: Blob,
  mode: DecodeMode,
  maxSide: number,
): Promise<DecodedImage> {
  if (typeof createImageBitmap !== 'function') throw new DecodeError('createImageBitmap is not supported');
  let full: ImageBitmap;
  try {
    full = await decodeBlob(blob);
  } catch {
    try {
      full = await decodeViaImageElement(blob);
    } catch (err) {
      throw new DecodeError(String(err));
    }
  }
  const { width, height } = full;
  if (mode === 'full') return { bitmap: full, width, height };
  const size = proxySize(width, height, maxSide);
  if (size.width === width && size.height === height) return { bitmap: full, width, height };
  try {
    return { bitmap: await resizeBitmap(full, size.width, size.height), width, height };
  } finally {
    full.close();
  }
}

async function execute(slot: Slot, task: Task): Promise<DecodedImage> {
  if (!slot.worker && !workersBroken) slot.worker = createWorker();
  if (slot.worker) {
    const res = await runInWorker(slot.worker, task);
    if (res.ok) return { bitmap: res.bitmap, width: res.width, height: res.height };
    if (res.code === 'unsupported-env') {
      // The worker cannot decode at all here: use the main thread from now on.
      workersBroken = true;
      slot.worker.terminate();
      slot.worker = null;
    }
    // 'decode-failed': the main thread may still decode it (e.g. HEIC via <img> on Safari).
  }
  return decodeOnMainThread(task.blob, task.mode, task.maxSide);
}

function pump(): void {
  while (queue.length) {
    let slot = slots.find((s) => !s.busy);
    if (!slot && slots.length < CONCURRENCY) {
      slot = { worker: null, busy: false };
      slots.push(slot);
    }
    if (!slot) return;
    const task = queue.shift()!;
    const s = slot;
    s.busy = true;
    execute(s, task)
      .then(task.resolve, task.reject)
      .finally(() => {
        s.busy = false;
        pump();
      });
  }
}

/**
 * Decode an image Blob. `proxy` returns a bitmap with the long side at most `maxSide`,
 * `full` returns the full-resolution bitmap. The caller owns the bitmap and must close() it.
 * Full decodes jump the queue (export is waiting for them).
 */
export function decodeImage(blob: Blob, mode: DecodeMode, maxSide = 2048): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const task: Task = { blob, mode, maxSide, resolve, reject };
    if (mode === 'full') queue.unshift(task);
    else queue.push(task);
    pump();
  });
}

/** Number of decodes waiting or running. */
export function pendingDecodes(): number {
  return queue.length + slots.filter((s) => s.busy).length;
}
