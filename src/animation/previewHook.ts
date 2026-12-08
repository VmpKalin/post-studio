/**
 * Tiny bridge between the editor canvas and the (lazy) animation module. CanvasView calls
 * `previewDocument` while `ui.previewTime !== null`; the playback module installs the real transform
 * (animateDocument, or the carousel preview) when it loads, so the canvas never imports the animation code.
 */
import type { Id, PostDocument } from '@/core/types';

export type PreviewTransform = (doc: PostDocument, artboardId: Id, t: number) => PostDocument;

let current: PreviewTransform | null = null;

export function setPreviewTransform(fn: PreviewTransform | null): void {
  current = fn;
}

/** The document to draw for `artboardId` at preview time t (ms). Identity until the animation module loads. */
export function previewDocument(doc: PostDocument, artboardId: Id, t: number): PostDocument {
  if (!current) return doc;
  try {
    return current(doc, artboardId, t);
  } catch (err) {
    if (import.meta.env.DEV) console.error('[animation] preview failed', err);
    return doc;
  }
}
