/**
 * Carousel auto-slide: one video made of all artboards in sequence, each playing its own animation,
 * joined by a horizontal slide transition. Handled at preview / export level (no document data):
 * `carouselPlan` lays out the slots, `carouselFrame` says which slides are visible at a time and where.
 */
import { getArtboard } from '@/core/doc';
import type { Easing, Id, Layer, PostDocument, ShapeLayer } from '@/core/types';
import { animateDocument } from './animate';
import { ease } from './easing';
import { DEFAULT_DURATION } from './presets';
import { scaleLayerContent } from './transform';

export interface CarouselOptions {
  /** Slide transition length in ms. */
  transitionMs: number;
  easing: Easing;
  /** Slot length of artboards without a timeline. */
  defaultSlideMs: number;
}

export const DEFAULT_CAROUSEL: CarouselOptions = {
  transitionMs: 500,
  easing: 'easeInOut',
  defaultSlideMs: DEFAULT_DURATION,
};

export interface CarouselSlot {
  artboardId: Id;
  /** Start of the slot on the carousel time axis (ms); it overlaps the previous slot's last transitionMs. */
  start: number;
  duration: number;
}

export interface CarouselPlan {
  slots: CarouselSlot[];
  total: number;
  transitionMs: number;
  easing: Easing;
}

export function carouselPlan(doc: PostDocument, opts: CarouselOptions = DEFAULT_CAROUSEL): CarouselPlan {
  const durations = doc.artboards.map((a) => Math.max(100, a.timeline?.duration ?? opts.defaultSlideMs));
  const minDur = Math.min(...durations);
  const tr = doc.artboards.length > 1 ? Math.max(0, Math.min(opts.transitionMs, minDur / 2)) : 0;
  const slots: CarouselSlot[] = [];
  let start = 0;
  doc.artboards.forEach((a, i) => {
    slots.push({ artboardId: a.id, start, duration: durations[i]! });
    start += durations[i]! - tr;
  });
  const last = slots[slots.length - 1];
  return { slots, total: last ? last.start + last.duration : 0, transitionMs: tr, easing: opts.easing };
}

export interface CarouselSlide {
  artboardId: Id;
  /** Time inside the slide's own timeline (ms). */
  localT: number;
  /** Horizontal offset as a fraction of the frame width (0 = in place, -1 = fully left, 1 = fully right). */
  offset: number;
}

/** Visible slides at carousel time T (one, or two during a transition; the incoming slide is last). */
export function carouselFrame(plan: CarouselPlan, T: number): CarouselSlide[] {
  const { slots } = plan;
  if (!slots.length) return [];
  const t = Math.max(0, Math.min(T, plan.total));
  let i = 0;
  while (i + 1 < slots.length && slots[i + 1]!.start <= t) i++;
  const cur = slots[i]!;
  const local = t - cur.start;
  if (i > 0 && plan.transitionMs > 0 && local < plan.transitionMs) {
    const prev = slots[i - 1]!;
    const p = ease(plan.easing, local / plan.transitionMs);
    return [
      { artboardId: prev.artboardId, localT: t - prev.start, offset: -p },
      { artboardId: cur.artboardId, localT: local, offset: 1 - p },
    ];
  }
  return [{ artboardId: cur.artboardId, localT: local, offset: 0 }];
}

/**
 * Editor preview of a carousel frame: a derived document where `viewId` (the active artboard) shows the
 * visible slides side by side, each scaled to the view width, with its background as a synthetic rect.
 */
export function carouselPreviewDoc(
  doc: PostDocument,
  viewId: Id,
  plan: CarouselPlan,
  T: number,
): PostDocument {
  const view = getArtboard(doc, viewId);
  if (!view) return doc;
  const layers: Record<Id, Layer> = { ...doc.layers };
  const children: Id[] = [];
  for (const s of carouselFrame(plan, T)) {
    const ab = getArtboard(doc, s.artboardId);
    if (!ab) continue;
    const anim = animateDocument(doc, ab.id, s.localT);
    const k = view.width / ab.width;
    const ox = s.offset * view.width;
    const bgId = `${ab.id}__slideBg`;
    const bg: ShapeLayer = {
      id: bgId,
      type: 'shape',
      name: '',
      artboardId: view.id,
      parentId: null,
      visible: true,
      locked: true,
      opacity: 1,
      blendMode: 'normal',
      transform: {
        x: ox,
        y: 0,
        width: ab.width * k,
        height: ab.height * k,
        rotation: 0,
        flipX: false,
        flipY: false,
      },
      kind: 'rect',
      fill: ab.background,
      stroke: { enabled: false, color: '#000000', width: 0 },
      cornerRadius: 0,
      points: [],
      arrowStart: 'none',
      arrowEnd: 'none',
      badgeNumber: 1,
      badgeTextColor: '#ffffff',
      shadow: { enabled: false, color: '#000000', blur: 0, offsetX: 0, offsetY: 0 },
    };
    layers[bgId] = bg;
    children.push(bgId);
    const abAnim = getArtboard(anim, ab.id)!;
    for (const l of Object.values(anim.layers)) {
      if (l.artboardId !== ab.id) continue;
      const t = l.transform;
      layers[l.id] = scaleLayerContent(
        {
          ...l,
          artboardId: view.id,
          transform: { ...t, x: t.x * k + ox, y: t.y * k, width: t.width * k, height: t.height * k },
        },
        k,
      );
    }
    children.push(...abAnim.children);
  }
  return {
    ...doc,
    layers,
    artboards: doc.artboards.map((a) =>
      a.id === view.id ? { ...a, background: { type: 'none' as const }, children } : a,
    ),
  };
}

const STORAGE_KEY = 'ps.anim.carousel';

/** Carousel settings are an app preference (localStorage), not document data. */
export function loadCarouselOptions(): CarouselOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<CarouselOptions> | null;
    const tr = raw?.transitionMs;
    return {
      ...DEFAULT_CAROUSEL,
      transitionMs: typeof tr === 'number' && tr >= 0 && tr <= 3000 ? tr : DEFAULT_CAROUSEL.transitionMs,
    };
  } catch {
    return DEFAULT_CAROUSEL;
  }
}

export function saveCarouselOptions(o: CarouselOptions): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ transitionMs: o.transitionMs }));
  } catch {
    /* ignore */
  }
}
