import { describe, expect, it } from 'vitest';
import { envelopePoints, gainAt } from './envelope';

const track = { volume: 0.8, fadeIn: 1000, fadeOut: 2000, offset: 0 };

describe('music envelope', () => {
  it('fades in, holds the volume, fades out', () => {
    expect(gainAt(0, 10_000, track)).toBe(0);
    expect(gainAt(500, 10_000, track)).toBeCloseTo(0.4);
    expect(gainAt(5000, 10_000, track)).toBeCloseTo(0.8);
    expect(gainAt(9000, 10_000, track)).toBeCloseTo(0.4);
    expect(gainAt(10_000, 10_000, track)).toBe(0);
    expect(gainAt(-1, 10_000, track)).toBe(0);
  });

  it('overlapping fades never exceed either ramp', () => {
    expect(gainAt(1000, 2000, track)).toBeCloseTo(0.4);
  });

  it('no fades = constant volume', () => {
    const flat = { ...track, fadeIn: 0, fadeOut: 0 };
    expect(gainAt(0, 1000, flat)).toBeCloseTo(0.8);
    expect(gainAt(1000, 1000, flat)).toBeCloseTo(0.8);
  });

  it('automation points cover start, fade ends and the end', () => {
    expect(envelopePoints(10_000, track)).toEqual([
      [0, 0],
      [1000, 0.8],
      [8000, 0.8],
      [10_000, 0],
    ]);
  });
});
