import { registerFeature } from '@/plugins/registry';
import { frameFeature } from './frame';
import { collageFeature } from './collage';
import { registerAutoredact } from './autoredact';
import { registerImagetools } from './imagetools';
import { registerAi } from './ai';
import { registerAnimation } from './animation';
import { registerTemplates } from './templates';

/** Registers the built-in smart features. Adding a feature = one folder in src/features + one line here. */
export function registerBuiltinFeatures(): void {
  registerFeature(frameFeature);
  registerFeature(collageFeature);
  registerAutoredact();
  registerImagetools();
  registerAi();
  registerAnimation();
  registerTemplates();
}
