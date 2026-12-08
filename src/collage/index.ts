import {
  getLayoutGenerator,
  listLayoutGenerators,
  registerLayoutGenerator,
  type LayoutCandidate,
  type LayoutInput,
} from '@/plugins/registry';
import { BUILTIN_GENERATORS } from './generators';
import { pickDiverse } from './score';

/** Register built-in layout generators. Adding one = export a LayoutGenerator and add it to BUILTIN_GENERATORS. */
let builtinsRegistered = false;
export function registerBuiltinLayouts(): void {
  if (builtinsRegistered) return;
  builtinsRegistered = true;
  for (const g of BUILTIN_GENERATORS) registerLayoutGenerator(g);
}

/** Run all applicable generators and return the best `count` distinct layouts. */
export function suggestLayouts(input: LayoutInput, count = 6, only?: string[]): LayoutCandidate[] {
  // Registered on first use so the generators stay in the lazy collage chunk.
  registerBuiltinLayouts();
  const n = input.photos.length;
  const gens = (
    only ? only.map((id) => getLayoutGenerator(id)!).filter(Boolean) : listLayoutGenerators()
  ).filter((g) => n >= g.minPhotos && n <= g.maxPhotos);
  const all = gens.flatMap((g) => g.generate(input));
  return pickDiverse(all, input, count);
}

export { scoreLayout, pickDiverse, layoutDistance } from './score';
