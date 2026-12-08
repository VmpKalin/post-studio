import { describe, expect, it } from 'vitest';
import { dedupePoints, simplifyPoints } from './simplify';

describe('simplifyPoints (Ramer-Douglas-Peucker)', () => {
  it('returns short inputs unchanged', () => {
    expect(simplifyPoints([], 1)).toEqual([]);
    expect(simplifyPoints([{ x: 1, y: 2 }], 1)).toEqual([{ x: 1, y: 2 }]);
  });

  it('collapses a straight line to its endpoints', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i * 2 }));
    expect(simplifyPoints(pts, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 49, y: 98 },
    ]);
  });

  it('keeps corners', () => {
    const pts = [
      ...Array.from({ length: 10 }, (_, i) => ({ x: i, y: 0 })),
      ...Array.from({ length: 10 }, (_, i) => ({ x: 10, y: i })),
    ];
    const out = simplifyPoints(pts, 0.5);
    expect(out).toHaveLength(3);
    expect(out[1]).toEqual({ x: 10, y: 0 });
  });

  it('drops noise below epsilon', () => {
    const pts = Array.from({ length: 100 }, (_, i) => ({ x: i, y: i % 2 ? 0.3 : -0.3 }));
    expect(simplifyPoints(pts, 1)).toHaveLength(2);
    expect(simplifyPoints(pts, 0.1).length).toBeGreaterThan(50);
  });

  it('handles very long strokes without recursion', () => {
    const pts = Array.from({ length: 50000 }, (_, i) => ({ x: i, y: Math.sin(i / 50) * 100 }));
    const out = simplifyPoints(pts, 1);
    expect(out.length).toBeGreaterThan(10);
    expect(out.length).toBeLessThan(5000);
  });
});

describe('dedupePoints', () => {
  it('drops close points but keeps the last one', () => {
    const out = dedupePoints(
      [
        { x: 0, y: 0 },
        { x: 0.2, y: 0 },
        { x: 3, y: 0 },
        { x: 3.1, y: 0 },
      ],
      1,
    );
    expect(out).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3.1, y: 0 },
    ]);
  });
});
