/**
 * Pixelate: every block of `block` x `block` pixels becomes its average color (alpha weighted).
 * The grid is anchored at (originX, originY) in image pixels so the pattern stays stable when the
 * sampled region is clipped or padded.
 */
import type { ImageDataLike } from './types';

export function pixelateImageData(img: ImageDataLike, block: number, originX = 0, originY = 0): void {
  const size = Math.max(1, Math.round(block));
  if (size === 1) return;
  const { width: w, height: h } = img;
  const d = img.data;
  // First grid line at or before 0.
  const startX = originX - Math.ceil(originX / size) * size;
  const startY = originY - Math.ceil(originY / size) * size;
  for (let by = startY; by < h; by += size) {
    const y0 = Math.max(0, by);
    const y1 = Math.min(h, by + size);
    if (y1 <= y0) continue;
    for (let bx = startX; bx < w; bx += size) {
      const x0 = Math.max(0, bx);
      const x1 = Math.min(w, bx + size);
      if (x1 <= x0) continue;
      let sr = 0,
        sg = 0,
        sb = 0,
        sa = 0;
      for (let y = y0; y < y1; y++) {
        let i = (y * w + x0) * 4;
        for (let x = x0; x < x1; x++, i += 4) {
          const a = d[i + 3]!;
          sr += d[i]! * a;
          sg += d[i + 1]! * a;
          sb += d[i + 2]! * a;
          sa += a;
        }
      }
      const n = (x1 - x0) * (y1 - y0);
      const r = sa > 0 ? sr / sa : 0;
      const g = sa > 0 ? sg / sa : 0;
      const b = sa > 0 ? sb / sa : 0;
      const a = sa / n;
      for (let y = y0; y < y1; y++) {
        let i = (y * w + x0) * 4;
        for (let x = x0; x < x1; x++, i += 4) {
          d[i] = r;
          d[i + 1] = g;
          d[i + 2] = b;
          d[i + 3] = a;
        }
      }
    }
  }
}
