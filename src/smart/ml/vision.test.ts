import { describe, expect, it } from 'vitest';
import { clampFace, faceTiles, mergeFaces, ModelConsentError, type FaceBox } from './vision';

describe('faceTiles', () => {
  it('starts with the whole image and covers it with overlapping squares', () => {
    const tiles = faceTiles(2048, 1536);
    expect(tiles[0]).toEqual({ x: 0, y: 0, width: 2048, height: 1536 });
    const squares = tiles.slice(1);
    expect(squares.length).toBeGreaterThan(2);
    for (const t of squares) {
      expect(t.width).toBe(t.height);
      expect(t.x + t.width).toBeLessThanOrEqual(2048);
      expect(t.y + t.height).toBeLessThanOrEqual(1536);
    }
    // Every pixel column and row is covered by some tile.
    expect(Math.max(...squares.map((t) => t.x + t.width))).toBe(2048);
    expect(Math.max(...squares.map((t) => t.y + t.height))).toBe(1536);
  });

  it('uses only the whole frame for small images', () => {
    expect(faceTiles(200, 150)).toHaveLength(1);
  });
});

describe('mergeFaces', () => {
  const f = (x: number, y: number, s: number, score: number): FaceBox => ({
    x,
    y,
    width: s,
    height: s,
    score,
  });

  it('keeps the best of overlapping detections from different tiles', () => {
    const out = mergeFaces([f(0.1, 0.1, 0.2, 0.7), f(0.11, 0.1, 0.2, 0.9), f(0.6, 0.6, 0.1, 0.8)]);
    expect(out).toHaveLength(2);
    expect(out[0]!.score).toBe(0.9);
  });

  it('drops a partial face inside a full one', () => {
    const out = mergeFaces([
      f(0.1, 0.1, 0.3, 0.9),
      { x: 0.1, y: 0.1, width: 0.15, height: 0.3, score: 0.65 },
    ]);
    expect(out).toHaveLength(1);
  });

  it('keeps separate faces of a group photo', () => {
    expect(mergeFaces([f(0.1, 0.4, 0.08, 0.8), f(0.3, 0.4, 0.08, 0.8), f(0.5, 0.4, 0.08, 0.8)])).toHaveLength(
      3,
    );
  });
});

describe('clampFace / errors', () => {
  it('clamps to the image', () => {
    expect(clampFace({ x: -0.1, y: 0.9, width: 0.3, height: 0.3, score: 1 })).toEqual({
      x: 0,
      y: 0.9,
      width: 0.19999999999999998,
      height: 0.09999999999999998,
      score: 1,
    });
    expect(clampFace({ x: 1.1, y: 0, width: 0.1, height: 0.1, score: 1 })).toBeNull();
  });

  it('names the consent error', () => {
    expect(new ModelConsentError('x')).toBeInstanceOf(Error);
    expect(new ModelConsentError('x').name).toBe('ModelConsentError');
  });
});
