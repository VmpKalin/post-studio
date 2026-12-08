/// <reference lib="webworker" />
import { analyzePixels, calmestBand, saliencyMap, type PhotoAnalysis } from './analyze';
import type { Rect } from '@/core/types';

export interface AnalyzeRequest {
  id: number;
  bitmap: ImageBitmap;
  /** Also compute the calmest band for title placement. */
  calm?: boolean;
}

export interface AnalyzeResponse {
  id: number;
  result?: PhotoAnalysis & { calm?: Rect };
  error?: string;
}

const SIZE = 256;

self.onmessage = (e: MessageEvent<AnalyzeRequest>) => {
  const { id, bitmap, calm } = e.data;
  try {
    const s = Math.min(1, SIZE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(8, Math.round(bitmap.width * s));
    const h = Math.max(8, Math.round(bitmap.height * s));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const px = ctx.getImageData(0, 0, w, h);
    const result: PhotoAnalysis & { calm?: Rect } = analyzePixels(px);
    if (calm) result.calm = calmestBand(saliencyMap(px), w, h);
    (self as unknown as Worker).postMessage({ id, result } satisfies AnalyzeResponse);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) } satisfies AnalyzeResponse);
  }
};
