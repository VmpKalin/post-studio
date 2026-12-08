import { registerFeature } from '@/plugins/registry';
import { frameFeature } from './frame';
import { collageFeature } from './collage';

/** Registers the built-in smart features. Adding a feature = one folder in src/features + one line here. */
export function registerBuiltinFeatures(): void {
  registerFeature(frameFeature);
  registerFeature(collageFeature);
}
