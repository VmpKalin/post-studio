/**
 * Preview playback: drives `ui.previewTime` with requestAnimationFrame, installs the preview transform
 * used by the canvas, and leaves the preview when the user edits elsewhere. Loaded lazily (timeline panel,
 * shift+space).
 */
import { activeArtboard, editor, useEditor } from '@/core/store';
import type { Id, PostDocument } from '@/core/types';
import { animateDocument } from './animate';
import { carouselPlan, carouselPreviewDoc, loadCarouselOptions, type CarouselPlan } from './carousel';
import { setPreviewTransform } from './previewHook';
import { timelineOf } from './presets';
import { animUi, setAnimUi } from './state';

let raf = 0;
let startedAt = 0;
let startT = 0;
/** > 0 while the animation module itself changes the document or selection. */
let internal = 0;

let planCache: { doc: PostDocument; plan: CarouselPlan } | null = null;

export function currentCarouselPlan(doc: PostDocument = editor().doc): CarouselPlan {
  if (planCache?.doc !== doc) planCache = { doc, plan: carouselPlan(doc, loadCarouselOptions()) };
  return planCache.plan;
}

/** Forget the cached plan (carousel settings changed). */
export function invalidateCarouselPlan(): void {
  planCache = null;
}

export function isCarousel(): boolean {
  return animUi().carousel && editor().doc.artboards.length > 1;
}

/** Length of what plays: the active artboard timeline, or the whole carousel. */
export function previewDuration(): number {
  return isCarousel() ? currentCarouselPlan().total : timelineOf(activeArtboard()).duration;
}

function loops(): boolean {
  return isCarousel() ? true : timelineOf(activeArtboard()).loop;
}

/** Run a change that must not count as "the user edited something else" (keeps the preview open). */
export function asInternal<T>(fn: () => T): T {
  internal++;
  try {
    return fn();
  } finally {
    internal--;
  }
}

/** One undoable change from the animation UI. */
export function applyAnim(
  label: string,
  recipe: Parameters<ReturnType<typeof editor>['apply']>[1],
  mergeKey?: string,
): boolean {
  return asInternal(() => editor().apply(label, recipe, mergeKey ? { mergeKey } : undefined));
}

function setTime(t: number | null) {
  asInternal(() => editor().setUi({ previewTime: t }));
}

function tick(now: number) {
  raf = 0;
  if (!animUi().playing) return;
  const dur = Math.max(1, previewDuration());
  let t = startT + (now - startedAt);
  if (t >= dur) {
    if (loops()) {
      t %= dur;
    } else {
      setTime(dur);
      setAnimUi({ playing: false });
      return;
    }
  }
  setTime(t);
  raf = requestAnimationFrame(tick);
}

export function play(): void {
  if (animUi().playing) return;
  const dur = previewDuration();
  const cur = editor().ui.previewTime;
  startT = cur === null || cur >= dur - 1 ? 0 : cur;
  startedAt = performance.now();
  setAnimUi({ playing: true });
  setTime(startT);
  if (!raf) raf = requestAnimationFrame(tick);
}

export function pause(): void {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (animUi().playing) setAnimUi({ playing: false });
}

export function togglePlay(): void {
  if (animUi().playing) pause();
  else play();
}

/** Stop and return the canvas to the static edit view. */
export function stopPreview(): void {
  pause();
  if (editor().ui.previewTime !== null) setTime(null);
}

/** Pause and show time t (scrubbing). */
export function seek(t: number): void {
  pause();
  setTime(Math.max(0, Math.min(previewDuration(), t)));
}

export function selectLayer(id: Id): void {
  asInternal(() => editor().select([id]));
}

setPreviewTransform((doc, artboardId, t) =>
  isCarousel()
    ? carouselPreviewDoc(doc, artboardId, currentCarouselPlan(doc), t)
    : animateDocument(doc, artboardId, t),
);

// Any change made outside the animation UI (canvas drag, properties, undo, artboard switch) ends the preview.
useEditor.subscribe((s, p) => {
  if (internal > 0) return;
  const previewing = p.ui.previewTime !== null || animUi().playing;
  if (!previewing) return;
  if (s.doc !== p.doc || s.activeArtboardId !== p.activeArtboardId || s.selection !== p.selection) {
    if (s.doc !== p.doc) invalidateCarouselPlan();
    queueMicrotask(stopPreview);
  }
});
