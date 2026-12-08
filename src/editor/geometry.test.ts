import { describe, expect, it } from 'vitest';
import type { Transform } from '@/core/types';
import { createShapeLayer, createImageLayer } from '@/core/doc';
import {
  constrainAngle,
  constrainRect,
  handleCursor,
  handlePosition,
  hitHandle,
  mapTransformBetweenBoxes,
  pointInTransform,
  pointsToBox,
  resizeTransform,
  rotateAngle,
  shapePointsToArtboard,
} from './geometry';
import { hitLayerGeometry } from './hitTest';

const T = (x: number, y: number, width: number, height: number, rotation = 0): Transform => ({
  x,
  y,
  width,
  height,
  rotation,
  flipX: false,
  flipY: false,
});

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('rotated hit test', () => {
  it('tests axis aligned boxes', () => {
    const t = T(0, 0, 100, 50);
    expect(pointInTransform({ x: 50, y: 25 }, t)).toBe(true);
    expect(pointInTransform({ x: 101, y: 25 }, t)).toBe(false);
    expect(pointInTransform({ x: 101, y: 25 }, t, 2)).toBe(true);
  });

  it('tests rotated boxes', () => {
    // 200x20 bar centered at (100, 10), rotated 90deg -> vertical bar from y=-90 to y=110 at x 90..110.
    const t = T(0, 0, 200, 20, 90);
    expect(pointInTransform({ x: 100, y: 100 }, t)).toBe(true);
    expect(pointInTransform({ x: 100, y: -80 }, t)).toBe(true);
    // The unrotated extent is no longer inside.
    expect(pointInTransform({ x: 190, y: 10 }, t)).toBe(false);
  });

  it('hits lines by distance to the polyline', () => {
    const l = createShapeLayer(
      'ab',
      'line',
      { x: 0, y: 0, width: 100, height: 100 },
      {
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      },
    );
    l.stroke.width = 4;
    expect(hitLayerGeometry(l, { x: 50, y: 50 }, 6)).toBe(true);
    expect(hitLayerGeometry(l, { x: 55, y: 50 }, 6)).toBe(true); // ~3.5px away
    expect(hitLayerGeometry(l, { x: 90, y: 10 }, 6)).toBe(false); // inside the box but far from the line
  });

  it('hits unfilled rects only near the stroke', () => {
    const r = createShapeLayer('ab', 'rect', { x: 0, y: 0, width: 200, height: 200 });
    expect(hitLayerGeometry(r, { x: 100, y: 100 }, 4)).toBe(false);
    expect(hitLayerGeometry(r, { x: 1, y: 100 }, 4)).toBe(true);
    r.fill = { type: 'solid', color: '#000' };
    expect(hitLayerGeometry(r, { x: 100, y: 100 }, 4)).toBe(true);
  });

  it('hits images by their rotated box', () => {
    const img = createImageLayer('ab', 'a1', { x: 0, y: 0, width: 100, height: 100 });
    img.transform.rotation = 45;
    expect(hitLayerGeometry(img, { x: 50, y: -15 }, 0)).toBe(true); // top vertex of the diamond
    expect(hitLayerGeometry(img, { x: 2, y: 2 }, 0)).toBe(false); // old corner is outside
  });

  it('maps normalized points with rotation and flip', () => {
    const t = { ...T(0, 0, 100, 100), flipX: true };
    const [a, b] = shapePointsToArtboard(t, [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]);
    close(a!.x, 100);
    close(a!.y, 0);
    close(b!.x, 0);
    close(b!.y, 100);
  });
});

describe('handles', () => {
  it('positions handles on a rotated box', () => {
    const t = T(0, 0, 100, 50, 90);
    const e = handlePosition(t, 'e');
    close(e.x, 50);
    close(e.y, 75);
  });

  it('finds handles with a screen-space tolerance', () => {
    const t = T(0, 0, 100, 100);
    expect(hitHandle({ x: 101, y: 99 }, t, 1)).toBe('se');
    expect(hitHandle({ x: 50, y: 0 }, t, 1)).toBe('n');
    expect(hitHandle({ x: 50, y: 50 }, t, 1)).toBeNull();
    // Rotate handle sits 26 screen px above the top edge: at zoom 2 that is 13 artboard px.
    expect(hitHandle({ x: 50, y: -13 }, t, 2, { rotate: true })).toBe('rotate');
    // Small boxes hide side handles.
    expect(hitHandle({ x: 5, y: 0 }, T(0, 0, 10, 10), 1)).toBe('nw');
  });

  it('rotates cursors with the box', () => {
    expect(handleCursor('e', 0)).toBe('ew-resize');
    expect(handleCursor('e', 90)).toBe('ns-resize');
    expect(handleCursor('se', 0)).toBe('nwse-resize');
    expect(handleCursor('ne', 0)).toBe('nesw-resize');
  });
});

describe('resizeTransform', () => {
  it('moves the dragged corner and keeps the opposite one', () => {
    const r = resizeTransform(T(10, 10, 100, 50), 'se', { x: 110, y: 60 }, { x: 130, y: 80 });
    expect(r).toMatchObject({ x: 10, y: 10, width: 120, height: 70 });
    const l = resizeTransform(T(10, 10, 100, 50), 'nw', { x: 10, y: 10 }, { x: 0, y: 20 });
    expect(l).toMatchObject({ x: 0, y: 20, width: 110, height: 40 });
  });

  it('keeps aspect ratio', () => {
    const r = resizeTransform(
      T(0, 0, 100, 50),
      'se',
      { x: 100, y: 50 },
      { x: 200, y: 60 },
      { keepAspect: true },
    );
    close(r.width, 200);
    close(r.height, 100);
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    // Side handle with aspect: grows the other axis around the center.
    const s = resizeTransform(
      T(0, 0, 100, 50),
      'e',
      { x: 100, y: 25 },
      { x: 200, y: 25 },
      { keepAspect: true },
    );
    close(s.width, 200);
    close(s.height, 100);
    close(s.y, -25);
  });

  it('resizes from center', () => {
    const r = resizeTransform(
      T(0, 0, 100, 100),
      'e',
      { x: 100, y: 50 },
      { x: 110, y: 50 },
      { fromCenter: true },
    );
    close(r.x, -10);
    close(r.width, 120);
    close(r.height, 100);
  });

  it('works in the rotated frame', () => {
    // Box rotated 90deg: its local +x axis points down on screen.
    const start = T(0, 0, 100, 20, 90);
    const r = resizeTransform(start, 'e', { x: 50, y: 60 }, { x: 50, y: 80 });
    close(r.width, 120);
    close(r.height, 20);
    // Center moved down by 10 (half of the growth along screen y).
    close(r.x + r.width / 2, 50);
    close(r.y + r.height / 2, 20);
    expect(r.rotation).toBe(90);
  });

  it('clamps to a minimum size', () => {
    const r = resizeTransform(
      T(0, 0, 100, 100),
      'se',
      { x: 100, y: 100 },
      { x: -500, y: -500 },
      { minSize: 4 },
    );
    expect(r.width).toBe(4);
    expect(r.height).toBe(4);
    expect(r.x).toBe(0);
  });
});

describe('rotate and helpers', () => {
  it('computes rotation and snaps to 15 degrees', () => {
    const c = { x: 0, y: 0 };
    close(rotateAngle(c, { x: 10, y: 0 }, { x: 0, y: 10 }, 0), 90);
    expect(rotateAngle(c, { x: 10, y: 0 }, { x: 10, y: 2.2 }, 0, true)).toBe(15);
    expect(rotateAngle(c, { x: 10, y: 0 }, { x: -10, y: -0.01 }, 30)).toBeLessThan(-149);
  });

  it('maps child transforms between boxes', () => {
    const t = mapTransformBetweenBoxes(
      T(50, 50, 50, 50),
      { x: 0, y: 0, width: 100, height: 100 },
      {
        x: 0,
        y: 0,
        width: 200,
        height: 100,
      },
    );
    expect(t).toMatchObject({ x: 100, y: 50, width: 100, height: 50 });
    const r = mapTransformBetweenBoxes(
      T(0, 0, 100, 10, 90),
      { x: 0, y: 0, width: 100, height: 100 },
      {
        x: 0,
        y: 0,
        width: 200,
        height: 100,
      },
    );
    close(r.width, 100); // along screen y, unchanged
    close(r.height, 20); // along screen x, doubled
  });

  it('normalizes points into a box', () => {
    const { rect, points } = pointsToBox([
      { x: 10, y: 20 },
      { x: 110, y: 20 },
    ]);
    expect(rect).toMatchObject({ x: 10, y: 19.5, width: 100, height: 1 });
    expect(points[1]).toEqual({ x: 1, y: 0.5 });
  });

  it('constrains drag rects and angles', () => {
    expect(constrainRect({ x: 0, y: 0 }, { x: 10, y: -4 }, { square: true })).toEqual({
      x: 0,
      y: -10,
      width: 10,
      height: 10,
    });
    expect(constrainRect({ x: 0, y: 0 }, { x: 10, y: 5 }, { fromCenter: true })).toEqual({
      x: -10,
      y: -5,
      width: 20,
      height: 10,
    });
    const p = constrainAngle({ x: 0, y: 0 }, { x: 10, y: 1 });
    close(p.y, 0);
    close(p.x, Math.hypot(10, 1));
  });
});
