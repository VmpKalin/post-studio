import { imageAssets } from '@/core/doc';
import { lazy } from 'react';
import { LayoutGrid } from 'lucide-react';
import type { SmartFeature } from '@/plugins/registry';

/** Collage engine: layout variants from 2..20 photos, carousel and panorama modes. */
export const collageFeature: SmartFeature = {
  id: 'collage',
  labelKey: 'collage.title',
  icon: LayoutGrid,
  placement: 'artboard',
  isAvailable: (ctx) => imageAssets(ctx.get().doc).length >= 2,
  Panel: lazy(() => import('./CollagePanel')),
};
