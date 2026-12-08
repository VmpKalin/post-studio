/**
 * Pure helpers shared by the face detector worker and its clients: tiling, merging detections,
 * and the error raised when a model may not be downloaded. Unit tested, no DOM or network.
 */
import type { Rect } from '@/core/types';

/** A face box normalized 0..1 to the source image, with the detector score. */
export interface FaceBox extends Rect {
  score: number;
}

/** Thrown when a model is needed but the user has not agreed to download it. */
export class ModelConsentError extends Error {
  constructor(modelId: string) {
    super(`model not allowed: ${modelId}`);
    this.name = 'ModelConsentError';
  }
}

/**
 * Regions to run the detector on. BlazeFace (short range) works on a 128 px input, so small faces in
 * group photos are missed on the whole frame; overlapping square tiles find them.
 * The first region is always the whole image.
 */
export function faceTiles(w: number, h: number, opts: { share?: number; overlap?: number } = {}): Rect[] {
  const out: Rect[] = [{ x: 0, y: 0, width: w, height: h }];
  const share = opts.share ?? 0.6;
  const overlap = opts.overlap ?? 0.34;
  const side = Math.round(Math.min(w, h) * share);
  if (side < 160) return out;
  const stride = Math.max(1, Math.round(side * (1 - overlap)));
  const starts = (len: number): number[] => {
    if (side >= len) return [0];
    const s: number[] = [];
    for (let p = 0; p + side < len; p += stride) s.push(p);
    s.push(len - side);
    return [...new Set(s)];
  };
  for (const y of starts(h)) for (const x of starts(w)) out.push({ x, y, width: side, height: side });
  return out;
}

function inter(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Non-maximum suppression over detections from all tiles: keep the best scoring box, drop boxes that
 * overlap it (IoU above `iouMax`) or lie mostly inside it / contain it (a tile seeing half a face).
 */
export function mergeFaces(boxes: FaceBox[], iouMax = 0.3, containMax = 0.6): FaceBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: FaceBox[] = [];
  for (const b of sorted) {
    const ab = b.width * b.height;
    const dup = kept.some((k) => {
      const i = inter(k, b);
      if (!i) return false;
      const ak = k.width * k.height;
      return i / (ak + ab - i) > iouMax || i / Math.min(ak, ab) > containMax;
    });
    if (!dup) kept.push(b);
  }
  return kept;
}

/** Clamp a normalized box to the unit square; null when it is empty. */
export function clampFace(b: FaceBox): FaceBox | null {
  const x1 = Math.max(0, b.x);
  const y1 = Math.max(0, b.y);
  const x2 = Math.min(1, b.x + b.width);
  const y2 = Math.min(1, b.y + b.height);
  if (x2 - x1 <= 0.002 || y2 - y1 <= 0.002) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1, score: b.score };
}
