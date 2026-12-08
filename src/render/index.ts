/**
 * Renderer public API.
 * - `renderArtboard(ctx, doc, artboardId, opts)`: synchronous, pure over the scene graph.
 * - `prepareArtboard(doc, artboardId, quality, { scale })`: async decode / fonts / worker filters
 *   before an exact render; returns a release function.
 * - `renderToCanvas(doc, artboardId, { scale, quality })`: prepare + render + release in one call.
 * See docs/ARCHITECTURE.md (Rendering pipeline).
 */
import { clearAdjustedCache } from './adjusted';
import { clearBlurCache } from './paint';
import { clearSurfacePool } from './surfaces';
import { invalidateTextCaches } from './text';

export type { Ctx2D, RenderOptions, RenderQuality } from './types';
export { renderArtboard } from './compose';
export { prepareArtboard, type PrepareOptions } from './prepare';
export { renderToCanvas, type RenderToCanvasOptions } from './output';
export { getBitmap } from './source';
export {
  layoutText,
  textBlockTop,
  lineLeft,
  fontReady,
  MIN_AUTOFIT_SIZE,
  type TextLayout,
  type MeasureFn,
} from './text';
export { STICKERS, drawSticker, stickerIconNode, type StickerDef, type StickerStyle } from './stickers';
export { fillStyleFor } from './paint';
export { createCanvas, context2d, type AnyCanvas } from './surfaces';

/** Drop every runtime render cache (adjusted images, blurred fills, pooled canvases, text metrics). Call when a project closes. */
export function clearRenderCaches(): void {
  clearAdjustedCache();
  clearBlurCache();
  clearSurfacePool();
  invalidateTextCaches();
}
