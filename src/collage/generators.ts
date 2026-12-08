/**
 * Built-in collage layout generators. Each returns several candidate layouts for the target box.
 * Cells are in artboard px; the photo is cover-cropped into its cell (smart crop decides the focus).
 */
import type { LayoutCandidate, LayoutCell, LayoutGenerator, LayoutInput } from '@/plugins/registry';
import type { Rect } from '@/core/types';
import {
  aspect,
  colsToCells,
  contentBox,
  linearPartition,
  rng,
  rowsToCells,
  shuffle,
  splitLength,
} from './util';

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/* ---------- Uniform grid ---------- */

export const gridGenerator: LayoutGenerator = {
  id: 'grid',
  labelKey: 'collage.layouts.grid',
  minPhotos: 2,
  maxPhotos: 20,
  generate(input) {
    const n = input.photos.length;
    const box = contentBox(input);
    const out: LayoutCandidate[] = [];
    const tried = new Set<number>();
    const ideal = Math.sqrt((n * box.width) / box.height);
    for (const cols of [
      Math.floor(ideal),
      Math.ceil(ideal),
      Math.round(ideal) + 1,
      Math.max(1, Math.round(ideal) - 1),
    ]) {
      if (cols < 1 || cols > n || tried.has(cols)) continue;
      tried.add(cols);
      const rows: number[][] = [];
      for (let i = 0; i < n; i += cols) rows.push(range(Math.min(cols, n - i)).map((k) => i + k));
      // Last row cells stretch to fill the width (equal widths per row).
      out.push({
        generatorId: 'grid',
        cells: rowsToCells(
          box,
          rows,
          rows.map(() => 1),
          input.gap,
          () => 1,
          true,
        ),
      });
    }
    return out;
  },
};

/* ---------- Justified rows (Google Photos / Flickr style) ---------- */

export const justifiedGenerator: LayoutGenerator = {
  id: 'justified',
  labelKey: 'collage.layouts.justified',
  minPhotos: 2,
  maxPhotos: 20,
  generate(input) {
    const n = input.photos.length;
    const box = contentBox(input);
    const out: LayoutCandidate[] = [];
    const a = (i: number) => aspect(input, i);
    // A row of photos fitted to the full width has height = width / sum(aspects).
    // Try several row counts; rows are contiguous groups balanced by aspect sum.
    const maxRows = Math.min(n, 6);
    for (let k = 1; k <= maxRows; k++) {
      const groups = linearPartition(range(n).map(a), k);
      const naturalHeights = groups.map((g) => box.width / g.reduce((s, i) => s + a(i), 0));
      const cells = rowsToCells(box, groups, naturalHeights, input.gap, a);
      out.push({ generatorId: 'justified', cells });
    }
    return out;
  },
};

/* ---------- Hero + thumbnails ---------- */

export const heroGenerator: LayoutGenerator = {
  id: 'hero',
  labelKey: 'collage.layouts.hero',
  minPhotos: 2,
  maxPhotos: 12,
  generate(input) {
    const n = input.photos.length;
    const box = contentBox(input);
    const hero = input.hero ?? 0;
    const rest = range(n).filter((i) => i !== hero);
    const out: LayoutCandidate[] = [];
    const landscape = box.width >= box.height;
    const sides: ('left' | 'top' | 'right' | 'bottom')[] = landscape
      ? ['left', 'right', 'top']
      : ['top', 'left', 'bottom'];
    for (const side of sides) {
      for (const frac of [0.62, 0.7]) {
        const g = input.gap;
        const vertical = side === 'left' || side === 'right';
        const heroSize = (vertical ? box.width : box.height) * frac;
        let heroRect: Rect;
        let restRect: Rect;
        if (side === 'left') {
          heroRect = { x: box.x, y: box.y, width: heroSize - g / 2, height: box.height };
          restRect = {
            x: box.x + heroSize + g / 2,
            y: box.y,
            width: box.width - heroSize - g / 2,
            height: box.height,
          };
        } else if (side === 'right') {
          restRect = { x: box.x, y: box.y, width: box.width - heroSize - g / 2, height: box.height };
          heroRect = {
            x: box.x + box.width - heroSize + g / 2,
            y: box.y,
            width: heroSize - g / 2,
            height: box.height,
          };
        } else if (side === 'top') {
          heroRect = { x: box.x, y: box.y, width: box.width, height: heroSize - g / 2 };
          restRect = {
            x: box.x,
            y: box.y + heroSize + g / 2,
            width: box.width,
            height: box.height - heroSize - g / 2,
          };
        } else {
          restRect = { x: box.x, y: box.y, width: box.width, height: box.height - heroSize - g / 2 };
          heroRect = {
            x: box.x,
            y: box.y + box.height - heroSize + g / 2,
            width: box.width,
            height: heroSize - g / 2,
          };
        }
        const cells: LayoutCell[] = [{ photo: hero, rect: heroRect }];
        // Thumbnails: one strip, or two strips when there are many.
        const strips = rest.length > 4 ? 2 : 1;
        const groups = linearPartition(
          rest.map(() => 1),
          strips,
        ).map((g) => g.map((i) => rest[i]!));
        if (vertical)
          cells.push(
            ...colsToCells(
              restRect,
              groups,
              groups.map(() => 1),
              g,
              () => 1,
              true,
            ),
          );
        else
          cells.push(
            ...rowsToCells(
              restRect,
              groups,
              groups.map(() => 1),
              g,
              () => 1,
              true,
            ),
          );
        out.push({ generatorId: 'hero', cells });
      }
    }
    return out;
  },
};

/* ---------- Mosaic via recursive binary space partition ---------- */

function bsp(box: Rect, photos: number[], input: LayoutInput, rand: () => number, out: LayoutCell[]): void {
  if (photos.length === 1) {
    out.push({ photo: photos[0]!, rect: box });
    return;
  }
  const g = input.gap;
  // Split the list; pick a split index near the middle with some randomness.
  const mid = photos.length / 2;
  const jitter = photos.length > 3 ? Math.round((rand() - 0.5) * 2) : 0;
  const k = Math.max(1, Math.min(photos.length - 1, Math.round(mid + jitter)));
  const left = photos.slice(0, k);
  const right = photos.slice(k);
  // Orientation: cut across the longer side; when nearly square, randomize.
  const ratio = box.width / box.height;
  const vertical = ratio > 1.15 ? true : ratio < 0.87 ? false : rand() < 0.5;
  // Weight each side by the area its photos "want": for a vertical cut, a group of
  // photos stacked vertically wants width proportional to the harmonic aspect.
  const want = (grp: number[]) => {
    if (vertical)
      return grp.length === 1
        ? aspect(input, grp[0]!)
        : grp.reduce((s, i) => s + aspect(input, i), 0) / grp.length;
    return grp.length === 1
      ? 1 / aspect(input, grp[0]!)
      : grp.reduce((s, i) => s + 1 / aspect(input, i), 0) / grp.length;
  };
  let wl = want(left) * Math.sqrt(left.length);
  let wr = want(right) * Math.sqrt(right.length);
  const frac = Math.min(0.75, Math.max(0.25, wl / (wl + wr)));
  wl = frac;
  wr = 1 - frac;
  if (vertical) {
    const [w1, w2] = splitLength(box.width, [wl, wr], g) as [number, number];
    bsp({ x: box.x, y: box.y, width: w1, height: box.height }, left, input, rand, out);
    bsp({ x: box.x + w1 + g, y: box.y, width: w2, height: box.height }, right, input, rand, out);
  } else {
    const [h1, h2] = splitLength(box.height, [wl, wr], g) as [number, number];
    bsp({ x: box.x, y: box.y, width: box.width, height: h1 }, left, input, rand, out);
    bsp({ x: box.x, y: box.y + h1 + g, width: box.width, height: h2 }, right, input, rand, out);
  }
}

export const mosaicGenerator: LayoutGenerator = {
  id: 'mosaic',
  labelKey: 'collage.layouts.mosaic',
  minPhotos: 2,
  maxPhotos: 20,
  generate(input) {
    const n = input.photos.length;
    const out: LayoutCandidate[] = [];
    for (let v = 0; v < 6; v++) {
      const rand = rng(input.seed * 31 + v * 7919 + 1);
      const order = v === 0 ? range(n) : shuffle(range(n), rand);
      const cells: LayoutCell[] = [];
      bsp(contentBox(input), order, input, rand, cells);
      out.push({ generatorId: 'mosaic', cells });
    }
    return out;
  },
};

/* ---------- Masonry columns ---------- */

export const masonryGenerator: LayoutGenerator = {
  id: 'masonry',
  labelKey: 'collage.layouts.masonry',
  minPhotos: 3,
  maxPhotos: 20,
  generate(input) {
    const n = input.photos.length;
    const box = contentBox(input);
    const out: LayoutCandidate[] = [];
    for (const k of [2, 3, 4]) {
      if (k >= n) continue;
      // Greedy: put each photo into the currently shortest column (heights at unit width).
      const cols: number[][] = Array.from({ length: k }, () => []);
      const heights = Array<number>(k).fill(0);
      for (let i = 0; i < n; i++) {
        let best = 0;
        for (let c = 1; c < k; c++) if (heights[c]! < heights[best]!) best = c;
        cols[best]!.push(i);
        heights[best]! += 1 / aspect(input, i);
      }
      out.push({
        generatorId: 'masonry',
        cells: colsToCells(
          box,
          cols,
          cols.map(() => 1),
          input.gap,
          (i) => aspect(input, i),
        ),
      });
    }
    return out;
  },
};

/* ---------- Scattered polaroids ---------- */

export const polaroidGenerator: LayoutGenerator = {
  id: 'polaroid',
  labelKey: 'collage.layouts.polaroid',
  minPhotos: 2,
  maxPhotos: 9,
  generate(input) {
    const n = input.photos.length;
    const box = contentBox(input);
    const out: LayoutCandidate[] = [];
    for (let v = 0; v < 2; v++) {
      const rand = rng(input.seed * 17 + v * 101 + 3);
      const cols = Math.ceil(Math.sqrt((n * box.width) / box.height));
      const rows = Math.ceil(n / cols);
      const cw = box.width / cols;
      const ch = box.height / rows;
      const cells: LayoutCell[] = [];
      for (let i = 0; i < n; i++) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const inRow = r === rows - 1 ? n - r * cols : cols;
        const rowOffset = ((cols - inRow) * cw) / 2;
        const size = Math.min(cw, ch) * (1.12 + rand() * 0.1);
        const a = aspect(input, i);
        const w = a >= 1 ? size : size * a;
        const h = a >= 1 ? size / a : size;
        const cx = box.x + rowOffset + c * cw + cw / 2 + (rand() - 0.5) * cw * 0.18;
        const cy = box.y + r * ch + ch / 2 + (rand() - 0.5) * ch * 0.18;
        cells.push({
          photo: i,
          rect: { x: cx - w / 2, y: cy - h / 2, width: w, height: h },
          rotation: (rand() - 0.5) * 14,
        });
      }
      out.push({ generatorId: 'polaroid', cells });
    }
    return out;
  },
};

/* ---------- Filmstrip / before-after ---------- */

export const filmstripGenerator: LayoutGenerator = {
  id: 'filmstrip',
  labelKey: 'collage.layouts.filmstrip',
  minPhotos: 2,
  maxPhotos: 6,
  generate(input) {
    const n = input.photos.length;
    const box = contentBox(input);
    const ids = range(n);
    return [
      { generatorId: 'filmstrip', cells: rowsToCells(box, [ids], [1], input.gap, () => 1, true) },
      { generatorId: 'filmstrip', cells: colsToCells(box, [ids], [1], input.gap, () => 1, true) },
    ];
  },
};

export const BUILTIN_GENERATORS: LayoutGenerator[] = [
  gridGenerator,
  justifiedGenerator,
  heroGenerator,
  mosaicGenerator,
  masonryGenerator,
  polaroidGenerator,
  filmstripGenerator,
];
