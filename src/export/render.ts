/**
 * Canvas helpers for export, thumbnails and size estimates. Rendering itself is `renderToCanvas`
 * from the render module (prepare bitmaps, render at scale, release full-resolution bitmaps).
 */
import type { Id, PostDocument } from '@/core/types';
import { renderToCanvas, type Ctx2D } from '@/render';

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface RenderCanvasOptions {
  scale: number;
  quality: 'proxy' | 'full';
}

export function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function context2d(c: AnyCanvas): Ctx2D {
  const ctx = c.getContext('2d') as Ctx2D | null;
  if (!ctx) throw new Error('Canvas 2D is not available');
  return ctx;
}

export function renderArtboardCanvas(
  doc: PostDocument,
  artboardId: Id,
  opts: RenderCanvasOptions,
): Promise<AnyCanvas> {
  return renderToCanvas(doc, artboardId, opts);
}

export function canvasToBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), type, quality),
  );
}

/** Free a canvas backing store early (large exports). */
export function disposeCanvas(canvas: AnyCanvas): void {
  canvas.width = 1;
  canvas.height = 1;
}
