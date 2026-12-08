import type { LayoutCandidate, LayoutCell, LayoutInput } from '@/plugins/registry';
import type { Rect } from '@/core/types';

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Inner content box after outer padding. */
export function contentBox(input: LayoutInput): Rect {
  const p = input.padding;
  return { x: p, y: p, width: Math.max(1, input.width - 2 * p), height: Math.max(1, input.height - 2 * p) };
}

export function aspect(input: LayoutInput, i: number): number {
  const p = input.photos[i]!;
  return p.width / p.height;
}

/** Split a length into n parts separated by gaps, proportional to weights. */
export function splitLength(total: number, weights: number[], gap: number): number[] {
  const free = total - gap * (weights.length - 1);
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => (free * w) / sum);
}

/** Lay out rows of photo indices; each row gets a height share, cells in a row get width by aspect. */
export function rowsToCells(
  box: Rect,
  rows: number[][],
  rowWeights: number[],
  gap: number,
  aspects: (i: number) => number,
  equalWidths = false,
): LayoutCell[] {
  const heights = splitLength(box.height, rowWeights, gap);
  const cells: LayoutCell[] = [];
  let y = box.y;
  rows.forEach((row, r) => {
    const h = heights[r]!;
    const widths = splitLength(
      box.width,
      row.map((i) => (equalWidths ? 1 : aspects(i))),
      gap,
    );
    let x = box.x;
    row.forEach((photo, c) => {
      const w = widths[c]!;
      cells.push({ photo, rect: { x, y, width: w, height: h } });
      x += w + gap;
    });
    y += h + gap;
  });
  return cells;
}

/** Same as rowsToCells but for columns. */
export function colsToCells(
  box: Rect,
  cols: number[][],
  colWeights: number[],
  gap: number,
  aspects: (i: number) => number,
  equalHeights = false,
): LayoutCell[] {
  const widths = splitLength(box.width, colWeights, gap);
  const cells: LayoutCell[] = [];
  let x = box.x;
  cols.forEach((col, c) => {
    const w = widths[c]!;
    const heights = splitLength(
      box.height,
      col.map((i) => (equalHeights ? 1 : 1 / aspects(i))),
      gap,
    );
    let y = box.y;
    col.forEach((photo, r) => {
      const h = heights[r]!;
      cells.push({ photo, rect: { x, y, width: w, height: h } });
      y += h + gap;
    });
    x += w + gap;
  });
  return cells;
}

export function candidate(
  generatorId: string,
  cells: LayoutCell[],
  variant: string,
): LayoutCandidate & { variant: string } {
  return { generatorId, cells, variant };
}

/** Partition a sequence of indices into k contiguous groups minimizing deviation of group weight sums. */
export function linearPartition(weights: number[], k: number): number[][] {
  const n = weights.length;
  k = Math.max(1, Math.min(k, n));
  // DP: cost = max group sum (classic painter's partition) with tie-break on squared deviation.
  const prefix = [0];
  for (const w of weights) prefix.push(prefix[prefix.length - 1]! + w);
  const target = prefix[n]! / k;
  const cost: number[][] = Array.from({ length: n + 1 }, () => Array<number>(k + 1).fill(Infinity));
  const cut: number[][] = Array.from({ length: n + 1 }, () => Array<number>(k + 1).fill(0));
  cost[0]![0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= Math.min(k, i); j++) {
      for (let m = j - 1; m < i; m++) {
        const s = prefix[i]! - prefix[m]!;
        const c = cost[m]![j - 1]! + (s - target) ** 2;
        if (c < cost[i]![j]!) {
          cost[i]![j] = c;
          cut[i]![j] = m;
        }
      }
    }
  }
  const groups: number[][] = [];
  let i = n;
  for (let j = k; j >= 1; j--) {
    const m = cut[i]![j]!;
    groups.unshift(Array.from({ length: i - m }, (_, t) => m + t));
    i = m;
  }
  return groups;
}
