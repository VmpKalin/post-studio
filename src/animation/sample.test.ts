import { describe, expect, it } from 'vitest';
import type { LayerAnimation } from '@/core/types';
import { animatedProps, animEnd, IDENTITY, isIdentityValues, resolveKeyframes, sample } from './sample';

const anim = (keyframes: LayerAnimation['keyframes']): LayerAnimation => ({ keyframes });

describe('sample', () => {
  it('returns identity without animation or keyframes', () => {
    expect(sample(undefined, 100)).toEqual(IDENTITY);
    expect(sample(anim([]), 100)).toEqual(IDENTITY);
    expect(isIdentityValues(sample(undefined, 0))).toBe(true);
  });

  it('clamps: holds the first keyframe before it and the last after it', () => {
    const a = anim([
      { t: 200, opacity: 0 },
      { t: 600, opacity: 1 },
    ]);
    expect(sample(a, 0).opacity).toBe(0);
    expect(sample(a, 200).opacity).toBe(0);
    expect(sample(a, 600).opacity).toBe(1);
    expect(sample(a, 10_000).opacity).toBe(1);
  });

  it('interpolates linearly by default', () => {
    const a = anim([
      { t: 0, dx: -100 },
      { t: 1000, dx: 100 },
    ]);
    expect(sample(a, 250).dx).toBeCloseTo(-50);
    expect(sample(a, 500).dx).toBeCloseTo(0);
  });

  it('uses the easing of the keyframe that ends the segment, per segment', () => {
    const a = anim([
      { t: 0, scale: 0 },
      { t: 1000, scale: 1, easing: 'easeIn' },
      { t: 2000, scale: 2, easing: 'easeOut' },
    ]);
    expect(sample(a, 500).scale).toBeCloseTo(0.125);
    expect(sample(a, 1500).scale).toBeCloseTo(1.875);
  });

  it('missing props hold the previous keyframe value (identity before any)', () => {
    const a = anim([
      { t: 0, opacity: 0 },
      { t: 500, dx: 10 },
      { t: 1000, opacity: 1, dx: 10 },
    ]);
    // opacity holds 0 until 500, then fades to 1 by 1000.
    expect(sample(a, 250).opacity).toBe(0);
    expect(sample(a, 750).opacity).toBeCloseTo(0.5);
    // dx starts from identity 0 and reaches 10 at 500, then holds.
    expect(sample(a, 250).dx).toBeCloseTo(5);
    expect(sample(a, 800).dx).toBeCloseTo(10);
    const r = resolveKeyframes(a.keyframes);
    expect(r[1]!.opacity).toBe(0);
    expect(r[0]!.dx).toBe(0);
  });

  it('sorts keyframes by time regardless of input order', () => {
    const a = anim([
      { t: 1000, opacity: 1 },
      { t: 0, opacity: 0 },
    ]);
    expect(sample(a, 500).opacity).toBeCloseTo(0.5);
  });

  it('handles keyframes at the same time without dividing by zero', () => {
    const a = anim([
      { t: 0, opacity: 0 },
      { t: 500, opacity: 0.2 },
      { t: 500, opacity: 1 },
    ]);
    expect(sample(a, 500).opacity).toBe(1);
    expect(Number.isFinite(sample(a, 499).opacity)).toBe(true);
  });

  it('reports end time and animated props', () => {
    const a = anim([
      { t: 100, reveal: 0 },
      { t: 900, reveal: 1, opacity: 1 },
    ]);
    expect(animEnd(a)).toBe(900);
    expect(animatedProps(a)).toEqual(['opacity', 'reveal']);
  });
});
