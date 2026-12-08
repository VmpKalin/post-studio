/**
 * OCR with tesseract.js 7 (Ukrainian + English), lazy loaded. Recognition runs in tesseract's own
 * worker; its script, wasm core and language data are fetched at runtime from tesseract's official
 * CDN (jsDelivr: tesseract.js, tesseract.js-core and @tesseract.js-data), never bundled.
 * Language data is cached by tesseract in IndexedDB after the first download.
 *
 *   await ensureModelConsent(OCR_MODEL)
 *   const words = await recognizeWords(canvas, (p) => ...)   // word boxes in canvas pixels
 */
import type { Page, Worker as TesseractWorker } from 'tesseract.js';
import type { OcrWord } from '@/smart/redact/detectors';
import { hasModelConsent, type ModelSpec } from './models';
import { ModelConsentError } from './vision';

const TESSERACT_VERSION = '7.0.0';
const CORE_VERSION = '7.0.0';
export const OCR_LANGS = ['ukr', 'eng'];
const WORKER_PATH = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/worker.min.js`;
/** Directory: tesseract picks the SIMD / relaxed SIMD LSTM-only build for this device. */
const CORE_PATH = `https://cdn.jsdelivr.net/npm/tesseract.js-core@${CORE_VERSION}`;
/**
 * Language data: left to tesseract's default, which is the official per-language jsDelivr package
 * https://cdn.jsdelivr.net/npm/@tesseract.js-data/<lang>/4.0.0_best_int/<lang>.traineddata.gz
 * (one shared langPath cannot point at two per-language packages).
 */

/** Transfer sizes: core ~1.1 MB, worker ~0.03 MB, eng ~2.95 MB, ukr ~2.1 MB. */
export const OCR_MODEL: ModelSpec = {
  id: 'ocr.tesseract7.ukr-eng',
  labelKey: 'autoredact.models.ocr',
  bytes: 1_125_000 + 28_000 + 2_953_000 + 2_115_000,
  purposeKey: 'autoredact.models.ocrPurpose',
};

export function hasOcrConsent(): boolean {
  return hasModelConsent(OCR_MODEL.id);
}

export interface OcrProgress {
  /** 'loading' = runtime or language data, 'reading' = recognition. */
  phase: 'loading' | 'reading';
  /** 0..1, or null when unknown. */
  progress: number | null;
}

/** Map tesseract logger statuses to our two phases. */
export function mapOcrStatus(status: string, progress: number): OcrProgress {
  if (/recogniz/i.test(status)) return { phase: 'reading', progress };
  const p = Number.isFinite(progress) ? progress : null;
  // Language data is the bulk of the download; weight the steps so the bar moves forward.
  if (/core/i.test(status)) return { phase: 'loading', progress: p === null ? null : p * 0.2 };
  if (/traineddata|language/i.test(status))
    return { phase: 'loading', progress: p === null ? null : 0.2 + p * 0.75 };
  return { phase: 'loading', progress: p === null ? null : 0.95 };
}

/** Flatten tesseract blocks into words with line indexes (for detectInWords). */
export function wordsFromPage(page: Pick<Page, 'blocks'>): OcrWord[] {
  const out: OcrWord[] = [];
  let line = 0;
  for (const block of page.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const ln of para.lines ?? []) {
        for (const w of ln.words ?? []) {
          const text = w.text.trim();
          if (!text) continue;
          const b = w.bbox;
          out.push({
            text,
            box: { x: b.x0, y: b.y0, width: Math.max(1, b.x1 - b.x0), height: Math.max(1, b.y1 - b.y0) },
            confidence: w.confidence,
            line,
          });
        }
        line++;
      }
    }
  }
  return out;
}

/** Scale for OCR: small screenshots are upscaled (tesseract likes ~20-30 px text), huge ones capped. */
export function chooseOcrScale(w: number, h: number, maxSide = 4200, maxPixels = 16_000_000): number {
  const long = Math.max(w, h, 1);
  let s = long < 1400 ? 2 : long < 2200 ? 1.5 : 1;
  s = Math.min(s, maxSide / long, Math.sqrt(maxPixels / Math.max(1, w * h)));
  return Math.max(0.05, s);
}

/** Light text on a dark background (terminals, dark IDE themes) reads better inverted. */
export function shouldInvert(meanLuminance: number): boolean {
  return meanLuminance < 0.45;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type AnyCtx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function meanLuminance(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): number {
  const n = 32;
  const c = makeCanvas(n, n);
  const ctx = c.getContext('2d', { willReadFrequently: true }) as AnyCtx;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
  return sum / (n * n * 255);
}

export interface OcrImage {
  canvas: AnyCanvas;
  /** Canvas pixel size (word boxes refer to it). */
  width: number;
  height: number;
  inverted: boolean;
}

/**
 * Draw a source region into a canvas prepared for OCR: scaled (chooseOcrScale unless given) and
 * inverted when the content is mostly dark.
 */
export function prepareOcrImage(
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  scale = chooseOcrScale(sw, sh),
): OcrImage {
  const s = scale;
  const width = Math.max(1, Math.round(sw * s));
  const height = Math.max(1, Math.round(sh * s));
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d') as AnyCtx;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);
  const inverted = shouldInvert(meanLuminance(canvas, 0, 0, width, height));
  if (inverted) {
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }
  return { canvas, width, height, inverted };
}

/* ---------- Tesseract worker (singleton, stopped when idle) ---------- */

let workerP: Promise<TesseractWorker> | null = null;
let onProgress: ((p: OcrProgress) => void) | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const IDLE_MS = 120_000;

function getWorker(): Promise<TesseractWorker> {
  if (!workerP) {
    workerP = (async () => {
      const mod = await import('tesseract.js');
      const T =
        (mod as unknown as { default?: typeof mod.default }).default ??
        (mod as unknown as typeof mod.default);
      return T.createWorker(OCR_LANGS, undefined, {
        workerPath: WORKER_PATH,
        corePath: CORE_PATH,
        workerBlobURL: true,
        logger: (m) => onProgress?.(mapOcrStatus(m.status, m.progress)),
      });
    })();
    workerP.catch(() => {
      workerP = null;
    });
  }
  return workerP;
}

/** Terminate the OCR worker (frees ~100 MB). It restarts on demand; language data stays cached. */
export function stopOcr(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const p = workerP;
  workerP = null;
  onProgress = null;
  void p?.then((w) => w.terminate()).catch(() => {});
}

/** Recognize words in an image (canvas or blob). Boxes are in the image's pixels. Requires consent. */
export async function recognizeWords(
  image: OffscreenCanvas | HTMLCanvasElement | Blob,
  progress?: (p: OcrProgress) => void,
): Promise<OcrWord[]> {
  if (!hasOcrConsent()) throw new ModelConsentError(OCR_MODEL.id);
  if (idleTimer) clearTimeout(idleTimer);
  onProgress = progress ?? null;
  progress?.({ phase: 'loading', progress: 0 });
  try {
    const w = await getWorker();
    progress?.({ phase: 'reading', progress: 0 });
    const res = await w.recognize(image, {}, { blocks: true, text: false });
    return wordsFromPage(res.data);
  } finally {
    onProgress = null;
    idleTimer = setTimeout(stopOcr, IDLE_MS);
  }
}
