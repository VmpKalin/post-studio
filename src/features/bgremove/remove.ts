import type { Id } from '@/core/types';

/** Placeholder until the background removal module lands. Returns false (nothing changed). */
export async function removeBackgroundForLayer(_layerId: Id): Promise<boolean> {
  return false;
}
