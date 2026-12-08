import { describe, expect, it } from 'vitest';
import type { Transform } from '@/core/types';
import { clampImage, cropResult, fitRatio, initCrop, resizeFrame, toCropLocal } from './cropMath';

const T = (o: Partial<Transform> = {}): Transform => ({
  x: 100,
  y: 100,
  width: 200,
  height: 100,
  rotation: 0,
  flipX: false,
  flipY: false,
  ...o,
});

describe('crop math', () => {
  it('round-trips an unchanged crop', () => {
    const l = { transform: T(), crop: { x: 0.25, y: 0, width: 0.5, height: 1 } };
    const r = initCrop(l);
    expect(r.image).toEqual({ x: -200, y: -50, width: 400, height: 100 });
    const out = cropResult(l.transform, r);
    expect(out.transform).toEqual(l.transform);
    expect(out.crop).toEqual(l.crop);
  });

  it('moves the box with the frame and rotation', () => {
    const start = T({ rotation: 90 });
    const r = initCrop({ transform: start, crop: { x: 0, y: 0, width: 1, height: 1 } });
    // Shrink the frame to its right half (local x 0..100).
    const out = cropResult(start, { frame: { x: 0, y: -50, width: 100, height: 100 }, image: r.image });
    expect(out.crop).toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    // Local +x points down on screen at 90deg: the new center is 50px below the old one (200,150).
    expect(out.transform.x + out.transform.width / 2).toBeCloseTo(200);
    expect(out.transform.y + out.transform.height / 2).toBeCloseTo(200);
  });

  it('mirrors local coordinates for flipped layers', () => {
    const start = T({ flipX: true });
    expect(toCropLocal({ x: 290, y: 150 }, start).x).toBeCloseTo(-90);
    const out = cropResult(start, {
      frame: { x: 0, y: -50, width: 100, height: 100 },
      image: { x: -100, y: -50, width: 200, height: 100 },
    });
    // Right half of the source is shown on the left when flipped.
    expect(out.transform.x).toBeCloseTo(100);
  });

  it('keeps the image covering the frame', () => {
    const frame = { x: 0, y: 0, width: 100, height: 100 };
    expect(clampImage({ x: 20, y: -500, width: 300, height: 300 }, frame)).toEqual({
      x: 0,
      y: -200,
      width: 300,
      height: 300,
    });
  });

  it('resizes the frame inside the image, optionally with a ratio', () => {
    const image = { x: -100, y: -100, width: 200, height: 200 };
    const start = { x: -50, y: -50, width: 100, height: 100 };
    expect(resizeFrame(start, 'e', { x: 500, y: 0 }, image, null)).toEqual({
      x: -50,
      y: -50,
      width: 150,
      height: 100,
    });
    const r = resizeFrame(start, 'se', { x: 40, y: 0 }, image, 1);
    expect(r.width).toBeCloseTo(140);
    expect(r.height).toBeCloseTo(140);
    expect(r.x).toBe(-50);
    // Ratio-locked growth is limited by the image.
    const big = resizeFrame(start, 'se', { x: 400, y: 400 }, image, 1);
    expect(big.width).toBeCloseTo(150);
    expect(big.height).toBeCloseTo(150);
  });

  it('fits a ratio inside the image', () => {
    const r = fitRatio(
      { x: 0, y: 0, width: 100, height: 100 },
      { x: -100, y: -50, width: 400, height: 200 },
      1,
    );
    expect(r.width).toBe(200);
    expect(r.height).toBe(200);
    expect(r.y).toBe(-50);
  });
});
