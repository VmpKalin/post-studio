/**
 * Off-screen frame rendering for video / GIF export with the existing render pipeline:
 * prepareArtboard runs once per involved artboard (full-resolution bitmaps, fonts, adjusted images),
 * then each frame renders the derived document from animateDocument. Images whose Ken Burns crop
 * changes every frame and that have adjustments are re-prepared per frame (the adjusted cache is
 * keyed by crop), everything else is drawn from the pinned caches.
 */
import { getArtboard } from '@/core/doc';
import type { Id, PostDocument } from '@/core/types';
import { isIdentityAdjustments } from '@/imaging/adjust';
import { prepareArtboard, renderArtboard, type Ctx2D } from '@/render';
import { animateDocument, isInsideZoom } from '../animate';
import { carouselFrame, type CarouselPlan } from '../carousel';
import { fitArtboard } from '../timing';

export interface FrameSource {
  doc: PostDocument;
  /** Single artboard export, or every artboard in sequence (carousel). */
  artboardId: Id;
  carousel: CarouselPlan | null;
  width: number;
  height: number;
  fit: 'contain' | 'cover';
}

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export function createFrameCanvas(width: number, height: number, preferDom = false): AnyCanvas {
  if (!preferDom && typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export function frameContext(c: AnyCanvas, readback = false): Ctx2D {
  const ctx = c.getContext('2d', { alpha: false, willReadFrequently: readback }) as Ctx2D | null;
  if (!ctx) throw new Error('Canvas 2D is not available');
  return ctx;
}

function artboardIds(src: FrameSource): Id[] {
  return src.carousel ? src.carousel.slots.map((s) => s.artboardId) : [src.artboardId];
}

/** Letterbox color: the artboard's solid background, else black. */
function letterbox(src: FrameSource, id: Id): string {
  const bg = getArtboard(src.doc, id)?.background;
  return bg?.type === 'solid' ? bg.color : '#000000';
}

/** Artboards with Ken Burns images that also have adjustments (need an exact prepare per frame). */
function perFrameArtboards(src: FrameSource): Set<Id> {
  const out = new Set<Id>();
  for (const l of Object.values(src.doc.layers)) {
    if (l.type === 'image' && isInsideZoom(l) && !isIdentityAdjustments(l.adjustments)) out.add(l.artboardId);
  }
  return out;
}

/** Decode and pin everything the frames need. Call the returned function when done. */
export async function prepareFrames(src: FrameSource): Promise<() => void> {
  const releases: (() => void)[] = [];
  try {
    for (const id of artboardIds(src)) {
      const ab = getArtboard(src.doc, id);
      if (!ab) continue;
      const { scale } = fitArtboard(ab, src, src.fit);
      releases.push(await prepareArtboard(src.doc, id, 'full', { scale }));
    }
  } catch (err) {
    releases.forEach((r) => r());
    throw err;
  }
  return () => releases.splice(0).forEach((r) => r());
}

export class FrameRenderer {
  private readonly perFrame: Set<Id>;
  constructor(private readonly src: FrameSource) {
    this.perFrame = perFrameArtboards(src);
  }

  private async drawSlide(ctx: Ctx2D, id: Id, localT: number, offsetX: number): Promise<void> {
    const { src } = this;
    const ab = getArtboard(src.doc, id);
    if (!ab) return;
    const fit = fitArtboard(ab, src, src.fit);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = letterbox(src, id);
    ctx.fillRect(offsetX, 0, src.width, src.height);
    ctx.beginPath();
    ctx.rect(offsetX + fit.x, fit.y, ab.width * fit.scale, ab.height * fit.scale);
    ctx.clip();
    ctx.translate(offsetX + fit.x, fit.y);
    const doc = animateDocument(src.doc, id, localT);
    let release: (() => void) | null = null;
    if (this.perFrame.has(id)) release = await prepareArtboard(doc, id, 'full', { scale: fit.scale });
    try {
      renderArtboard(ctx, doc, id, { scale: fit.scale, quality: 'full' });
    } finally {
      release?.();
      ctx.restore();
    }
  }

  /** Draw the frame at time t (ms) into ctx (sized src.width x src.height). */
  async draw(ctx: Ctx2D, t: number): Promise<void> {
    const { src } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, src.width, src.height);
    if (!src.carousel) {
      await this.drawSlide(ctx, src.artboardId, t, 0);
      return;
    }
    for (const s of carouselFrame(src.carousel, t)) {
      await this.drawSlide(ctx, s.artboardId, s.localT, Math.round(s.offset * src.width));
    }
  }
}

/** Let the browser paint and handle input between frames. */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel === 'undefined') {
      setTimeout(resolve, 0);
      return;
    }
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

export class ExportCanceled extends Error {
  constructor() {
    super('Export canceled');
    this.name = 'AbortError';
  }
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new ExportCanceled();
}
