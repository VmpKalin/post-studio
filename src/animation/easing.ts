/** Easing curves for keyframe segments. All map 0..1 to 0..1 with f(0) = 0 and f(1) = 1 (backOut overshoots in between). */
import type { Easing } from '@/core/types';

export const EASINGS: readonly Easing[] = [
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'backOut',
  'bounceOut',
];

const BACK = 1.70158;

function bounceOut(x: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) {
    const y = x - 1.5 / d;
    return n * y * y + 0.75;
  }
  if (x < 2.5 / d) {
    const y = x - 2.25 / d;
    return n * y * y + 0.9375;
  }
  const y = x - 2.625 / d;
  return n * y * y + 0.984375;
}

/** Eased progress for x in 0..1 (clamped). Unknown or missing easing = linear. */
export function ease(easing: Easing | undefined, x: number): number {
  const p = x <= 0 ? 0 : x >= 1 ? 1 : x;
  if (p === 0 || p === 1) return p;
  switch (easing) {
    case 'easeIn':
      return p * p * p;
    case 'easeOut':
      return 1 - (1 - p) ** 3;
    case 'easeInOut':
      return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    case 'backOut': {
      const y = p - 1;
      return 1 + (BACK + 1) * y * y * y + BACK * y * y;
    }
    case 'bounceOut':
      return bounceOut(p);
    default:
      return p;
  }
}

export function isEasing(v: unknown): v is Easing {
  return typeof v === 'string' && (EASINGS as readonly string[]).includes(v);
}
