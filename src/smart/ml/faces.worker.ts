/// <reference lib="webworker" />
/**
 * Face detection worker: MediaPipe Tasks FaceDetector (BlazeFace short range) on the CPU.
 * Runtime and model bytes come from the main thread (downloaded once after consent, Cache API);
 * images arrive as transferred ImageBitmaps (proxy size) and are closed here.
 */
import { FaceDetector } from '@mediapipe/tasks-vision';
import { clampFace, faceTiles, mergeFaces, type FaceBox } from './vision';

export type FacesRequest =
  | { id: number; type: 'init'; loader: ArrayBuffer; wasm: ArrayBuffer; model: ArrayBuffer }
  | { id: number; type: 'detect'; bitmap: ImageBitmap };

export interface FacesResponse {
  id: number;
  faces?: FaceBox[];
  ok?: boolean;
  error?: string;
}

/** Tiles are drawn at most this size; the detector itself works on 128 px. */
const TILE_MAX = 512;
const MIN_SCORE_FULL = 0.5;
const MIN_SCORE_TILE = 0.62;

let detector: FaceDetector | null = null;

async function init(loader: ArrayBuffer, wasm: ArrayBuffer, model: ArrayBuffer): Promise<void> {
  if (detector) return;
  const loaderUrl = URL.createObjectURL(new Blob([loader], { type: 'text/javascript' }));
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  try {
    detector = await FaceDetector.createFromOptions(
      { wasmLoaderPath: loaderUrl, wasmBinaryPath: wasmUrl },
      {
        baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: MIN_SCORE_FULL,
        minSuppressionThreshold: 0.3,
      },
    );
  } finally {
    URL.revokeObjectURL(loaderUrl);
    URL.revokeObjectURL(wasmUrl);
  }
}

function detect(bitmap: ImageBitmap): FaceBox[] {
  if (!detector) throw new Error('face detector not ready');
  const w = bitmap.width;
  const h = bitmap.height;
  const all: FaceBox[] = [];
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d')!;
  try {
    faceTiles(w, h).forEach((tile, i) => {
      const full = i === 0;
      const k = full ? 1 : Math.min(1, TILE_MAX / tile.width);
      let source: ImageBitmap | OffscreenCanvas = bitmap;
      if (!full) {
        canvas.width = Math.max(1, Math.round(tile.width * k));
        canvas.height = Math.max(1, Math.round(tile.height * k));
        ctx.drawImage(bitmap, tile.x, tile.y, tile.width, tile.height, 0, 0, canvas.width, canvas.height);
        source = canvas;
      }
      const res = detector!.detect(source);
      for (const d of res.detections) {
        const b = d.boundingBox;
        const score = d.categories[0]?.score ?? 0;
        if (!b || score < (full ? MIN_SCORE_FULL : MIN_SCORE_TILE)) continue;
        const box = clampFace({
          x: (tile.x + b.originX / k) / w,
          y: (tile.y + b.originY / k) / h,
          width: b.width / k / w,
          height: b.height / k / h,
          score,
        });
        if (box) all.push(box);
      }
    });
  } finally {
    bitmap.close();
  }
  return mergeFaces(all);
}

const post = (msg: FacesResponse) => (self as unknown as Worker).postMessage(msg);

self.onmessage = async (e: MessageEvent<FacesRequest>) => {
  const req = e.data;
  try {
    if (req.type === 'init') {
      await init(req.loader, req.wasm, req.model);
      post({ id: req.id, ok: true });
    } else {
      post({ id: req.id, faces: detect(req.bitmap) });
    }
  } catch (err) {
    if (req.type === 'detect') req.bitmap.close();
    post({ id: req.id, error: err instanceof Error ? err.message : String(err) });
  }
};
