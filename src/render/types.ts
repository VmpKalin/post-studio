import type { Id, PostDocument } from '@/core/types';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type RenderQuality = 'proxy' | 'full';

export interface RenderOptions {
  /** Output px per artboard px. */
  scale: number;
  quality: RenderQuality;
  /** Skip these layers (e.g. text being edited in a DOM overlay). */
  hidden?: Set<Id>;
  /** Draw the artboard background. Default true. */
  background?: boolean;
  /** Called when some async cache (adjusted image, font) became ready and a re-render would change pixels. */
  onAsyncReady?: () => void;
}

/** 2D affine matrix in canvas order [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f. */
export type Mat = [number, number, number, number, number, number];

/** A drawing target: the root canvas or an offscreen sub-target (group, mask). */
export interface Target {
  ctx: Ctx2D;
  /** Artboard space -> this target's device pixels. */
  base: Mat;
  /** Usable size in device px (pooled canvases may be larger). */
  width: number;
  height: number;
}

/** Per-render shared state. */
export interface RenderContext {
  doc: PostDocument;
  opts: RenderOptions;
  /** Device px per artboard px (from the root transform, including caller transforms). */
  ds: number;
}
