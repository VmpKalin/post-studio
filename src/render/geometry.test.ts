import { describe, expect, it } from 'vitest';
import {
  IDENTITY,
  applyMat,
  arrowHead,
  boxAabb,
  clampRadius,
  layerMatrix,
  linearGradientLine,
  matScale,
  multiply,
  pixelRect,
  roundedRectPath,
  tracePoints,
  type PathSink,
} from './geometry';
import type { Mat } from './types';

class Recorder implements PathSink {
  ops: (string | number)[][] = [];
  moveTo(x: number, y: number) {
    this.ops.push(['M', x, y]);
  }
  lineTo(x: number, y: number) {
    this.ops.push(['L', x, y]);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
    this.ops.push(['A', x1, y1, x2, y2, r]);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.ops.push(['Q', cx, cy, x, y]);
  }
  ellipse(x: number, y: number, rx: number, ry: number) {
    this.ops.push(['E', x, y, rx, ry]);
  }
  closePath() {
    this.ops.push(['Z']);
  }
}

const t = (
  p: Partial<{
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    flipX: boolean;
    flipY: boolean;
  }>,
) => ({
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  rotation: 0,
  flipX: false,
  flipY: false,
  ...p,
});

describe('matrices', () => {
  it('maps the local box to the transform rect', () => {
    const m = layerMatrix(IDENTITY, t({ x: 5, y: 7, width: 20, height: 10 }));
    expect(applyMat(m, 0, 0)).toEqual({ x: 5, y: 7 });
    expect(applyMat(m, 20, 10)).toEqual({ x: 25, y: 17 });
  });

  it('rotates about the center', () => {
    const m = layerMatrix(IDENTITY, t({ width: 20, height: 10, rotation: 90 }));
    const c = applyMat(m, 10, 5);
    expect(c.x).toBeCloseTo(10);
    expect(c.y).toBeCloseTo(5);
    const p = applyMat(m, 0, 0);
    expect(p.x).toBeCloseTo(15);
    expect(p.y).toBeCloseTo(-5);
  });

  it('flips inside the box', () => {
    const m = layerMatrix(IDENTITY, t({ x: 10, width: 20, flipX: true }));
    expect(applyMat(m, 0, 0).x).toBeCloseTo(30);
    expect(applyMat(m, 20, 0).x).toBeCloseTo(10);
  });

  it('composes with a base scale', () => {
    const base: Mat = [2, 0, 0, 2, 100, 0];
    const m = layerMatrix(base, t({ x: 1, y: 1 }));
    expect(applyMat(m, 0, 0)).toEqual({ x: 102, y: 2 });
    expect(matScale(m)).toBeCloseTo(2);
    expect(multiply(IDENTITY, base)).toEqual(base);
  });

  it('computes device bounds and integer pixel rects', () => {
    const m = layerMatrix(IDENTITY, t({ width: 10, height: 10, rotation: 45 }));
    const b = boxAabb(m, 10, 10);
    expect(b.width).toBeCloseTo(Math.SQRT2 * 10);
    expect(pixelRect({ x: -3.5, y: 2.2, width: 10, height: 100 }, 5, 50)).toEqual({
      x: 0,
      y: 2,
      width: 5,
      height: 48,
    });
    expect(pixelRect({ x: 10, y: 0, width: 5, height: 5 }, 5, 5)).toBeNull();
  });
});

describe('rounded rect', () => {
  it('clamps the radius to half the shorter side', () => {
    expect(clampRadius(50, 40, 100)).toBe(20);
    expect(clampRadius(-5, 40, 100)).toBe(0);
  });

  it('emits a plain rect for radius 0', () => {
    const r = new Recorder();
    roundedRectPath(r, 0, 0, 10, 5, 0);
    expect(r.ops).toEqual([['M', 0, 0], ['L', 10, 0], ['L', 10, 5], ['L', 0, 5], ['Z']]);
  });

  it('emits four corner arcs', () => {
    const r = new Recorder();
    roundedRectPath(r, 0, 0, 10, 10, 20);
    expect(r.ops[0]).toEqual(['M', 5, 0]);
    expect(r.ops.filter((o) => o[0] === 'A')).toHaveLength(4);
    expect(r.ops.filter((o) => o[0] === 'A').every((o) => o[5] === 5)).toBe(true);
  });
});

describe('smooth paths', () => {
  it('uses midpoints for open smooth paths', () => {
    const r = new Recorder();
    tracePoints(
      r,
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      true,
      false,
    );
    expect(r.ops).toEqual([
      ['M', 0, 0],
      ['Q', 10, 0, 10, 5],
      ['L', 10, 10],
    ]);
  });

  it('closes smooth paths through midpoints', () => {
    const r = new Recorder();
    tracePoints(
      r,
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      true,
      true,
    );
    expect(r.ops[0]).toEqual(['M', 5, 5]);
    expect(r.ops.filter((o) => o[0] === 'Q')).toHaveLength(3);
    expect(r.ops.at(-1)).toEqual(['Z']);
  });
});

describe('arrow heads', () => {
  it('sizes from stroke width and points along the segment', () => {
    const g = arrowHead({ x: 100, y: 0 }, { x: 0, y: 0 }, 6);
    expect(g.length).toBeCloseTo(21);
    expect(g.base).toEqual({ x: 79, y: 0 });
    expect(g.left.x).toBeCloseTo(79);
    expect(Math.abs(g.left.y)).toBeCloseTo(g.halfWidth);
    expect(g.left.y).toBeCloseTo(-g.right.y);
  });

  it('has a minimum size and respects maxLength', () => {
    expect(arrowHead({ x: 10, y: 0 }, { x: 0, y: 0 }, 1).length).toBe(10);
    expect(arrowHead({ x: 10, y: 0 }, { x: 0, y: 0 }, 10, 4).length).toBe(4);
  });

  it('handles degenerate segments', () => {
    const g = arrowHead({ x: 5, y: 5 }, { x: 5, y: 5 }, 2);
    expect(Number.isFinite(g.left.x)).toBe(true);
  });
});

describe('linear gradient line', () => {
  it('0 degrees spans left to right', () => {
    const l = linearGradientLine(0, 200, 100);
    expect(l.x0).toBeCloseTo(0);
    expect(l.x1).toBeCloseTo(200);
    expect(l.y0).toBeCloseTo(50);
  });

  it('90 degrees spans top to bottom', () => {
    const l = linearGradientLine(90, 200, 100);
    expect(l.y0).toBeCloseTo(0);
    expect(l.y1).toBeCloseTo(100);
  });

  it('diagonal reaches the corners', () => {
    const l = linearGradientLine(45, 100, 100);
    // Projection of corner (100,100) onto the direction equals the end point projection.
    const d = Math.SQRT1_2;
    expect((l.x1 - 50) * d + (l.y1 - 50) * d).toBeCloseTo((100 - 50) * d * 2);
  });
});
