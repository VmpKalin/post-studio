/** Access to decoded asset bitmaps for the renderer (never decodes synchronously). */
import { getFull, getProxy } from '@/core/assets';
import type { Id } from '@/core/types';
import type { RenderQuality } from './types';

export interface SourceBitmap {
  bitmap: ImageBitmap;
  /** Which bitmap was actually found ('full' requested but not loaded falls back to the proxy). */
  quality: RenderQuality;
}

export function sourceBitmap(assetId: Id, quality: RenderQuality): SourceBitmap | null {
  if (quality === 'full') {
    const full = getFull(assetId);
    if (full) return { bitmap: full, quality: 'full' };
  }
  const proxy = getProxy(assetId);
  return proxy ? { bitmap: proxy, quality: 'proxy' } : null;
}

export function getBitmap(assetId: Id, quality: RenderQuality): CanvasImageSource | null {
  return sourceBitmap(assetId, quality)?.bitmap ?? null;
}
