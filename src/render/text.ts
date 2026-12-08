/**
 * Text layout (wrapping, autoFit, uppercase, letter spacing) and drawing.
 * Measurement can be injected (`layoutText(layer, measureFn)`) so layout is testable without a canvas.
 */
import { canvasFont, ensureFont } from '@/core/fonts';
import type { TextLayer } from '@/core/types';
import { clampRadius, roundedRectPath } from './geometry';
import { applyShadow, clearShadow } from './paint';
import type { Ctx2D, RenderContext } from './types';

/** Width in px of `text` drawn with canvas font shorthand `font` (no letter spacing). */
export type MeasureFn = (text: string, font: string) => number;

export interface TextLayout {
  lines: string[];
  /** Width of each line including letter spacing between characters. */
  lineWidths: number[];
  lineHeightPx: number;
  /** Widest line. */
  width: number;
  /** lines * lineHeightPx. */
  height: number;
  /** Effective font size (smaller than layer.fontSize when autoFit shrank it). */
  fontSize: number;
  /** Canvas font shorthand at the effective size. */
  font: string;
}

export const MIN_AUTOFIT_SIZE = 8;

/* ---------- Measurement ---------- */

let measureCtx: Ctx2D | null | undefined;

function getMeasureCtx(): Ctx2D | null {
  if (measureCtx !== undefined) return measureCtx;
  measureCtx = null;
  try {
    if (typeof OffscreenCanvas !== 'undefined') measureCtx = new OffscreenCanvas(1, 1).getContext('2d');
    else if (typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d');
  } catch {
    measureCtx = null;
  }
  return measureCtx;
}

const measureCache = new Map<string, number>();
let layoutCache = new WeakMap<TextLayer, TextLayout>();

function ctxMeasure(ctx: Ctx2D): MeasureFn {
  return (text, font) => {
    if (ctx.font !== font) ctx.font = font;
    return ctx.measureText(text).width;
  };
}

/** Default measurement: shared canvas with a cache; rough estimate when no canvas exists. */
const defaultMeasure: MeasureFn = (text, font) => {
  const key = font + '\u0000' + text;
  const hit = measureCache.get(key);
  if (hit !== undefined) return hit;
  const ctx = getMeasureCtx();
  let w: number;
  if (ctx) {
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    w = ctx.measureText(text).width;
  } else {
    const size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 16);
    w = [...text].length * size * 0.55;
  }
  if (measureCache.size > 20000) measureCache.clear();
  measureCache.set(key, w);
  return w;
};

/** Drop measured widths and layouts (fonts finished loading, so metrics changed). */
export function invalidateTextCaches(): void {
  measureCache.clear();
  layoutCache = new WeakMap();
}

let fontListenerInstalled = false;
function installFontListener(): void {
  if (fontListenerInstalled) return;
  fontListenerInstalled = true;
  if (typeof document !== 'undefined' && document.fonts && 'addEventListener' in document.fonts) {
    document.fonts.addEventListener('loadingdone', invalidateTextCaches);
  }
}

/* ---------- Font readiness ---------- */

const readyFonts = new Set<string>();
const fontWaiters = new Map<string, Set<() => void>>();

/**
 * True when the font face can be drawn now. Otherwise starts loading it and calls onReady once
 * loaded (the caller re-renders). Without a document (worker) fonts are assumed ready.
 */
export function fontReady(familyId: string, weight: number, italic: boolean, onReady?: () => void): boolean {
  const key = canvasFont(familyId, 32, weight, italic);
  if (readyFonts.has(key)) return true;
  if (typeof document === 'undefined' || !document.fonts) {
    readyFonts.add(key);
    return true;
  }
  installFontListener();
  let loaded: boolean;
  try {
    loaded = document.fonts.check(key);
  } catch {
    loaded = true;
  }
  if (loaded) {
    readyFonts.add(key);
    return true;
  }
  let waiters = fontWaiters.get(key);
  if (!waiters) {
    waiters = new Set();
    fontWaiters.set(key, waiters);
    void ensureFont(familyId, weight, italic).then(() => {
      readyFonts.add(key);
      invalidateTextCaches();
      const cbs = fontWaiters.get(key);
      fontWaiters.delete(key);
      cbs?.forEach((cb) => cb());
    });
  }
  if (onReady) waiters.add(onReady);
  return false;
}

/** Load a font for export and refresh metrics if it was not loaded before. */
export async function loadFontForRender(familyId: string, weight: number, italic: boolean): Promise<void> {
  if (fontReady(familyId, weight, italic)) return;
  await ensureFont(familyId, weight, italic);
  readyFonts.add(canvasFont(familyId, 32, weight, italic));
  invalidateTextCaches();
}

/* ---------- Layout ---------- */

const charCount = (s: string): number => {
  let n = 0;
  for (const _ of s) n++;
  return n;
};

interface WrapResult {
  lines: string[];
  widths: number[];
  /** A word had to be broken across lines. */
  broke: boolean;
}

/** Greedy word wrap; words wider than maxWidth are broken by characters. */
function wrap(text: string, maxWidth: number, widthOf: (s: string) => number): WrapResult {
  const lines: string[] = [];
  const widths: number[] = [];
  let broke = false;
  const limit = maxWidth > 0 ? maxWidth + 0.01 : Infinity;
  const push = (s: string) => {
    lines.push(s);
    widths.push(widthOf(s));
  };
  for (const para of text.split('\n')) {
    const words = para.split(' ');
    let line = '';
    let hasLine = false;
    for (const word of words) {
      if (hasLine) {
        const cand = line + ' ' + word;
        if (widthOf(cand) <= limit) {
          line = cand;
          continue;
        }
        push(line);
      }
      if (widthOf(word) <= limit) {
        line = word;
        hasLine = true;
        continue;
      }
      // Break a long word into pieces that fit (at least one character per line).
      broke = true;
      let acc = '';
      for (const ch of word) {
        if (acc && widthOf(acc + ch) > limit) {
          push(acc);
          acc = ch;
        } else acc += ch;
      }
      line = acc;
      hasLine = true;
    }
    push(line);
  }
  return { lines, widths, broke };
}

function layoutAt(
  layer: TextLayer,
  text: string,
  size: number,
  measure: MeasureFn,
): TextLayout & { broke: boolean } {
  const font = canvasFont(layer.fontFamily, size, layer.fontWeight, layer.italic);
  const ls = layer.letterSpacing;
  const widthOf = (s: string) => (s ? measure(s, font) + (ls ? ls * (charCount(s) - 1) : 0) : 0);
  const { lines, widths, broke } = wrap(text, layer.transform.width, widthOf);
  const lineHeightPx = size * layer.lineHeight;
  let width = 0;
  for (const w of widths) if (w > width) width = w;
  return {
    lines,
    lineWidths: widths,
    lineHeightPx,
    width,
    height: lines.length * lineHeightPx,
    fontSize: size,
    font,
    broke,
  };
}

/**
 * Lay out a text layer: wrap inside transform.width, apply uppercase and letter spacing, and with
 * autoFit shrink the font size (never below 8 px) until the block fits transform.height without
 * breaking words. Pass a context or a measure function to control measurement (tests, overlays).
 */
export function layoutText(layer: TextLayer, measure?: Ctx2D | MeasureFn): TextLayout {
  if (!measure) {
    const hit = layoutCache.get(layer);
    if (hit) return hit;
  }
  let m: MeasureFn;
  if (!measure) m = defaultMeasure;
  else if (typeof measure === 'function') {
    const local = new Map<string, number>();
    m = (t, f) => {
      const k = f + '\u0000' + t;
      let v = local.get(k);
      if (v === undefined) local.set(k, (v = measure(t, f)));
      return v;
    };
  } else m = ctxMeasure(measure);

  const text = (layer.uppercase ? layer.text.toUpperCase() : layer.text).replace(/\r\n?/g, '\n');
  const maxSize = Math.max(0.5, layer.fontSize);
  let result = layoutAt(layer, text, maxSize, m);
  if (layer.autoFit && layer.transform.height > 0) {
    const boxH = layer.transform.height;
    const fits = (r: { height: number; broke: boolean }) => r.height <= boxH + 0.01 && !r.broke;
    if (!fits(result)) {
      const minSize = Math.min(MIN_AUTOFIT_SIZE, maxSize);
      let lo = minSize;
      let hi = maxSize;
      let best: (TextLayout & { broke: boolean }) | null = null;
      const atMin = layoutAt(layer, text, lo, m);
      if (fits(atMin)) {
        best = atMin;
        // Binary search the largest fitting size to ~0.25 px.
        for (let i = 0; i < 12 && hi - lo > 0.25; i++) {
          const mid = (lo + hi) / 2;
          const r = layoutAt(layer, text, mid, m);
          if (fits(r)) {
            best = r;
            lo = mid;
          } else hi = mid;
        }
      }
      result = best ?? atMin;
    }
  }
  const out: TextLayout = {
    lines: result.lines,
    lineWidths: result.lineWidths,
    lineHeightPx: result.lineHeightPx,
    width: result.width,
    height: result.height,
    fontSize: result.fontSize,
    font: result.font,
  };
  if (!measure) layoutCache.set(layer, out);
  return out;
}

/** Top y of the text block inside the box. */
export function textBlockTop(layer: TextLayer, layout: TextLayout): number {
  const h = layer.transform.height;
  if (layer.verticalAlign === 'middle') return (h - layout.height) / 2;
  if (layer.verticalAlign === 'bottom') return h - layout.height;
  return 0;
}

/** Left x of a line inside the box. */
export function lineLeft(layer: TextLayer, lineWidth: number): number {
  const w = layer.transform.width;
  if (layer.align === 'center') return (w - lineWidth) / 2;
  if (layer.align === 'right') return w - lineWidth;
  return 0;
}

/* ---------- Drawing ---------- */

function supportsLetterSpacing(ctx: Ctx2D): boolean {
  return 'letterSpacing' in ctx;
}

/** Draw one line at (x, yMiddle), either natively spaced or character by character. */
function drawLine(
  ctx: Ctx2D,
  text: string,
  x: number,
  y: number,
  ls: number,
  native: boolean,
  stroke: boolean,
): void {
  if (!ls || native) {
    if (stroke) ctx.strokeText(text, x, y);
    else ctx.fillText(text, x, y);
    return;
  }
  let cx = x;
  for (const ch of text) {
    if (stroke) ctx.strokeText(ch, cx, y);
    else ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + ls;
  }
}

/** Draw a text layer in its local box (transform already applied). */
export function drawTextLayer(ctx: Ctx2D, l: TextLayer, rc: RenderContext): void {
  fontReady(l.fontFamily, l.fontWeight, l.italic, rc.opts.onAsyncReady);
  const lay = layoutText(l);
  const top = textBlockTop(l, lay);
  const lh = lay.lineHeightPx;
  const ls = l.letterSpacing;
  const native = supportsLetterSpacing(ctx);

  ctx.font = lay.font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (native) ctx.letterSpacing = `${ls}px`;

  const shadowOn = l.shadow.enabled;
  if (l.pill.enabled) {
    let x0 = Infinity;
    let x1 = -Infinity;
    lay.lineWidths.forEach((w) => {
      const x = lineLeft(l, w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + w);
    });
    if (!isFinite(x0)) x0 = x1 = lineLeft(l, 0);
    const px = l.pill.paddingX;
    const py = l.pill.paddingY;
    const pw = x1 - x0 + 2 * px;
    const ph = lay.height + 2 * py;
    ctx.save();
    if (shadowOn) applyShadow(ctx, l.shadow, rc.ds);
    ctx.fillStyle = l.pill.color;
    ctx.beginPath();
    roundedRectPath(ctx, x0 - px, top - py, pw, ph, clampRadius(l.pill.radius, pw, ph));
    ctx.fill();
    ctx.restore();
  }

  const outline = l.outline.enabled && l.outline.width > 0;
  // Exactly one pass casts the shadow: pill, else outline, else fill.
  if (outline) {
    ctx.save();
    if (shadowOn && !l.pill.enabled) applyShadow(ctx, l.shadow, rc.ds);
    ctx.strokeStyle = l.outline.color;
    // The fill covers the inner half of the stroke, so the visible outline equals outline.width.
    ctx.lineWidth = l.outline.width * 2;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    lay.lines.forEach((line, i) => {
      if (line) drawLine(ctx, line, lineLeft(l, lay.lineWidths[i]!), top + i * lh + lh / 2, ls, native, true);
    });
    ctx.restore();
  }

  if (shadowOn && !l.pill.enabled && !outline) applyShadow(ctx, l.shadow, rc.ds);
  else clearShadow(ctx);
  ctx.fillStyle = l.color;
  lay.lines.forEach((line, i) => {
    if (line) drawLine(ctx, line, lineLeft(l, lay.lineWidths[i]!), top + i * lh + lh / 2, ls, native, false);
  });
}
