/// <reference lib="webworker" />
/**
 * Background removal worker: MediaPipe ImageSegmenter (selfie multiclass) on a downscaled copy, then
 * mask refinement and alpha application on the full-resolution pixels (OffscreenCanvas). Nothing leaves
 * the device; the wasm runtime and the model arrive as ArrayBuffers from the main thread (Cache API).
 */
import { ImageSegmenter } from '@mediapipe/tasks-vision';
import { applyGuidedAlpha, maskCoverage, prepareAlpha, resizeMask } from './segmentMask';

export type SegmentRequest =
  | {
      id: number;
      kind: 'init';
      loader: ArrayBuffer;
      wasm: ArrayBuffer;
      model: ArrayBuffer;
      /** CDN fallbacks if blob: module import is not allowed. */
      loaderUrl: string;
      wasmUrl: string;
    }
  | { id: number; kind: 'cutout'; bitmap: ImageBitmap; maxPixels: number; workSide: number };

export type SegmentResponse =
  | { id: number; kind: 'ready' }
  | { id: number; kind: 'progress'; progress: number }
  | { id: number; kind: 'done'; blob: Blob; width: number; height: number; coverage: number }
  | { id: number; kind: 'error'; code: 'init' | 'no-subject' | 'failed'; error: string };

const post = (m: SegmentResponse) => (self as unknown as Worker).postMessage(m);

let segmenter: ImageSegmenter | null = null;

async function create(loaderPath: string, binaryPath: string, model: Uint8Array): Promise<ImageSegmenter> {
  return ImageSegmenter.createFromOptions(
    { wasmLoaderPath: loaderPath, wasmBinaryPath: binaryPath },
    {
      baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
      runningMode: 'IMAGE',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    },
  );
}

async function init(req: Extract<SegmentRequest, { kind: 'init' }>): Promise<void> {
  if (segmenter) return;
  const model = new Uint8Array(req.model);
  const loader = URL.createObjectURL(new Blob([req.loader], { type: 'text/javascript' }));
  const wasm = URL.createObjectURL(new Blob([req.wasm], { type: 'application/wasm' }));
  try {
    segmenter = await create(loader, wasm, model);
  } catch (err) {
    console.warn('[segment] blob runtime failed, trying CDN urls', err);
    segmenter = await create(req.loaderUrl, req.wasmUrl, model);
  } finally {
    URL.revokeObjectURL(loader);
    URL.revokeObjectURL(wasm);
  }
}

async function cutout(req: Extract<SegmentRequest, { kind: 'cutout' }>): Promise<void> {
  const { bitmap, id } = req;
  if (!segmenter) throw new Error('segmenter not ready');
  try {
    // Output size (limited for memory) and the low-resolution working copy.
    const s = Math.min(1, Math.sqrt(req.maxPixels / (bitmap.width * bitmap.height)));
    const fw = Math.max(1, Math.round(bitmap.width * s));
    const fh = Math.max(1, Math.round(bitmap.height * s));
    const ls = Math.min(1, req.workSide / Math.max(fw, fh));
    const lw = Math.max(8, Math.round(fw * ls));
    const lh = Math.max(8, Math.round(fh * ls));
    const small = new OffscreenCanvas(lw, lh);
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(bitmap, 0, 0, lw, lh);
    const sPx = sctx.getImageData(0, 0, lw, lh);
    post({ id, kind: 'progress', progress: 0.15 });

    const res = segmenter.segment(sPx);
    let person: Float32Array;
    let mw: number;
    let mh: number;
    try {
      const bg = res.confidenceMasks?.[0];
      if (!bg) throw new Error('no confidence mask');
      mw = bg.width;
      mh = bg.height;
      const conf = bg.getAsFloat32Array();
      person = new Float32Array(conf.length);
      // Category 0 is background; everything else (hair, skin, clothes, accessories) is the person.
      for (let i = 0; i < conf.length; i++) person[i] = 1 - conf[i]!;
    } finally {
      res.close();
    }
    person = resizeMask(person, mw, mh, lw, lh);
    const coverage = maskCoverage(person);
    // Below about 3 percent of the frame there is no usable subject (stray fragments, objects, drawings).
    if (coverage < 0.03) {
      post({ id, kind: 'error', code: 'no-subject', error: 'no subject found' });
      return;
    }
    post({ id, kind: 'progress', progress: 0.35 });
    const { coeffs } = prepareAlpha(person, sPx.data, lw, lh);
    post({ id, kind: 'progress', progress: 0.5 });

    const full = new OffscreenCanvas(fw, fh);
    const fctx = full.getContext('2d', { willReadFrequently: true })!;
    fctx.imageSmoothingQuality = 'high';
    fctx.drawImage(bitmap, 0, 0, fw, fh);
    bitmap.close();
    const img = fctx.getImageData(0, 0, fw, fh);
    applyGuidedAlpha(img.data, fw, fh, coeffs);
    fctx.putImageData(img, 0, 0);
    post({ id, kind: 'progress', progress: 0.8 });
    const blob = await full.convertToBlob({ type: 'image/png' });
    full.width = 0;
    full.height = 0;
    post({ id, kind: 'done', blob, width: fw, height: fh, coverage });
  } finally {
    bitmap.close();
  }
}

self.onmessage = (e: MessageEvent<SegmentRequest>) => {
  const req = e.data;
  if (req.kind === 'init') {
    init(req).then(
      () => post({ id: req.id, kind: 'ready' }),
      (err: unknown) => post({ id: req.id, kind: 'error', code: 'init', error: String(err) }),
    );
  } else {
    cutout(req).catch((err: unknown) =>
      post({ id: req.id, kind: 'error', code: 'failed', error: String(err) }),
    );
  }
};
