import { describe, expect, it } from 'vitest';
import { pixelateImageData } from './pixelate';
import type { ImageDataLike } from './types';

function gradient(w: number, h: number): ImageDataLike {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([x * 10, y * 10, 100, 255], (y * w + x) * 4);
  return { data, width: w, height: h };
}

const px = (a: ImageDataLike, x: number, y: number) =>
  Array.from(a.data.slice((y * a.width + x) * 4, (y * a.width + x) * 4 + 4));

describe('pixelate', () => {
  it('block 1 is identity', () => {
    const a = gradient(4, 4);
    const before = a.data.slice();
    pixelateImageData(a, 1);
    expect(a.data).toEqual(before);
  });

  it('fills each block with its average', () => {
    const a = gradient(4, 4);
    pixelateImageData(a, 2);
    // Block (0..1, 0..1): x 0,10 -> 5 ; y 0,10 -> 5
    expect(px(a, 0, 0)).toEqual([5, 5, 100, 255]);
    expect(px(a, 1, 1)).toEqual([5, 5, 100, 255]);
    // Block (2..3, 2..3): x 20,30 -> 25 ; y 25
    expect(px(a, 3, 3)).toEqual([25, 25, 100, 255]);
  });

  it('averages partial blocks at the border', () => {
    const a = gradient(3, 1);
    pixelateImageData(a, 2);
    expect(px(a, 2, 0)).toEqual([20, 0, 100, 255]);
  });

  it('anchors the grid at the origin offset', () => {
    const a = gradient(4, 1);
    pixelateImageData(a, 2, 1, 0);
    // Grid lines at x = -1, 1, 3: blocks [0], [1,2], [3]
    expect(px(a, 0, 0)[0]).toBe(0);
    expect(px(a, 1, 0)[0]).toBe(15);
    expect(px(a, 2, 0)[0]).toBe(15);
    expect(px(a, 3, 0)[0]).toBe(30);
  });

  it('weights colors by alpha', () => {
    const a: ImageDataLike = {
      data: new Uint8ClampedArray([255, 0, 0, 0, 0, 0, 255, 255]),
      width: 2,
      height: 1,
    };
    pixelateImageData(a, 2);
    expect(px(a, 0, 0)).toEqual([0, 0, 255, 128]);
  });
});
