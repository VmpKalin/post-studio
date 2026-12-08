/**
 * Text spans (color / weight / italic runs over TextLayer.text): normalization, mapping onto the
 * laid out text (uppercase, CRLF), splitting per wrapped line, and shifting after a text edit.
 * Pure and canvas free, so it is unit tested directly.
 */
import type { TextSpan } from '@/core/types';

/** A span with resolved style, in offsets of the normalized (laid out) text. */
export interface ResolvedSpan {
  start: number;
  end: number;
  color: string;
  fontWeight: number;
  italic: boolean;
}

/** A styled piece of one line. Offsets are relative to the line start. */
export interface LineRun {
  start: number;
  end: number;
  text: string;
  /** null = the layer's own color. */
  color: string | null;
  fontWeight: number;
  italic: boolean;
}

/** Sorted, clamped, non-overlapping, non-empty spans inside [0, len). Earlier spans win on overlap. */
export function normalizeSpans(spans: readonly TextSpan[] | undefined, len: number): TextSpan[] {
  if (!spans?.length) return [];
  const sorted = spans
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && typeof s.color === 'string')
    .map((s) => ({ ...s, start: Math.max(0, Math.floor(s.start)), end: Math.min(len, Math.floor(s.end)) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const out: TextSpan[] = [];
  let cursor = 0;
  for (const s of sorted) {
    const start = Math.max(s.start, cursor);
    if (start >= s.end) continue;
    out.push({ ...s, start });
    cursor = s.end;
  }
  return out;
}

/**
 * Map source offsets of `source` to offsets in the text the layout engine draws: CRLF / CR become LF
 * and uppercase may be applied. Returns null when per-character mapping cannot reproduce `normalized`
 * (exotic case mappings); callers then draw without spans.
 */
export function offsetMap(source: string, uppercase: boolean, normalized: string): number[] | null {
  const map = new Array<number>(source.length + 1);
  let out = '';
  for (let i = 0; i < source.length;) {
    const ch = source[i]!;
    if (ch === '\r') {
      map[i] = out.length;
      if (source[i + 1] === '\n') {
        i++;
        continue;
      }
      out += '\n';
      i++;
      continue;
    }
    const cp = source.codePointAt(i)!;
    const unit = cp > 0xffff ? 2 : 1;
    const str = String.fromCodePoint(cp);
    map[i] = out.length;
    if (unit === 2) map[i + 1] = out.length;
    out += uppercase ? str.toUpperCase() : str;
    i += unit;
  }
  map[source.length] = out.length;
  return out === normalized ? map : null;
}

/** Spans of a layer in normalized text offsets, with style resolved against the layer defaults. */
export function resolveSpans(
  source: string,
  spans: readonly TextSpan[] | undefined,
  normalized: string,
  opts: { uppercase: boolean; fontWeight: number; italic: boolean },
): ResolvedSpan[] | null {
  const clean = normalizeSpans(spans, source.length);
  if (!clean.length) return null;
  const identity = !opts.uppercase && source === normalized;
  const map = identity ? null : offsetMap(source, opts.uppercase, normalized);
  if (!identity && !map) return null;
  const out: ResolvedSpan[] = [];
  for (const s of clean) {
    const start = map ? map[s.start]! : s.start;
    const end = map ? map[s.end]! : s.end;
    if (end <= start) continue;
    out.push({
      start,
      end,
      color: s.color,
      fontWeight: s.fontWeight ?? opts.fontWeight,
      italic: s.italic ?? opts.italic,
    });
  }
  return out.length ? out : null;
}

/** True when some span changes the font (weight or italic), so widths must be measured per run. */
export function spansChangeFont(
  spans: readonly ResolvedSpan[],
  fontWeight: number,
  italic: boolean,
): boolean {
  return spans.some((s) => s.fontWeight !== fontWeight || s.italic !== italic);
}

/**
 * Split the text range [from, to) into runs: styled where spans cover it, plain (color null) in the gaps.
 * Offsets in the result are relative to `from`. `text` is the full normalized text.
 */
export function rangeRuns(
  text: string,
  from: number,
  to: number,
  spans: readonly ResolvedSpan[],
  base: { fontWeight: number; italic: boolean },
): LineRun[] {
  const runs: LineRun[] = [];
  const push = (a: number, b: number, color: string | null, fontWeight: number, italic: boolean) => {
    if (b <= a) return;
    runs.push({ start: a - from, end: b - from, text: text.slice(a, b), color, fontWeight, italic });
  };
  let cursor = from;
  for (const s of spans) {
    if (s.end <= from) continue;
    if (s.start >= to) break;
    const a = Math.max(from, s.start);
    const b = Math.min(to, s.end);
    push(cursor, a, null, base.fontWeight, base.italic);
    push(a, b, s.color, s.fontWeight, s.italic);
    cursor = b;
  }
  push(cursor, to, null, base.fontWeight, base.italic);
  return runs;
}

/** Runs of every laid out line (line i starts at lineStarts[i] in the normalized text). */
export function splitLinesIntoRuns(
  text: string,
  lines: readonly string[],
  lineStarts: readonly number[],
  spans: readonly ResolvedSpan[],
  base: { fontWeight: number; italic: boolean },
): LineRun[][] {
  return lines.map((line, i) => {
    const start = lineStarts[i] ?? 0;
    return rangeRuns(text, start, start + line.length, spans, base);
  });
}

/**
 * Keep spans in place after the text changed from `prev` to `next`: the changed middle part is found
 * by common prefix / suffix; spans before it stay, spans after it shift, a span that contains the edit
 * grows or shrinks with it, spans inside removed text disappear. Inserted text at a span boundary gets
 * the style of the span it continues (typing at the end of a token keeps its color).
 */
export function shiftSpans(spans: readonly TextSpan[], prev: string, next: string): TextSpan[] {
  if (prev === next) return spans.map((s) => ({ ...s }));
  let p = 0;
  const max = Math.min(prev.length, next.length);
  while (p < max && prev.charCodeAt(p) === next.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && prev.charCodeAt(prev.length - 1 - s) === next.charCodeAt(next.length - 1 - s)) s++;
  const oldEnd = prev.length - s; // edited range in prev: [p, oldEnd)
  const newEnd = next.length - s; // replacement in next: [p, newEnd)
  const delta = newEnd - oldEnd;
  const out: TextSpan[] = [];
  for (const span of normalizeSpans(spans, prev.length)) {
    let { start, end } = span;
    if (end < p || (end === p && oldEnd > p)) {
      // Before the edit: unchanged.
    } else if (end === p) {
      // Pure insertion right after the span: the token continues.
      end = newEnd;
    } else if (start >= oldEnd) {
      start += delta;
      end += delta;
    } else if (start >= p && end <= oldEnd) {
      // Inside replaced text: survives only when exactly the whole token was replaced.
      if (start === p && end === oldEnd && newEnd > p) end = newEnd;
      else continue;
    } else {
      // Partial overlap: keep the untouched parts, a span containing the edit grows or shrinks.
      const ns = start <= p ? start : newEnd;
      const ne = end >= oldEnd ? end + delta : p;
      start = ns;
      end = ne;
    }
    if (end > start) out.push({ ...span, start, end });
  }
  return normalizeSpans(out, next.length);
}
