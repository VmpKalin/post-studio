/**
 * Golden layouts: the best candidate of every generator for fixed inputs, rounded to whole pixels.
 * A change here means the layout output changed: review the snapshot diff, then update with `npx vitest -u`.
 */
import { describe, expect, it } from 'vitest';
import type { PhotoInfo } from '@/plugins/registry';
import { BUILTIN_GENERATORS } from './generators';
import { scoreLayout } from './score';

const SETS: Record<string, [number, number][]> = {
  'three-mixed': [
    [4000, 3000],
    [3000, 4000],
    [4000, 4000],
  ],
  'five-mixed': [
    [4000, 3000],
    [3000, 4000],
    [1920, 1080],
    [1080, 1920],
    [4000, 4000],
  ],
  'eight-landscape': Array.from({ length: 8 }, () => [4000, 3000] as [number, number]),
};

const FORMATS = [
  { id: 'portrait-4x5', width: 1080, height: 1350 },
  { id: 'square', width: 1080, height: 1080 },
];

describe('golden layouts', () => {
  for (const [setId, sizes] of Object.entries(SETS)) {
    for (const f of FORMATS) {
      it(`${setId} on ${f.id}`, () => {
        const photos: PhotoInfo[] = sizes.map(([w, h], i) => ({ assetId: `a${i}`, width: w, height: h }));
        const input = { photos, width: f.width, height: f.height, gap: 16, padding: 32, seed: 7 };
        const out: Record<string, unknown> = {};
        for (const g of BUILTIN_GENERATORS) {
          if (photos.length < g.minPhotos || photos.length > g.maxPhotos) continue;
          const best = g
            .generate(input)
            .map((c) => ({ c, s: scoreLayout(c, input).total }))
            .sort((a, b) => b.s - a.s)[0];
          if (!best) continue;
          out[g.id] = {
            score: Math.round(best.s * 1000) / 1000,
            cells: best.c.cells.map((cell) => [
              cell.photo,
              Math.round(cell.rect.x),
              Math.round(cell.rect.y),
              Math.round(cell.rect.width),
              Math.round(cell.rect.height),
              Math.round(cell.rotation ?? 0),
            ]),
          };
        }
        expect(out).toMatchSnapshot();
      });
    }
  }
});
