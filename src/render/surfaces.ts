/** Canvas creation (OffscreenCanvas preferred) and a small pool of reusable offscreen surfaces. */
import type { Ctx2D } from './types';

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

const hasOffscreen = typeof OffscreenCanvas !== 'undefined';

export function createCanvas(width: number, height: number): AnyCanvas {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  if (hasOffscreen) return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  throw new Error('No canvas implementation available');
}

export function context2d(c: AnyCanvas): Ctx2D {
  const ctx =
    hasOffscreen && c instanceof OffscreenCanvas
      ? c.getContext('2d')
      : (c as HTMLCanvasElement).getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  return ctx;
}

/** Free a canvas' backing store right away instead of waiting for GC. */
export function freeCanvas(c: AnyCanvas): void {
  c.width = 0;
  c.height = 0;
}

export interface Surface {
  canvas: AnyCanvas;
  ctx: Ctx2D;
  /** Region in use, starting at (0, 0). The canvas itself may be larger. */
  width: number;
  height: number;
}

const free: Surface[] = [];
const MAX_FREE = 6;
/** Canvases bigger than this (px) are not kept in the pool (export sized buffers). */
const MAX_POOLED_AREA = 4096 * 4096;

/** Get a cleared surface of at least w x h with default drawing state. Pair with releaseSurface. */
export function acquireSurface(width: number, height: number): Surface {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  const want = w * h;
  let best = -1;
  let bestArea = Infinity;
  for (let i = 0; i < free.length; i++) {
    const c = free[i]!.canvas;
    const area = c.width * c.height;
    if (c.width >= w && c.height >= h && area <= Math.max(want * 4, 512 * 512) && area < bestArea) {
      best = i;
      bestArea = area;
    }
  }
  let s: Surface;
  if (best >= 0) {
    s = free.splice(best, 1)[0]!;
  } else {
    const canvas = createCanvas(w, h);
    s = { canvas, ctx: context2d(canvas), width: w, height: h };
  }
  s.width = w;
  s.height = h;
  const ctx = s.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, w, h);
  return s;
}

export function releaseSurface(s: Surface): void {
  const area = s.canvas.width * s.canvas.height;
  if (area > MAX_POOLED_AREA) {
    freeCanvas(s.canvas);
    return;
  }
  free.push(s);
  if (free.length > MAX_FREE) {
    // Drop the largest.
    let idx = 0;
    for (let i = 1; i < free.length; i++) {
      const a = free[i]!.canvas;
      const b = free[idx]!.canvas;
      if (a.width * a.height > b.width * b.height) idx = i;
    }
    freeCanvas(free.splice(idx, 1)[0]!.canvas);
  }
}

export function clearSurfacePool(): void {
  for (const s of free) freeCanvas(s.canvas);
  free.length = 0;
}
