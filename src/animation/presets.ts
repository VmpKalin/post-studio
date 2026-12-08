/**
 * One-click animation presets. A preset turns params (duration, delay, easing and a few specific ones)
 * into plain keyframes; the params are kept in `anim.preset` so the UI can re-tune them later, and the
 * keyframes stay editable in the timeline.
 */
import type { Draft } from 'immer';
import { getArtboard } from '@/core/doc';
import type {
  Artboard,
  Easing,
  Id,
  Keyframe,
  Layer,
  LayerAnimation,
  PostDocument,
  Timeline,
} from '@/core/types';
import { isEasing } from './easing';
import { animatedProps, sample, type AnimProp } from './sample';
import { findNumber } from './textReveal';

export const DEFAULT_DURATION = 3000;
export const DEFAULT_FPS = 30;
export const MIN_DURATION = 500;
export const MAX_DURATION = 60_000;
export const FPS_OPTIONS = [12, 15, 24, 25, 30, 60] as const;
export const COLLAGE_ROLE = 'collage-cell';

export type PresetId =
  | 'fadeIn'
  | 'slideLeft'
  | 'slideRight'
  | 'slideTop'
  | 'slideBottom'
  | 'popIn'
  | 'kenBurns'
  | 'typewriter'
  | 'wordReveal'
  | 'counter'
  | 'highlightSweep'
  | 'collageStagger';

export interface PresetParams {
  duration: number;
  delay: number;
  easing: Easing;
  /** Slide distance in artboard px. */
  distance?: number;
  /** Fade while sliding. */
  fade?: boolean;
  /** Ken Burns end zoom (1.15 = 15 % closer). */
  zoom?: number;
  /** Collage: ms between cells, and this cell's index. */
  stagger?: number;
  index?: number;
}

export interface PresetDef {
  id: PresetId;
  /** i18n key under animation.presets. */
  labelKey: string;
  /** Shown in per-layer preset lists (collage stagger is applied from the artboard panel). */
  perLayer: boolean;
  appliesTo(l: Layer): boolean;
  defaults(l: Layer, ab: Artboard): PresetParams;
  build(l: Layer, ab: Artboard, p: PresetParams): Keyframe[];
}

const visual = (l: Layer) => l.type !== 'effect' && l.type !== 'mask';
const textOf = (l: Layer) => (l.type === 'text' ? l.text : '');
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function slide(id: PresetId, axis: 'x' | 'y', sign: 1 | -1): PresetDef {
  return {
    id,
    labelKey: `animation.presets.${id}`,
    perLayer: true,
    appliesTo: visual,
    defaults: (_l, ab) => ({
      duration: 700,
      delay: 0,
      easing: 'easeOut',
      distance: Math.round((axis === 'x' ? ab.width : ab.height) * 0.2),
      fade: true,
    }),
    build: (_l, _ab, p) => {
      const d = (p.distance ?? 200) * sign;
      const from: Keyframe = { t: p.delay, [axis === 'x' ? 'dx' : 'dy']: d };
      const to: Keyframe = { t: p.delay + p.duration, [axis === 'x' ? 'dx' : 'dy']: 0, easing: p.easing };
      if (p.fade !== false) {
        from.opacity = 0;
        to.opacity = 1;
      }
      return [from, to];
    },
  };
}

export const PRESETS: PresetDef[] = [
  {
    id: 'fadeIn',
    labelKey: 'animation.presets.fadeIn',
    perLayer: true,
    appliesTo: visual,
    defaults: () => ({ duration: 600, delay: 0, easing: 'easeOut' }),
    build: (_l, _ab, p) => [
      { t: p.delay, opacity: 0 },
      { t: p.delay + p.duration, opacity: 1, easing: p.easing },
    ],
  },
  slide('slideLeft', 'x', -1),
  slide('slideRight', 'x', 1),
  slide('slideTop', 'y', -1),
  slide('slideBottom', 'y', 1),
  {
    id: 'popIn',
    labelKey: 'animation.presets.popIn',
    perLayer: true,
    appliesTo: visual,
    defaults: () => ({ duration: 600, delay: 0, easing: 'backOut' }),
    build: (_l, _ab, p) => [
      { t: p.delay, scale: 0.6, opacity: 0 },
      { t: p.delay + p.duration, scale: 1, opacity: 1, easing: p.easing },
    ],
  },
  {
    id: 'kenBurns',
    labelKey: 'animation.presets.kenBurns',
    perLayer: true,
    appliesTo: (l) => l.type === 'image',
    defaults: (_l, ab) => ({
      duration: ab.timeline?.duration ?? 5000,
      delay: 0,
      easing: 'linear',
      zoom: 1.15,
    }),
    build: (_l, _ab, p) => [
      { t: p.delay, scale: 1 },
      { t: p.delay + p.duration, scale: p.zoom ?? 1.15, easing: p.easing },
    ],
  },
  {
    id: 'typewriter',
    labelKey: 'animation.presets.typewriter',
    perLayer: true,
    appliesTo: (l) => l.type === 'text',
    defaults: (l) => ({
      duration: clamp(Math.round(Array.from(textOf(l)).length * 45), 600, 4000),
      delay: 0,
      easing: 'linear',
    }),
    build: (_l, _ab, p) => [
      { t: p.delay, reveal: 0 },
      { t: p.delay + p.duration, reveal: 1, easing: p.easing },
    ],
  },
  {
    id: 'wordReveal',
    labelKey: 'animation.presets.wordReveal',
    perLayer: true,
    appliesTo: (l) => l.type === 'text',
    defaults: (l) => ({
      duration: clamp((textOf(l).match(/\S+/g)?.length ?? 1) * 220, 600, 5000),
      delay: 0,
      easing: 'linear',
    }),
    build: (_l, _ab, p) => [
      { t: p.delay, reveal: 0 },
      { t: p.delay + p.duration, reveal: 1, easing: p.easing },
    ],
  },
  {
    id: 'counter',
    labelKey: 'animation.presets.counter',
    perLayer: true,
    appliesTo: (l) => l.type === 'text' && findNumber(l.text) !== null,
    defaults: () => ({ duration: 1500, delay: 0, easing: 'easeOut' }),
    build: (_l, _ab, p) => [
      { t: p.delay, reveal: 0 },
      { t: p.delay + p.duration, reveal: 1, easing: p.easing },
    ],
  },
  {
    id: 'highlightSweep',
    labelKey: 'animation.presets.highlightSweep',
    perLayer: true,
    appliesTo: visual,
    defaults: () => ({ duration: 700, delay: 0, easing: 'easeInOut' }),
    build: (_l, _ab, p) => [
      { t: p.delay, sweep: 0 },
      { t: p.delay + p.duration, sweep: 1, easing: p.easing },
    ],
  },
  {
    id: 'collageStagger',
    labelKey: 'animation.presets.collageStagger',
    perLayer: false,
    appliesTo: (l) => l.role === COLLAGE_ROLE,
    defaults: () => ({ duration: 500, delay: 0, easing: 'easeOut', stagger: 180, index: 0 }),
    build: (_l, _ab, p) => {
      const start = p.delay + (p.index ?? 0) * (p.stagger ?? 180);
      return [
        { t: start, opacity: 0, scale: 0.85 },
        { t: start + p.duration, opacity: 1, scale: 1, easing: p.easing },
      ];
    },
  },
];

const byId = new Map(PRESETS.map((p) => [p.id, p]));

export function getPreset(id: string | undefined): PresetDef | undefined {
  return id ? byId.get(id as PresetId) : undefined;
}

export function presetsFor(l: Layer): PresetDef[] {
  return PRESETS.filter((p) => p.perLayer && p.appliesTo(l));
}

/** Read params stored in anim.preset, falling back to the preset defaults for missing or invalid values. */
export function presetParams(def: PresetDef, l: Layer, ab: Artboard): PresetParams {
  const d = def.defaults(l, ab);
  const raw = l.anim?.preset?.id === def.id ? (l.anim.preset.params ?? {}) : {};
  const num = (k: keyof PresetParams) =>
    typeof raw[k] === 'number' && Number.isFinite(raw[k]) ? (raw[k] as number) : undefined;
  return {
    ...d,
    duration: clamp(num('duration') ?? d.duration, 50, MAX_DURATION),
    delay: clamp(num('delay') ?? d.delay, 0, MAX_DURATION),
    easing: isEasing(raw.easing) ? raw.easing : d.easing,
    ...(d.distance !== undefined ? { distance: num('distance') ?? d.distance } : {}),
    ...(d.fade !== undefined ? { fade: typeof raw.fade === 'boolean' ? raw.fade : d.fade } : {}),
    ...(d.zoom !== undefined ? { zoom: clamp(num('zoom') ?? d.zoom, 0.5, 3) } : {}),
    ...(d.stagger !== undefined ? { stagger: clamp(num('stagger') ?? d.stagger, 0, 5000) } : {}),
    ...(d.index !== undefined ? { index: num('index') ?? d.index } : {}),
  };
}

export function buildAnimation(def: PresetDef, l: Layer, ab: Artboard, p: PresetParams): LayerAnimation {
  const params: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(p)) if (v !== undefined) params[k] = v as number | string | boolean;
  return { keyframes: def.build(l, ab, p), preset: { id: def.id, params } };
}

export function animationEnd(anim: LayerAnimation | undefined): number {
  return anim ? anim.keyframes.reduce((m, k) => Math.max(m, k.t), 0) : 0;
}

/** Default timeline of an artboard without one. */
export function defaultTimeline(): Timeline {
  return { duration: DEFAULT_DURATION, fps: DEFAULT_FPS, loop: true };
}

export function timelineOf(ab: Artboard | undefined): Timeline {
  return ab?.timeline ?? defaultTimeline();
}

/** Create the artboard timeline if missing and make it long enough for an animation ending at `end` ms. */
export function ensureTimeline(ab: Draft<Artboard>, end: number): void {
  const need = Math.min(MAX_DURATION, Math.ceil((end + 300) / 100) * 100);
  if (!ab.timeline) ab.timeline = { ...defaultTimeline(), duration: Math.max(DEFAULT_DURATION, need) };
  else if (ab.timeline.duration < end) ab.timeline.duration = need;
}

/** Apply a preset to one layer inside an apply() recipe. Returns false when it does not apply. */
export function applyPreset(
  d: Draft<PostDocument>,
  layerId: Id,
  presetId: PresetId,
  override: Partial<PresetParams> = {},
): boolean {
  const l = d.layers[layerId] as Layer | undefined;
  const def = getPreset(presetId);
  if (!l || !def || !def.appliesTo(l)) return false;
  const ab = getArtboard(d as PostDocument, l.artboardId) as Draft<Artboard> | undefined;
  if (!ab) return false;
  const params = { ...presetParams(def, l, ab as Artboard), ...override };
  const anim = buildAnimation(def, l, ab as Artboard, params);
  (d.layers[layerId] as Layer).anim = anim;
  ensureTimeline(ab, animationEnd(anim));
  return true;
}

/** Collage cells of an artboard in reading order (rows top to bottom, then left to right). */
export function collageCells(doc: PostDocument, artboardId: Id): Layer[] {
  const cells = Object.values(doc.layers).filter(
    (l) => l.artboardId === artboardId && l.role === COLLAGE_ROLE,
  );
  const rowTol = Math.max(8, ...cells.map((c) => c.transform.height * 0.25));
  return cells.sort((a, b) => {
    const ay = a.transform.y;
    const by = b.transform.y;
    if (Math.abs(ay - by) > rowTol) return ay - by;
    return a.transform.x - b.transform.x || ay - by;
  });
}

/** Collage cells appear one by one. Returns the number of cells animated. */
export function applyCollageStagger(
  d: Draft<PostDocument>,
  artboardId: Id,
  override: Partial<PresetParams> = {},
): number {
  const cells = collageCells(d as PostDocument, artboardId);
  cells.forEach((c, index) => applyPreset(d, c.id, 'collageStagger', { ...override, index }));
  return cells.length;
}

export function removeAnimation(d: Draft<PostDocument>, layerId: Id): void {
  const l = d.layers[layerId];
  if (l) delete l.anim;
}

/* ---------- Keyframe edits (timeline) ---------- */

/** Keyframes of an animation in time order; the timeline works with these indices. */
export function orderedKeyframes(anim: LayerAnimation): Keyframe[] {
  return anim.keyframes
    .map((k, i) => ({ k, i }))
    .sort((a, b) => a.k.t - b.k.t || a.i - b.i)
    .map((x) => x.k);
}

/** Sort the stored keyframes in place (draft) and return the new index of `kf`. */
function resort(anim: Draft<LayerAnimation>, kf: Draft<Keyframe>): number {
  anim.keyframes.sort((a, b) => a.t - b.t);
  return anim.keyframes.indexOf(kf);
}

/** Move keyframe `index` (in time order) to time t. Returns its new index. */
export function moveKeyframe(
  anim: Draft<LayerAnimation>,
  index: number,
  t: number,
  maxT = MAX_DURATION,
): number {
  anim.keyframes.sort((a, b) => a.t - b.t);
  const kf = anim.keyframes[index];
  if (!kf) return index;
  kf.t = Math.round(clamp(t, 0, maxT));
  return resort(anim, kf);
}

export function deleteKeyframe(d: Draft<PostDocument>, layerId: Id, index: number): void {
  const l = d.layers[layerId];
  if (!l?.anim) return;
  l.anim.keyframes.sort((a, b) => a.t - b.t);
  l.anim.keyframes.splice(index, 1);
  if (l.anim.keyframes.length === 0) delete l.anim;
}

/** Add a keyframe at time t holding the current animated values. Returns its index in time order. */
export function addKeyframeAt(d: Draft<PostDocument>, layerId: Id, t: number): number {
  const l = d.layers[layerId];
  if (!l) return -1;
  const time = Math.round(clamp(t, 0, MAX_DURATION));
  const anim = l.anim as LayerAnimation | undefined;
  const v = sample(anim, time);
  const props = animatedProps(anim);
  const kf: Keyframe = { t: time };
  for (const p of props.length ? props : (['opacity'] as AnimProp[])) kf[p] = Math.round(v[p] * 1000) / 1000;
  const existing = l.anim?.keyframes.findIndex((k) => k.t === time) ?? -1;
  if (!l.anim) l.anim = { keyframes: [kf] };
  else if (existing >= 0) Object.assign(l.anim.keyframes[existing]!, kf);
  else l.anim.keyframes.push(kf);
  l.anim.keyframes.sort((a, b) => a.t - b.t);
  return l.anim.keyframes.findIndex((k) => k.t === time);
}

/** Set (or clear with undefined) one value of keyframe `index` (time order). */
export function setKeyframeValue(
  d: Draft<PostDocument>,
  layerId: Id,
  index: number,
  prop: AnimProp,
  value: number | undefined,
): void {
  const anim = d.layers[layerId]?.anim;
  if (!anim) return;
  anim.keyframes.sort((a, b) => a.t - b.t);
  const kf = anim.keyframes[index];
  if (!kf) return;
  if (value === undefined || !Number.isFinite(value)) delete kf[prop];
  else kf[prop] = value;
}

export function setKeyframeEasing(d: Draft<PostDocument>, layerId: Id, index: number, easing: Easing): void {
  const anim = d.layers[layerId]?.anim;
  if (!anim) return;
  anim.keyframes.sort((a, b) => a.t - b.t);
  const kf = anim.keyframes[index];
  if (kf) kf.easing = easing;
}
