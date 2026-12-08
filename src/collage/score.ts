/**
 * Collage scoring. Higher is better, range roughly 0..1.
 *
 * Components:
 * - cropLoss:   how much of each photo is cut when cover-fitting it into its cell (area weighted)
 * - aspectFit:  how close cell aspect ratios are to photo aspect ratios (log distance)
 * - balance:    visual balance (center of mass of cell areas near the canvas center, no tiny cells)
 * - saliency:   share of each photo's important region (focus) that stays visible after cropping
 * - coverage:   share of the canvas covered by cells (penalizes very loose layouts)
 * Overlapping cells (scattered layouts) lose cropLoss and saliency in proportion to the hidden area.
 * - heroFit:    the suggested hero photo gets one of the biggest cells
 */
import type { LayoutCandidate, LayoutInput } from '@/plugins/registry';
import type { Rect } from '@/core/types';
import { coverCrop } from '@/core/doc';

export interface ScoreBreakdown {
  total: number;
  cropLoss: number;
  aspectFit: number;
  balance: number;
  saliency: number;
  coverage: number;
  heroFit: number;
}

export const WEIGHTS = {
  cropLoss: 0.3,
  aspectFit: 0.1,
  balance: 0.2,
  saliency: 0.2,
  coverage: 0.15,
  heroFit: 0.05,
};

function intersectArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Fraction of a photo's area that remains visible when cover-fitted into a cell. */
export function visibleFraction(photoAspect: number, cellAspect: number): number {
  return photoAspect > cellAspect ? cellAspect / photoAspect : photoAspect / cellAspect;
}

export function scoreLayout(c: LayoutCandidate, input: LayoutInput): ScoreBreakdown {
  const W = input.width;
  const H = input.height;
  const cells = c.cells;
  const areas = cells.map((cell) => cell.rect.width * cell.rect.height);
  const totalArea = areas.reduce((a, b) => a + b, 0) || 1;

  let crop = 0;
  let fit = 0;
  let sal = 0;
  cells.forEach((cell, i) => {
    const p = input.photos[cell.photo]!;
    const pa = p.width / p.height;
    const ca = cell.rect.width / Math.max(1e-6, cell.rect.height);
    const wgt = areas[i]! / totalArea;
    crop += wgt * visibleFraction(pa, ca);
    fit += wgt * Math.exp(-Math.abs(Math.log(pa / ca)) * 1.5);
    if (p.focus) {
      const focusCenter = { x: p.focus.x + p.focus.width / 2, y: p.focus.y + p.focus.height / 2 };
      const crp = coverCrop(p.width, p.height, cell.rect.width, cell.rect.height, focusCenter);
      const fa = p.focus.width * p.focus.height || 1e-6;
      sal += wgt * Math.min(1, intersectArea(crp, p.focus) / fa);
    } else {
      sal += wgt;
    }
  });

  // Balance: area-weighted centroid distance from center (normalized), plus smallest-cell penalty.
  let cx = 0;
  let cy = 0;
  cells.forEach((cell, i) => {
    cx += (cell.rect.x + cell.rect.width / 2) * areas[i]!;
    cy += (cell.rect.y + cell.rect.height / 2) * areas[i]!;
  });
  cx /= totalArea;
  cy /= totalArea;
  const off = Math.hypot((cx - W / 2) / W, (cy - H / 2) / H) / 0.5;
  const mean = totalArea / cells.length;
  const minRatio = Math.min(...areas) / mean; // 1 = all equal
  const balance = Math.max(0, 1 - off) * 0.6 + Math.min(1, minRatio / 0.35) * 0.4;

  // Overlap (scattered layouts): hidden area is lost photo content and does not cover the canvas.
  let overlap = 0;
  for (let i = 0; i < cells.length; i++)
    for (let j = i + 1; j < cells.length; j++) overlap += intersectArea(cells[i]!.rect, cells[j]!.rect);
  const hidden = Math.min(1, overlap / totalArea);
  crop *= 1 - hidden;
  sal *= 1 - hidden * 0.5;

  // Coverage: union area approximated by the sum minus pairwise overlaps.
  // Normalized so a typical padded grid (about 85 percent) scores 1, and squared so empty space costs more.
  const coverage = Math.min(1, Math.max(0, totalArea - overlap) / (W * H) / 0.85) ** 2;

  let heroFit = 1;
  if (input.hero !== undefined) {
    const heroIdx = cells.findIndex((cell) => cell.photo === input.hero);
    if (heroIdx >= 0) {
      const rank = [...areas].sort((a, b) => b - a).indexOf(areas[heroIdx]!);
      heroFit = rank === 0 ? 1 : rank === 1 ? 0.6 : 0.2;
    }
  }

  const total =
    WEIGHTS.cropLoss * crop +
    WEIGHTS.aspectFit * fit +
    WEIGHTS.balance * balance +
    WEIGHTS.saliency * sal +
    WEIGHTS.coverage * coverage +
    WEIGHTS.heroFit * heroFit;
  return { total, cropLoss: crop, aspectFit: fit, balance, saliency: sal, coverage, heroFit };
}

/**
 * Difference between two layouts in 0..1: mean distance between the rects of matching photos,
 * normalized by canvas size. Different generators count as at least 0.5 apart.
 */
export function layoutDistance(a: LayoutCandidate, b: LayoutCandidate, input: LayoutInput): number {
  const byPhotoB = new Map(b.cells.map((c) => [c.photo, c.rect]));
  let d = 0;
  for (const cell of a.cells) {
    const r = byPhotoB.get(cell.photo);
    if (!r) {
      d += 1;
      continue;
    }
    const dx = (Math.abs(cell.rect.x - r.x) + Math.abs(cell.rect.width - r.width)) / input.width;
    const dy = (Math.abs(cell.rect.y - r.y) + Math.abs(cell.rect.height - r.height)) / input.height;
    d += Math.min(1, (dx + dy) / 2);
  }
  const mean = d / Math.max(1, a.cells.length);
  return a.generatorId === b.generatorId ? mean : Math.max(0.5, mean);
}

/** Pick the top `count` candidates by score that are all at least `minDistance` apart. */
export function pickDiverse(
  candidates: LayoutCandidate[],
  input: LayoutInput,
  count = 6,
  minDistance = 0.08,
): LayoutCandidate[] {
  const scored = candidates
    .map((c) => ({ ...c, score: scoreLayout(c, input).total }))
    .sort((x, y) => (y.score ?? 0) - (x.score ?? 0));
  const picked: LayoutCandidate[] = [];
  for (const c of scored) {
    if (picked.length >= count) break;
    if (picked.every((p) => layoutDistance(c, p, input) >= minDistance)) picked.push(c);
  }
  // Prefer variety of generators: if fewer than count, relax the distance.
  if (picked.length < count) {
    for (const c of scored) {
      if (picked.length >= count) break;
      if (!picked.includes(c) && picked.every((p) => layoutDistance(c, p, input) > 0.001)) picked.push(c);
    }
  }
  return picked;
}
