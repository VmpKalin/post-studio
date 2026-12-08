import { describe, expect, it } from 'vitest';
import type { Transform } from '@/core/types';
import {
  aabb,
  clipUnit,
  expandRect,
  iou,
  pointInBox,
  pxToUnit,
  sourceToCrop,
  unitToArtboard,
} from './geometry';

const frame = (patch: Partial<Transform> = {}): Transform => ({
  x: 100,
  y: 50,
  width: 400,
  height: 200,
  rotation: 0,
  flipX: false,
  flipY: false,
  ...patch,
});

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('unitToArtboard', () => {
  it('maps a normalized rect into an unrotated layer box', () => {
    const b = unitToArtboard(frame(), { x: 0.25, y: 0.5, width: 0.5, height: 0.25 });
    expect(b).toEqual({ x: 200, y: 150, width: 200, height: 50, rotation: 0 });
  });

  it('mirrors inside the box when the layer is flipped', () => {
    const b = unitToArtboard(frame({ flipX: true }), { x: 0, y: 0, width: 0.25, height: 0.5 });
    expect(b.x).toBe(400);
    expect(b.y).toBe(50);
    const v = unitToArtboard(frame({ flipY: true }), { x: 0, y: 0, width: 0.25, height: 0.5 });
    expect(v.y).toBe(150);
  });

  it('rotates about the layer center and keeps the layer rotation', () => {
    // Layer 400x200 at (100,50), center (300,150). Top-left quarter rotated 90 degrees clockwise.
    const b = unitToArtboard(frame({ rotation: 90 }), { x: 0, y: 0, width: 0.5, height: 0.5 });
    // Local center (-100,-50) -> rotated (50,-100) -> artboard (350,50).
    close(b.x + b.width / 2, 350);
    close(b.y + b.height / 2, 50);
    expect(b.width).toBe(200);
    expect(b.height).toBe(100);
    expect(b.rotation).toBe(90);
  });

  it('maps the full unit rect onto the layer transform itself', () => {
    const t = frame({ rotation: 33 });
    const b = unitToArtboard(t, { x: 0, y: 0, width: 1, height: 1 });
    close(b.x, t.x);
    close(b.y, t.y);
    expect(b.rotation).toBe(33);
  });
});

describe('helpers', () => {
  it('clips to the unit square and drops empty results', () => {
    expect(clipUnit({ x: -0.5, y: 0.5, width: 1, height: 1 })).toEqual({
      x: 0,
      y: 0.5,
      width: 0.5,
      height: 0.5,
    });
    expect(clipUnit({ x: 1.2, y: 0, width: 0.3, height: 0.3 })).toBeNull();
  });

  it('converts pixels and source coordinates into crop space', () => {
    expect(pxToUnit({ x: 50, y: 25, width: 100, height: 50 }, 200, 100)).toEqual({
      x: 0.25,
      y: 0.25,
      width: 0.5,
      height: 0.5,
    });
    const r = sourceToCrop(
      { x: 0.5, y: 0.5, width: 0.1, height: 0.1 },
      { x: 0.5, y: 0.25, width: 0.5, height: 0.5 },
    );
    expect(r).toEqual({ x: 0, y: 0.5, width: 0.2, height: 0.2 });
  });

  it('expands a rect around its center', () => {
    expect(expandRect({ x: 0.4, y: 0.4, width: 0.2, height: 0.2 }, 0.5, 0)).toEqual({
      x: 0.30000000000000004,
      y: 0.4,
      width: 0.4,
      height: 0.2,
    });
  });

  it('hit tests rotated boxes', () => {
    const b = { x: 0, y: 40, width: 100, height: 20, rotation: 90 };
    // Rotated 90 degrees about (50,50): now a vertical bar 20 wide, 100 tall.
    expect(pointInBox({ x: 50, y: 5 }, b)).toBe(true);
    expect(pointInBox({ x: 5, y: 50 }, b)).toBe(false);
    const r = aabb(b);
    close(r.width, 20);
    close(r.height, 100);
  });

  it('computes intersection over union', () => {
    expect(iou({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 0, width: 10, height: 10 })).toBeCloseTo(
      1 / 3,
    );
    expect(iou({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 0, width: 10, height: 10 })).toBe(0);
  });
});
