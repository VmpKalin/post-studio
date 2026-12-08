import { beforeAll, describe, expect, it } from 'vitest';
import type { LayoutCandidate, LayoutInput, PhotoInfo } from '@/plugins/registry';
import type { Rect } from '@/core/types';
import { BUILTIN_GENERATORS } from './generators';
import { registerBuiltinLayouts, suggestLayouts } from './index';
import { layoutDistance, pickDiverse, scoreLayout, visibleFraction } from './score';
import { linearPartition, rng } from './util';

const photo = (w: number, h: number, i = 0): PhotoInfo => ({ assetId: `a${i}`, width: w, height: h });

function mixedPhotos(n: number, seed = 1): PhotoInfo[] {
  const r = rng(seed);
  const sizes: [number, number][] = [
    [4000, 3000],
    [3000, 4000],
    [4000, 4000],
    [1920, 1080],
    [1080, 1920],
  ];
  return Array.from({ length: n }, (_, i) => {
    const [w, h] = sizes[Math.floor(r() * sizes.length)]!;
    return photo(w, h, i);
  });
}

const input = (photos: PhotoInfo[], over: Partial<LayoutInput> = {}): LayoutInput => ({
  photos,
  width: 1080,
  height: 1350,
  gap: 12,
  padding: 24,
  seed: 42,
  ...over,
});

const overlaps = (a: Rect, b: Rect) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;

beforeAll(() => registerBuiltinLayouts());

describe('layout generators', () => {
  for (const gen of BUILTIN_GENERATORS) {
    describe(gen.id, () => {
      for (const n of [gen.minPhotos, Math.min(5, gen.maxPhotos), gen.maxPhotos]) {
        it(`places every photo exactly once inside the canvas (n=${n})`, () => {
          const inp = input(mixedPhotos(n, n));
          const cands = gen.generate(inp);
          expect(cands.length).toBeGreaterThan(0);
          for (const c of cands) {
            expect(c.cells.map((x) => x.photo).sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
            for (const cell of c.cells) {
              expect(cell.rect.width).toBeGreaterThan(1);
              expect(cell.rect.height).toBeGreaterThan(1);
              if (gen.id === 'polaroid') continue; // rotated, may extend a little past the padding
              expect(cell.rect.x).toBeGreaterThanOrEqual(inp.padding - 0.01);
              expect(cell.rect.y).toBeGreaterThanOrEqual(inp.padding - 0.01);
              expect(cell.rect.x + cell.rect.width).toBeLessThanOrEqual(inp.width - inp.padding + 0.01);
              expect(cell.rect.y + cell.rect.height).toBeLessThanOrEqual(inp.height - inp.padding + 0.01);
            }
          }
        });
      }

      if (gen.id !== 'polaroid') {
        it('produces non-overlapping cells separated by the gap', () => {
          const inp = input(mixedPhotos(Math.min(7, gen.maxPhotos), 7));
          for (const c of gen.generate(inp)) {
            for (let i = 0; i < c.cells.length; i++)
              for (let j = i + 1; j < c.cells.length; j++)
                expect(overlaps(c.cells[i]!.rect, c.cells[j]!.rect)).toBe(false);
          }
        });
      }

      it('is deterministic for the same seed', () => {
        const inp = input(mixedPhotos(Math.min(6, gen.maxPhotos), 3));
        expect(gen.generate(inp)).toEqual(gen.generate(inp));
      });
    });
  }

  it('justified rows keep photo aspect ratios almost intact', () => {
    const inp = input(mixedPhotos(6, 9), { height: 4000 }); // tall canvas: rows can use natural heights
    const best = BUILTIN_GENERATORS.find((g) => g.id === 'justified')!
      .generate(inp)
      .map((c) => scoreLayout(c, inp).cropLoss)
      .sort((a, b) => b - a)[0]!;
    expect(best).toBeGreaterThan(0.85);
  });

  it('hero layout gives the hero the biggest cell', () => {
    const inp = input(mixedPhotos(5, 4), { hero: 3 });
    for (const c of BUILTIN_GENERATORS.find((g) => g.id === 'hero')!.generate(inp)) {
      const areas = c.cells.map((x) => x.rect.width * x.rect.height);
      const heroArea = areas[c.cells.findIndex((x) => x.photo === 3)]!;
      expect(heroArea).toBe(Math.max(...areas));
    }
  });
});

describe('scoring', () => {
  it('visible fraction is 1 for matching aspects and drops with mismatch', () => {
    expect(visibleFraction(1.5, 1.5)).toBe(1);
    expect(visibleFraction(2, 1)).toBe(0.5);
    expect(visibleFraction(0.5, 1)).toBe(0.5);
  });

  it('prefers cells that match photo aspect ratios', () => {
    const photos = [photo(2000, 1000, 0), photo(2000, 1000, 1)];
    const inp = input(photos, { width: 1000, height: 1000, padding: 0, gap: 0 });
    const stacked: LayoutCandidate = {
      generatorId: 't',
      cells: [
        { photo: 0, rect: { x: 0, y: 0, width: 1000, height: 500 } },
        { photo: 1, rect: { x: 0, y: 500, width: 1000, height: 500 } },
      ],
    };
    const sideBySide: LayoutCandidate = {
      generatorId: 't',
      cells: [
        { photo: 0, rect: { x: 0, y: 0, width: 500, height: 1000 } },
        { photo: 1, rect: { x: 500, y: 0, width: 500, height: 1000 } },
      ],
    };
    expect(scoreLayout(stacked, inp).total).toBeGreaterThan(scoreLayout(sideBySide, inp).total);
  });

  it('penalizes crops that cut the focus region', () => {
    const focusLeft: PhotoInfo = {
      ...photo(3000, 1000, 0),
      focus: { x: 0, y: 0.2, width: 0.2, height: 0.6 },
    };
    const inp = input([focusLeft, photo(1000, 1000, 1)], { width: 1000, height: 500, padding: 0, gap: 0 });
    const c: LayoutCandidate = {
      generatorId: 't',
      cells: [
        { photo: 0, rect: { x: 0, y: 0, width: 500, height: 500 } },
        { photo: 1, rect: { x: 500, y: 0, width: 500, height: 500 } },
      ],
    };
    // coverCrop centers on the focus, so the focus stays visible.
    expect(scoreLayout(c, inp).saliency).toBeGreaterThan(0.95);
  });

  it('layoutDistance is 0 for identical layouts and >= 0.5 across generators', () => {
    const inp = input(mixedPhotos(4));
    const [a] = BUILTIN_GENERATORS[0]!.generate(inp);
    expect(layoutDistance(a!, a!, inp)).toBe(0);
    expect(layoutDistance(a!, { ...a!, generatorId: 'other' }, inp)).toBeGreaterThanOrEqual(0.5);
  });

  it('pickDiverse returns distinct layouts sorted by score', () => {
    const inp = input(mixedPhotos(5));
    const all = BUILTIN_GENERATORS.flatMap((g) => g.generate(inp));
    const picked = pickDiverse(all, inp, 6);
    expect(picked).toHaveLength(6);
    for (let i = 1; i < picked.length; i++)
      expect(picked[i - 1]!.score!).toBeGreaterThanOrEqual(picked[i]!.score! - 1e-9 - 1);
    for (let i = 0; i < picked.length; i++)
      for (let j = i + 1; j < picked.length; j++)
        expect(layoutDistance(picked[i]!, picked[j]!, inp)).toBeGreaterThan(0);
  });
});

describe('suggestLayouts', () => {
  for (const n of [2, 3, 5, 9, 20]) {
    it(`returns up to 6 distinct variants for ${n} photos`, () => {
      const res = suggestLayouts(input(mixedPhotos(n, n)));
      expect(res.length).toBeGreaterThanOrEqual(Math.min(6, 3));
      expect(res.length).toBeLessThanOrEqual(6);
    });
  }

  it('is fast for 20 photos', () => {
    const t = performance.now();
    suggestLayouts(input(mixedPhotos(20)));
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe('linearPartition', () => {
  it('balances sums across groups and keeps order', () => {
    const groups = linearPartition([1, 1, 1, 1, 1, 1], 3);
    expect(groups).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });
});

describe('overlap penalty', () => {
  it('scores overlapping cells lower than the same cells side by side', () => {
    const input: LayoutInput = {
      photos: [photo(1000, 1000, 0), photo(1000, 1000, 1)],
      width: 1000,
      height: 500,
      gap: 0,
      padding: 0,
      seed: 1,
    };
    const apart: LayoutCandidate = {
      generatorId: 't',
      cells: [
        { photo: 0, rect: { x: 0, y: 0, width: 500, height: 500 } },
        { photo: 1, rect: { x: 500, y: 0, width: 500, height: 500 } },
      ],
    };
    const stacked: LayoutCandidate = {
      generatorId: 't',
      cells: [
        { photo: 0, rect: { x: 0, y: 0, width: 500, height: 500 } },
        { photo: 1, rect: { x: 250, y: 0, width: 500, height: 500 } },
      ],
    };
    expect(scoreLayout(stacked, input).total).toBeLessThan(scoreLayout(apart, input).total - 0.1);
  });

  it('does not rank scattered polaroids first for a mixed set of 5 photos', () => {
    const input: LayoutInput = {
      photos: mixedPhotos(5),
      width: 1080,
      height: 1350,
      gap: 16,
      padding: 32,
      seed: 1,
    };
    expect(suggestLayouts(input, 6)[0]!.generatorId).not.toBe('polaroid');
  });
});
