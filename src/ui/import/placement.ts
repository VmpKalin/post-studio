/** Pure placement rules for imported photos. Unit tested in placement.test.ts. */
import { fitContain } from '@/core/doc';
import type { Rect } from '@/core/types';

export interface Size {
  width: number;
  height: number;
}

/** Share of the artboard used when a photo is added on top of existing content. */
export const ON_TOP_FACTOR = 0.8;

export interface PlacementSlot {
  /** 'active' = the current artboard, 'new' = a new artboard of the same size inserted after it. */
  target: 'active' | 'new';
  /** Layer box in artboard px. */
  rect: Rect;
}

/** Contain-fit an image into `factor` of the artboard, centered. */
export function fitInArtboard(img: Size, ab: Size, factor = 1): Rect {
  const bw = ab.width * factor;
  const bh = ab.height * factor;
  return fitContain(img.width, img.height, {
    x: (ab.width - bw) / 2,
    y: (ab.height - bh) / 2,
    width: bw,
    height: bh,
  });
}

/**
 * - One photo: into the active artboard (full contain-fit when empty, 80% on top of existing content).
 * - Several photos: the first into the active artboard when it is empty, every other one into its own
 *   new artboard of the same size (carousel style).
 */
export function planImport(images: Size[], ab: Size, activeEmpty: boolean): PlacementSlot[] {
  if (images.length === 1) {
    return [{ target: 'active', rect: fitInArtboard(images[0]!, ab, activeEmpty ? 1 : ON_TOP_FACTOR) }];
  }
  return images.map((img, i) => ({
    target: i === 0 && activeEmpty ? 'active' : 'new',
    rect: fitInArtboard(img, ab, 1),
  }));
}

/** "Artboard 1" -> "Artboard 4" for n = 4; names without a number get one appended. */
export function nextArtboardName(activeName: string, n: number): string {
  const base = activeName.replace(/\s*\d+\s*$/, '').trim() || activeName.trim();
  return `${base} ${n}`;
}
