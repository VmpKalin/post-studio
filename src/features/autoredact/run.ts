/**
 * Auto-redact assistant flow: consent, OCR + detectors + faces, review on the canvas, accept as one
 * undo step. Loaded lazily (menu item, shortcut or panel button); registers the tool behavior.
 */
import { loadFull, releaseFull } from '@/core/assets';
import { getArtboard } from '@/core/doc';
import { editor, singleSelected } from '@/core/store';
import { t } from '@/i18n';
import type { Point } from '@/core/types';
import { renderToCanvas } from '@/render';
import { detectFaces, FACE_MODEL } from '@/smart/ml/faces';
import { ensureModelConsent } from '@/smart/ml/models';
import {
  chooseOcrScale,
  OCR_MODEL,
  prepareOcrImage,
  recognizeWords,
  stopOcr,
  type OcrProgress,
} from '@/smart/ml/ocr';
import { ModelConsentError } from '@/smart/ml/vision';
import type { OcrWord } from '@/smart/redact/detectors';
import { area, artboardFrame, pointInBox } from '@/smart/redact/geometry';
import { imageLayersFor, scan } from '@/smart/redact/scan';
import {
  buildRedactLayers,
  insertRedactLayers,
  type PixelFrame,
  type Suggestion,
} from '@/smart/redact/suggestions';
import { AUTOREDACT_TOOL_ID, toolImpl } from './bridge';
import {
  ar,
  countAccepted,
  isBusy,
  resetSession,
  setHover,
  setSuggestionStatus,
  toggleSuggestion,
  useAutoredact,
  type Target,
} from './state';

const set = useAutoredact.setState;
let runSeq = 0;
let ending = false;

/** What the assistant scans right now: the single selected image layer, else the active artboard. */
export function currentTarget(): Target {
  const s = editor();
  const sel = singleSelected(s);
  return sel?.type === 'image'
    ? { artboardId: sel.artboardId, layerId: sel.id }
    : { artboardId: s.activeArtboardId, layerId: null };
}

/** Plain-language error key for a failure. */
export function errorKeyFor(err: unknown): string {
  if (err instanceof ModelConsentError) return 'autoredact.errors.declined';
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  if (/fetch|network|download|load.*(fail|error)|status|cors|404|503/i.test(msg))
    return 'autoredact.errors.network';
  if (/offscreen|webgl|webassembly|wasm|not supported|simd/i.test(msg))
    return 'autoredact.errors.unsupported';
  return 'autoredact.errors.generic';
}

function freeCanvas(c: OffscreenCanvas | HTMLCanvasElement): void {
  c.width = 0;
  c.height = 0;
}

/** OCR of the target, mapped to the frame its pixels fill on the artboard. */
async function readText(
  target: Target,
  onProgress: (p: OcrProgress) => void,
): Promise<{ words: OcrWord[]; frame: PixelFrame } | null> {
  const doc = editor().doc;
  if (target.layerId) {
    const layer = doc.layers[target.layerId];
    if (!layer || layer.type !== 'image') return null;
    const bmp = await loadFull(layer.assetId);
    let img: ReturnType<typeof prepareOcrImage>;
    try {
      const c = layer.crop;
      img = prepareOcrImage(
        bmp,
        c.x * bmp.width,
        c.y * bmp.height,
        Math.max(1, c.width * bmp.width),
        Math.max(1, c.height * bmp.height),
      );
    } finally {
      releaseFull(layer.assetId);
    }
    try {
      const words = await recognizeWords(img.canvas, onProgress);
      return { words, frame: { transform: layer.transform, width: img.width, height: img.height } };
    } finally {
      freeCanvas(img.canvas);
    }
  }
  const ab = getArtboard(doc, target.artboardId);
  if (!ab) return null;
  const scale = chooseOcrScale(ab.width, ab.height);
  const rendered = await renderToCanvas(doc, ab.id, { scale, quality: 'full' });
  const img = prepareOcrImage(rendered, 0, 0, rendered.width, rendered.height, 1);
  freeCanvas(rendered);
  try {
    const words = await recognizeWords(img.canvas, onProgress);
    return {
      words,
      frame: { transform: artboardFrame(ab.width, ab.height), width: img.width, height: img.height },
    };
  } finally {
    freeCanvas(img.canvas);
  }
}

/** Start (or restart) the assistant on the current target. */
export async function startAssistant(): Promise<void> {
  const s = editor();
  const target = currentTarget();
  const prefs = ar().prefs;
  const run = ++runSeq;
  const stale = () => run !== runSeq;
  set({
    phase: 'consent',
    progress: null,
    errorKey: null,
    noteKey: null,
    target,
    suggestions: [],
    hoverId: null,
  });
  if (s.activeToolId !== AUTOREDACT_TOOL_ID) s.setTool(AUTOREDACT_TOOL_ID);

  if (!prefs.text && !prefs.faces) {
    set({ phase: 'error', errorKey: 'autoredact.errors.nothingOn' });
    return;
  }
  const hasImages = imageLayersFor(s.doc, target).length > 0;
  if (!prefs.text && !hasImages) {
    set({ phase: 'error', errorKey: 'autoredact.errors.noImages' });
    return;
  }
  const wantText = prefs.text && (await ensureModelConsent(OCR_MODEL));
  if (stale()) return;
  const wantFaces = prefs.faces && hasImages && (await ensureModelConsent(FACE_MODEL));
  if (stale()) return;
  if (!wantText && !wantFaces) {
    set({ phase: 'error', errorKey: 'autoredact.errors.declined' });
    return;
  }
  set({ phase: 'loading', progress: null });
  try {
    const res = await scan(
      editor().doc,
      target,
      { text: wantText, faces: wantFaces, names: prefs.names },
      {
        readText: () =>
          readText(target, (p) => {
            if (!stale()) set({ phase: p.phase, progress: p.progress });
          }),
        detectFaces: (assetId) =>
          detectFaces(assetId, {
            onProgress: (p) => {
              if (!stale())
                set(p < 1 ? { phase: 'loading', progress: p } : { phase: 'faces', progress: null });
            },
          }),
        onFaces: () => {
          if (!stale()) set({ phase: 'faces', progress: null });
        },
      },
    );
    if (stale()) return;
    let noteKey: string | null = null;
    if (res.facesFailed) noteKey = 'autoredact.notes.facesFailed';
    else if (prefs.text && !wantText) noteKey = 'autoredact.notes.textSkipped';
    else if (prefs.faces && hasImages && !wantFaces) noteKey = 'autoredact.notes.facesSkipped';
    set({ phase: 'done', progress: 1, suggestions: res.suggestions, noteKey });
  } catch (err) {
    if (stale()) return;
    console.warn('[autoredact]', err);
    set({ phase: 'error', progress: null, errorKey: errorKeyFor(err) });
  }
}

/** Leave the assistant: drop suggestions, stop a running OCR, back to the select tool. */
export function endSession(): void {
  if (ending) return;
  ending = true;
  try {
    runSeq++;
    const busy = isBusy(ar().phase);
    resetSession();
    if (busy) stopOcr();
    if (editor().activeToolId === AUTOREDACT_TOOL_ID) editor().setTool('select');
  } finally {
    ending = false;
  }
}

/** Turn accepted suggestions into effect layers: one undo step. */
export function applyAccepted(): void {
  const { suggestions, target, prefs } = ar();
  const chosen = suggestions.filter((x) => x.status === 'accepted');
  if (!target || !chosen.length) return;
  const layers = buildRedactLayers(chosen, prefs, target.artboardId);
  const s = editor();
  s.seal();
  s.apply(t('autoredact.cmdApply'), (d) => insertRedactLayers(d, layers, target.layerId));
  s.seal();
  endSession();
  s.toast(t('autoredact.applied', { count: layers.length }), 'success');
}

/** Topmost (smallest) suggestion under an artboard point on the scanned artboard. */
export function hitSuggestion(p: Point): Suggestion | null {
  const st = ar();
  if (!st.target || st.target.artboardId !== editor().activeArtboardId) return null;
  let best: Suggestion | null = null;
  for (const s of st.suggestions) {
    if (!pointInBox(p, s.box)) continue;
    if (!best || area(s.box) < area(best.box)) best = s;
  }
  return best;
}

toolImpl.current = {
  onDeactivate() {
    endSession();
  },
  onPointerMove(e, ctx) {
    const hit = hitSuggestion(e.point);
    setHover(hit?.id ?? null);
    ctx.setCursor(hit ? 'pointer' : 'default');
  },
  onPointerDown(e) {
    if (e.button !== 0) return;
    const hit = hitSuggestion(e.point);
    if (hit) toggleSuggestion(hit.id);
  },
  onKeyDown(e) {
    const st = ar();
    // Let the download prompt handle its own keys.
    if (st.phase === 'consent') return false;
    if (e.key === 'Escape') {
      endSession();
      return true;
    }
    if (e.key === 'Enter' && st.phase === 'done' && countAccepted(st.suggestions) > 0) {
      applyAccepted();
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      // Never delete the image under review by accident: reject the hovered box or do nothing.
      if (st.hoverId) setSuggestionStatus(st.hoverId, 'rejected');
      return st.phase !== 'idle';
    }
    return false;
  },
};
