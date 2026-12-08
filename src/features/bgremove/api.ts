/**
 * Contract used by other modules (templates, AI "make a post"). Implemented by the background removal feature.
 * Replaces the layer's asset with a cut-out PNG and keeps the original in `originalAssetId`, as one undo step.
 */
import type { Id } from '@/core/types';

export async function removeImageBackground(layerId: Id): Promise<boolean> {
  const mod = await import('./remove');
  return mod.removeBackgroundForLayer(layerId);
}
