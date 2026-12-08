/** One-shot rendering to a new canvas: prepare, render at scale, release. Used by export and thumbnails. */
import { getArtboard } from '@/core/doc';
import type { Id, PostDocument } from '@/core/types';
import { renderArtboard } from './compose';
import { prepareArtboard } from './prepare';
import { context2d, createCanvas } from './surfaces';
import type { RenderQuality } from './types';

export interface RenderToCanvasOptions {
  scale: number;
  quality: RenderQuality;
  /** Draw the artboard background. Default true. */
  background?: boolean;
}

/** Render an artboard into a new canvas of round(artboard size * scale). OffscreenCanvas when available. */
export async function renderToCanvas(
  doc: PostDocument,
  artboardId: Id,
  { scale, quality, background }: RenderToCanvasOptions,
): Promise<HTMLCanvasElement | OffscreenCanvas> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
  const w = Math.max(1, Math.round(ab.width * scale));
  const h = Math.max(1, Math.round(ab.height * scale));
  const canvas = createCanvas(w, h);
  const ctx = context2d(canvas);
  const release = await prepareArtboard(doc, artboardId, quality, { scale });
  try {
    renderArtboard(ctx, doc, artboardId, { scale, quality, background });
  } finally {
    release();
  }
  return canvas;
}
