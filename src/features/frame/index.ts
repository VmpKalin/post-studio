import { lazy } from 'react';
import { Frame } from 'lucide-react';
import type { SmartFeature } from '@/plugins/registry';

/** Post frame: background, padding, rounded image with shadow, title, subtitle and handle. */
export const frameFeature: SmartFeature = {
  id: 'frame',
  labelKey: 'frame.title',
  icon: Frame,
  placement: 'artboard',
  Panel: lazy(() => import('./FramePanel').then((m) => ({ default: m.FramePanel }))),
};
