/** Text reveal by `reveal` (0..1): typewriter (characters), word by word, and counter (first number counts up). */

export type RevealMode = 'chars' | 'words' | 'counter';

const EPS = 1e-9;

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

/** How many of n items are visible at reveal r: the first item appears right after 0, the last at 1. */
export function visibleCount(n: number, r: number): number {
  return Math.max(0, Math.min(n, Math.ceil(clamp01(r) * n - EPS)));
}

/** First `reveal` fraction of the characters (code points, so emoji and surrogates never split). */
export function typewriter(text: string, reveal: number): string {
  if (reveal >= 1) return text;
  const chars = Array.from(text);
  return chars.slice(0, visibleCount(chars.length, reveal)).join('');
}

/** First `reveal` fraction of the words, keeping the original spacing and line breaks between them. */
export function revealWords(text: string, reveal: number): string {
  if (reveal >= 1) return text;
  const ends: number[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) ends.push(m.index + m[0].length);
  const k = visibleCount(ends.length, reveal);
  return k === 0 ? '' : text.slice(0, ends[k - 1]);
}

export interface NumberToken {
  start: number;
  end: number;
  value: number;
  decimals: number;
  /** Thousands separator as written ("1 250", "1,250"), or null. */
  groupSep: string | null;
  decimalSep: string;
}

const NUMBER_RE = /\d{1,3}(?:([ \u00a0\u202f,.])\d{3})+(?:([.,])(\d+))?|\d+(?:([.,])(\d+))?/;

/** The first number in a text, e.g. "98,5%" or "1 250+". */
export function findNumber(text: string): NumberToken | null {
  const m = NUMBER_RE.exec(text);
  if (!m) return null;
  const raw = m[0];
  const grouped = m[1] !== undefined;
  const groupSep = grouped ? m[1]! : null;
  const decimalSep = (grouped ? m[2] : m[4]) ?? (groupSep === ',' ? '.' : ',');
  const fraction = (grouped ? m[3] : m[5]) ?? '';
  let intPart = fraction ? raw.slice(0, raw.length - fraction.length - 1) : raw;
  if (groupSep) intPart = intPart.split(groupSep).join('');
  const value = Number(`${intPart}.${fraction || '0'}`);
  if (!Number.isFinite(value)) return null;
  return {
    start: m.index,
    end: m.index + raw.length,
    value,
    decimals: fraction.length,
    groupSep,
    decimalSep,
  };
}

/** Format a value like the token it came from (same decimals and separators). */
export function formatLike(value: number, tok: NumberToken): string {
  const fixed = Math.max(0, value).toFixed(tok.decimals);
  const [int = '0', frac] = fixed.split('.');
  const grouped = tok.groupSep ? int.replace(/\B(?=(\d{3})+(?!\d))/g, tok.groupSep) : int;
  return frac ? `${grouped}${tok.decimalSep}${frac}` : grouped;
}

/** Counter: the first number in the text counts up from 0 to its value. Text without a number is unchanged. */
export function countUp(text: string, reveal: number): string {
  if (reveal >= 1) return text;
  const tok = findNumber(text);
  if (!tok) return text;
  return text.slice(0, tok.start) + formatLike(tok.value * clamp01(reveal), tok) + text.slice(tok.end);
}

export function revealText(text: string, reveal: number, mode: RevealMode): string {
  if (mode === 'words') return revealWords(text, reveal);
  if (mode === 'counter') return countUp(text, reveal);
  return typewriter(text, reveal);
}
