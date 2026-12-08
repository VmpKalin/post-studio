/**
 * Image smart tools (Phase 3): background removal, auto-enhance, palette and contrast, calm-region title
 * placement, 2x upscale. Only registrations live here; panels, workers and models load on first use.
 */
import { lazy } from 'react';
import { Contrast, Eraser, ImageUpscale, SquareDashed, WandSparkles } from 'lucide-react';
import { registerShortcut } from '@/core/shortcuts';
import { activeArtboard, singleSelected } from '@/core/store';
import { registerFeature, registerMenuItem, type FeatureContext } from '@/plugins/registry';

const actions = () => import('./actions');

/** Approximate one-time download of the background removal model + MediaPipe runtime. */
const BG_REMOVAL_BYTES = 19_900_000;

function hasImageOrText(ctx: FeatureContext): boolean {
  const s = ctx.get();
  const ab = activeArtboard(s);
  if (ab.background.type === 'image-blur') return true;
  return Object.values(s.doc.layers).some(
    (l) => l.artboardId === ab.id && (l.type === 'image' || l.type === 'text'),
  );
}

const imageSelected = () => singleSelected()?.type === 'image';

export function registerImagetools(): void {
  registerFeature({
    id: 'imagetools-image',
    labelKey: 'imagetools.image.title',
    icon: WandSparkles,
    placement: 'image',
    downloadBytes: BG_REMOVAL_BYTES,
    Panel: lazy(() => import('./ImagePanel')),
  });
  registerFeature({
    id: 'imagetools-artboard',
    labelKey: 'imagetools.contrast.title',
    icon: Contrast,
    placement: 'artboard',
    isAvailable: hasImageOrText,
    Panel: lazy(() => import('./ArtboardPanel')),
  });
  registerFeature({
    id: 'imagetools-text',
    labelKey: 'imagetools.text.title',
    icon: Contrast,
    placement: 'text',
    Panel: lazy(() => import('./TextPanel')),
  });

  registerMenuItem({
    id: 'imagetools.removeBg',
    labelKey: 'imagetools.bg.action',
    icon: Eraser,
    keys: 'shift+b',
    section: 'smart',
    run: () => void actions().then((m) => m.runRemoveBackground()),
  });
  registerMenuItem({
    id: 'imagetools.enhance',
    labelKey: 'imagetools.enhance.action',
    icon: WandSparkles,
    keys: 'shift+e',
    section: 'smart',
    run: () => void actions().then((m) => m.runAutoEnhance()),
  });
  registerMenuItem({
    id: 'imagetools.upscale',
    labelKey: 'imagetools.upscale.action',
    icon: ImageUpscale,
    keys: 'shift+u',
    section: 'smart',
    run: () => void actions().then((m) => m.runUpscale()),
  });
  registerMenuItem({
    id: 'imagetools.title',
    labelKey: 'imagetools.title.menu',
    icon: SquareDashed,
    section: 'smart',
    run: () => void actions().then((m) => m.runSuggestTitle()),
  });
  registerMenuItem({
    id: 'imagetools.contrast',
    labelKey: 'imagetools.contrast.menu',
    icon: Contrast,
    section: 'smart',
    run: () => void actions().then((m) => m.runContrastCheck()),
  });

  const group = 'imagetools.shortcutGroup';
  registerShortcut({
    id: 'imagetools.removeBg',
    keys: ['shift+b'],
    labelKey: 'imagetools.bg.action',
    groupKey: group,
    run: () => {
      if (!imageSelected()) return false;
      void actions().then((m) => m.runRemoveBackground());
    },
  });
  registerShortcut({
    id: 'imagetools.enhance',
    keys: ['shift+e'],
    labelKey: 'imagetools.enhance.action',
    groupKey: group,
    run: () => {
      if (!imageSelected()) return false;
      void actions().then((m) => m.runAutoEnhance());
    },
  });
  registerShortcut({
    id: 'imagetools.upscale',
    keys: ['shift+u'],
    labelKey: 'imagetools.upscale.action',
    groupKey: group,
    run: () => {
      if (!imageSelected()) return false;
      void actions().then((m) => m.runUpscale());
    },
  });
}
