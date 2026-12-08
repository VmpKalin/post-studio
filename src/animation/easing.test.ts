import { describe, expect, it } from 'vitest';
import { ease, EASINGS, isEasing } from './easing';

describe('ease', () => {
  it('maps 0 -> 0 and 1 -> 1 for every easing', () => {
    for (const e of EASINGS) {
      expect(ease(e, 0)).toBe(0);
      expect(ease(e, 1)).toBe(1);
    }
  });

  it('clamps progress outside 0..1', () => {
    expect(ease('easeOut', -2)).toBe(0);
    expect(ease('easeIn', 5)).toBe(1);
  });

  it('linear is identity and missing easing is linear', () => {
    expect(ease('linear', 0.3)).toBeCloseTo(0.3);
    expect(ease(undefined, 0.7)).toBeCloseTo(0.7);
  });

  it('easeIn is slow first, easeOut fast first, easeInOut symmetric', () => {
    expect(ease('easeIn', 0.5)).toBeCloseTo(0.125);
    expect(ease('easeOut', 0.5)).toBeCloseTo(0.875);
    expect(ease('easeInOut', 0.5)).toBeCloseTo(0.5);
    expect(ease('easeInOut', 0.25) + ease('easeInOut', 0.75)).toBeCloseTo(1);
  });

  it('is monotonic for the cubic easings', () => {
    for (const e of ['easeIn', 'easeOut', 'easeInOut'] as const) {
      let prev = 0;
      for (let i = 1; i <= 100; i++) {
        const v = ease(e, i / 100);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it('backOut overshoots above 1 before settling', () => {
    const max = Math.max(...Array.from({ length: 99 }, (_, i) => ease('backOut', (i + 1) / 100)));
    expect(max).toBeGreaterThan(1.05);
  });

  it('bounceOut stays within 0..1 and bounces (not monotonic)', () => {
    const vals = Array.from({ length: 101 }, (_, i) => ease('bounceOut', i / 100));
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...vals)).toBeLessThanOrEqual(1 + 1e-9);
    expect(vals.some((v, i) => i > 0 && v < vals[i - 1]!)).toBe(true);
  });

  it('isEasing validates names', () => {
    expect(isEasing('backOut')).toBe(true);
    expect(isEasing('spring')).toBe(false);
    expect(isEasing(3)).toBe(false);
  });
});
