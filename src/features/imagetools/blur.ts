/** Export sharpness check: is an image layer shown (at export scale) larger than its source pixels? */
import type { AssetMeta, ImageLayer } from '@/core/types';

/** Above this upsampling factor the export looks soft. */
export const BLUR_THRESHOLD = 1.25;

/** Export scale last chosen in the export dialog (1 when unknown). */
export function readExportScale(): number {
  try {
    const raw = JSON.parse(localStorage.getItem('ps.export') ?? 'null') as { scale?: unknown } | null;
    const s = raw?.scale;
    return typeof s === 'number' && s > 0 && s <= 8 ? s : 1;
  } catch {
    return 1;
  }
}

/** How much the visible source pixels are stretched in the export (1 = pixel exact, 2 = twice as large). */
export function exportUpsampling(
  layer: Pick<ImageLayer, 'transform' | 'crop'>,
  meta: Pick<AssetMeta, 'width' | 'height'> | null | undefined,
  exportScale = 1,
): number {
  if (!meta || meta.width <= 0 || meta.height <= 0) return 0;
  const srcW = Math.max(1e-6, layer.crop.width * meta.width);
  const srcH = Math.max(1e-6, layer.crop.height * meta.height);
  return Math.max(
    (layer.transform.width * exportScale) / srcW,
    (layer.transform.height * exportScale) / srcH,
  );
}

export function looksBlurry(factor: number): boolean {
  return factor > BLUR_THRESHOLD;
}
