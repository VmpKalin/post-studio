/**
 * Text layout (wrapping, autoFit, uppercase, letter spacing) and drawing.
 * Measurement can be injected (`layoutText(layer, measureFn)`) so layout is testable without a canvas.
 */
import { canvasFont, ensureFont } from '@/core/fonts';
import type { TextLayer } from '@/core/types';
import { clampRadius, roundedRectPath } from './geometry';
import { applyShadow, clearShadow } from './paint';
import { rangeRuns, resolveSpans, spansChangeFont, type LineRun, type ResolvedSpan } from './textSpans';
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
  /** Offset of each line in `text` (the normalized text: uppercase applied, CRLF -> LF). */
  lineStarts?: number[];
  /** The normalized text the lines were cut from. */
  text?: string;
  /** Layer spans mapped onto `text` (absent when the layer has no usable spans). */
  spans?: ResolvedSpan[];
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
  /** Offset of each line in the wrapped text. */
  starts: number[];
  /** A word had to be broken across lines. */
  broke: boolean;
}

/**
 * Greedy word wrap; words wider than maxWidth are broken by characters. Every line is a substring of
 * `text` (one space is dropped at each soft break), so widths are measured over offset ranges.
 */
function wrap(text: string, maxWidth: number, widthOf: (from: number, to: number) => number): WrapResult {
  const lines: string[] = [];
  const widths: number[] = [];
  const starts: number[] = [];
  let broke = false;
  const limit = maxWidth > 0 ? maxWidth + 0.01 : Infinity;
  const push = (from: number, to: number) => {
    lines.push(text.slice(from, to));
    widths.push(widthOf(from, to));
    starts.push(from);
  };
  let paraStart = 0;
  for (const para of text.split('\n')) {
    const words = para.split(' ');
    let lineStart = paraStart;
    let lineEnd = paraStart;
    let hasLine = false;
    let pos = paraStart;
    for (const word of words) {
      const wStart = pos;
      const wEnd = pos + word.length;
      pos = wEnd + 1;
      if (hasLine) {
        if (widthOf(lineStart, wEnd) <= limit) {
          lineEnd = wEnd;
          continue;
        }
        push(lineStart, lineEnd);
      }
      if (widthOf(wStart, wEnd) <= limit) {
        lineStart = wStart;
        lineEnd = wEnd;
        hasLine = true;
        continue;
      }
      // Break a long word into pieces that fit (at least one character per line).
      broke = true;
      let accStart = wStart;
      let off = wStart;
      for (const ch of word) {
        const next = off + ch.length;
        if (off > accStart && widthOf(accStart, next) > limit) {
          push(accStart, off);
          accStart = off;
        }
        off = next;
      }
      lineStart = accStart;
      lineEnd = wEnd;
      hasLine = true;
    }
    push(lineStart, lineEnd);
    paraStart += para.length + 1;
  }
  return { lines, widths, starts, broke };
}

function layoutAt(
  layer: TextLayer,
  text: string,
  size: number,
  measure: MeasureFn,
  spans: ResolvedSpan[] | null,
): TextLayout & { broke: boolean } {
  const font = canvasFont(layer.fontFamily, size, layer.fontWeight, layer.italic);
  const ls = layer.letterSpacing;
  let widthOf: (from: number, to: number) => number;
  if (spans && spansChangeFont(spans, layer.fontWeight, layer.italic)) {
    // Runs with another weight / style are measured with their own font.
    const base = { fontWeight: layer.fontWeight, italic: layer.italic };
    widthOf = (from, to) => {
      if (to <= from) return 0;
      let w = 0;
      let n = 0;
      for (const run of mergeFontRuns(rangeRuns(text, from, to, spans, base))) {
        w += measure(run.text, canvasFont(layer.fontFamily, size, run.fontWeight, run.italic));
        n += charCount(run.text);
      }
      return w + (ls ? ls * (n - 1) : 0);
    };
  } else {
    widthOf = (from, to) => {
      const s = text.slice(from, to);
      return s ? measure(s, font) + (ls ? ls * (charCount(s) - 1) : 0) : 0;
    };
  }
  const { lines, widths, starts, broke } = wrap(text, layer.transform.width, widthOf);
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
    lineStarts: starts,
    text,
    ...(spans ? { spans } : {}),
    broke,
  };
}

/** Merge adjacent runs that share a font (weight + italic), whatever their colors. */
function mergeFontRuns(runs: LineRun[]): LineRun[] {
  const out: LineRun[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.fontWeight === r.fontWeight && last.italic === r.italic) {
      out[out.length - 1] = { ...last, end: r.end, text: last.text + r.text };
    } else out.push(r);
  }
  return out;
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
  const spans = layer.spans?.length
    ? resolveSpans(layer.text, layer.spans, text, {
        uppercase: layer.uppercase,
        fontWeight: layer.fontWeight,
        italic: layer.italic,
      })
    : null;
  const maxSize = Math.max(0.5, layer.fontSize);
  let result = layoutAt(layer, text, maxSize, m, spans);
  if (layer.autoFit && layer.transform.height > 0) {
    const boxH = layer.transform.height;
    const fits = (r: { height: number; broke: boolean }) => r.height <= boxH + 0.01 && !r.broke;
    if (!fits(result)) {
      const minSize = Math.min(MIN_AUTOFIT_SIZE, maxSize);
      let lo = minSize;
      let hi = maxSize;
      let best: (TextLayout & { broke: boolean }) | null = null;
      const atMin = layoutAt(layer, text, lo, m, spans);
      if (fits(atMin)) {
        best = atMin;
        // Binary search the largest fitting size to ~0.25 px.
        for (let i = 0; i < 12 && hi - lo > 0.25; i++) {
          const mid = (lo + hi) / 2;
          const r = layoutAt(layer, text, mid, m, spans);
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
    lineStarts: result.lineStarts,
    text: result.text,
    ...(result.spans ? { spans: result.spans } : {}),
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

/** A piece of a line to draw: text, x offset from the line start, font and color (null = layer color). */
interface Piece {
  text: string;
  x: number;
  font: string;
  color: string | null;
}

/**
 * Pieces of a span-styled line. x positions come from prefix measurement inside each font run, so a
 * color-only line lands exactly where the plain line would (same widths as layout).
 */
function linePieces(l: TextLayer, lay: TextLayout, i: number, spans: ResolvedSpan[]): Piece[] {
  const text = lay.text ?? '';
  const start = lay.lineStarts?.[i] ?? 0;
  const line = lay.lines[i] ?? '';
  const ls = l.letterSpacing;
  const runs = rangeRuns(text, start, start + line.length, spans, {
    fontWeight: l.fontWeight,
    italic: l.italic,
  });
  const pieces: Piece[] = [];
  let groupX = 0;
  let k = 0;
  while (k < runs.length) {
    // A font group: consecutive runs sharing weight and style.
    const first = runs[k]!;
    let j = k;
    let groupText = '';
    while (j < runs.length && runs[j]!.fontWeight === first.fontWeight && runs[j]!.italic === first.italic) {
      groupText += runs[j]!.text;
      j++;
    }
    const font = canvasFont(l.fontFamily, lay.fontSize, first.fontWeight, first.italic);
    let prefix = '';
    for (let r = k; r < j; r++) {
      const run = runs[r]!;
      const px = prefix ? defaultMeasure(prefix, font) + ls * charCount(prefix) : 0;
      pieces.push({ text: run.text, x: groupX + px, font, color: run.color });
      prefix += run.text;
    }
    groupX += defaultMeasure(groupText, font) + ls * charCount(groupText);
    k = j;
  }
  return pieces;
}

/** Draw a text layer in its local box (transform already applied). */
export function drawTextLayer(ctx: Ctx2D, l: TextLayer, rc: RenderContext): void {
  fontReady(l.fontFamily, l.fontWeight, l.italic, rc.opts.onAsyncReady);
  const lay = layoutText(l);
  const top = textBlockTop(l, lay);
  const lh = lay.lineHeightPx;
  const ls = l.letterSpacing;
  const native = supportsLetterSpacing(ctx);
  const spans = lay.spans;
  if (spans) {
    for (const sp of spans)
      if (sp.fontWeight !== l.fontWeight || sp.italic !== l.italic)
        fontReady(l.fontFamily, sp.fontWeight, sp.italic, rc.opts.onAsyncReady);
  }
  const pieces = spans ? lay.lines.map((_, i) => linePieces(l, lay, i, spans)) : null;
  /** Draw every line, plain or as styled pieces. */
  const drawAll = (stroke: boolean) => {
    lay.lines.forEach((line, i) => {
      if (!line) return;
      const x = lineLeft(l, lay.lineWidths[i]!);
      const y = top + i * lh + lh / 2;
      const ps = pieces?.[i];
      if (!ps) {
        drawLine(ctx, line, x, y, ls, native, stroke);
        return;
      }
      for (const p of ps) {
        if (ctx.font !== p.font) ctx.font = p.font;
        if (!stroke) ctx.fillStyle = p.color ?? l.color;
        drawLine(ctx, p.text, x + p.x, y, ls, native, stroke);
      }
      ctx.font = lay.font;
    });
  };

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
    drawAll(true);
    ctx.restore();
  }

  if (shadowOn && !l.pill.enabled && !outline) applyShadow(ctx, l.shadow, rc.ds);
  else clearShadow(ctx);
  ctx.fillStyle = l.color;
  drawAll(false);
}
