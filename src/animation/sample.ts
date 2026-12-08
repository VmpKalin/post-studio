/**
 * Keyframe sampling. Values are relative to the static layer (see Keyframe in core/types.ts).
 *
 * Semantics:
 * - Keyframes are evaluated in time order (input order does not matter).
 * - A keyframe that omits a property holds the previous keyframe's value for it (the first keyframe
 *   falls back to the identity value). So `{t:0, opacity:0}, {t:500, dx:0}, {t:1000, opacity:1}` keeps
 *   opacity at 0 until 500 ms and fades in between 500 and 1000 ms.
 * - Before the first keyframe the first keyframe's values hold; after the last, the last ones hold.
 * - The easing of the segment a -> b is b.easing (linear when missing).
 */
import type { Keyframe, LayerAnimation } from '@/core/types';
import { ease } from './easing';

export const ANIM_PROPS = ['dx', 'dy', 'scale', 'rotation', 'opacity', 'reveal', 'sweep'] as const;
export type AnimProp = (typeof ANIM_PROPS)[number];

export type AnimValues = Record<AnimProp, number>;

export const IDENTITY: Readonly<AnimValues> = Object.freeze({
  dx: 0,
  dy: 0,
  scale: 1,
  rotation: 0,
  opacity: 1,
  reveal: 1,
  sweep: 1,
});

export function sortKeyframes(kfs: readonly Keyframe[]): Keyframe[] {
  return kfs
    .map((k, i) => ({ k, i }))
    .sort((a, b) => a.k.t - b.k.t || a.i - b.i)
    .map((x) => x.k);
}

/** Keyframes in time order with every property filled (held from the previous keyframe). */
export function resolveKeyframes(
  kfs: readonly Keyframe[],
): (AnimValues & { t: number; easing?: Keyframe['easing'] })[] {
  let prev: AnimValues = { ...IDENTITY };
  return sortKeyframes(kfs).map((k) => {
    const v = { ...prev };
    for (const p of ANIM_PROPS) {
      const x = k[p];
      if (typeof x === 'number' && Number.isFinite(x)) v[p] = x;
    }
    prev = v;
    return { ...v, t: k.t, easing: k.easing };
  });
}

/** Animated values of a layer at time t (ms). Identity when there is no animation. */
export function sample(anim: LayerAnimation | undefined, t: number): AnimValues {
  const kfs = anim?.keyframes;
  if (!kfs || kfs.length === 0) return { ...IDENTITY };
  const r = resolveKeyframes(kfs);
  const first = r[0]!;
  const last = r[r.length - 1]!;
  const pick = (k: AnimValues): AnimValues => {
    const out = { ...IDENTITY };
    for (const p of ANIM_PROPS) out[p] = k[p];
    return out;
  };
  if (!(t > first.t)) return pick(first);
  if (t >= last.t) return pick(last);
  let i = 1;
  while (i < r.length && r[i]!.t < t) i++;
  const a = r[i - 1]!;
  const b = r[i]!;
  const span = b.t - a.t;
  const x = span > 0 ? ease(b.easing, (t - a.t) / span) : 1;
  const out = { ...IDENTITY };
  for (const p of ANIM_PROPS) out[p] = a[p] + (b[p] - a[p]) * x;
  return out;
}

const EPS = 1e-6;

export function isIdentityValues(v: AnimValues): boolean {
  return ANIM_PROPS.every((p) => Math.abs(v[p] - IDENTITY[p]) < EPS);
}

export function hasKeyframes(anim: LayerAnimation | undefined): anim is LayerAnimation {
  return !!anim && anim.keyframes.length > 0;
}

/** Time of the last keyframe (0 when none). */
export function animEnd(anim: LayerAnimation | undefined): number {
  if (!anim) return 0;
  return anim.keyframes.reduce((m, k) => Math.max(m, k.t), 0);
}

/** Properties that any keyframe of the animation sets. */
export function animatedProps(anim: LayerAnimation | undefined): AnimProp[] {
  if (!anim) return [];
  return ANIM_PROPS.filter((p) => anim.keyframes.some((k) => typeof k[p] === 'number'));
}
