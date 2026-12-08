/**
 * Sensitive text detectors for the auto-redact assistant.
 * Input: OCR words with boxes. Output: findings with a kind, the matched text and a box.
 * All matching is local and pure (unit tested).
 */
import type { Rect } from '@/core/types';

export type FindingKind =
  'email' | 'phone' | 'secret' | 'iban' | 'card' | 'url-token' | 'ip' | 'name' | 'face';

export interface OcrWord {
  text: string;
  /** Box in image pixels. */
  box: Rect;
  confidence?: number;
  /** Line index from OCR, used to join words. */
  line?: number;
}

export interface Finding {
  id: string;
  kind: FindingKind;
  text: string;
  box: Rect;
  /** 0..1 */
  confidence: number;
}

/* ---------- Pattern checks on strings ---------- */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// International or local phone numbers: +380 67 123 45 67, (067) 123-45-67, +1 415 555 0100
const PHONE =
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{2,4}[\s.-]?\d{2,4}(?:[\s.-]?\d{2,4})?/g;
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g;
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
const IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const URL = /\bhttps?:\/\/[^\s"'<>]+/gi;

/** Known token formats. */
const SECRET_PATTERNS: RegExp[] = [
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g, // OpenAI / Anthropic style
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, // Slack
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, // Stripe
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, // JWT
  /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g, // Telegram bot token
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g, // GitLab
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
];

/**
 * key=value or key: value where the key looks like a secret. The key may carry a prefix or suffix
 * as in .env files and configs (OPENAI_API_KEY, DB_PASSWORD, aws_secret_access_key, clientSecret).
 */
const SECRET_ASSIGN =
  /(?<![A-Za-z0-9])[A-Za-z0-9_.-]*?(?:api[_-]?key|apikey|secret|token|password|passwd|pwd|auth[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?)[A-Za-z0-9_]*["']?\s*[:=]\s*["'`]?([^\s"'`,;]{6,})/gi;

/** HTTP auth headers: "Authorization: Bearer <token>", "Basic <base64>". */
const AUTH_HEADER = /\b(?:Bearer|Basic|Token)\s+([A-Za-z0-9._~+/-]{12,}=*)/g;

/** Credentials inside a URL: scheme://user:password@host. */
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]{3,})@/gi;

/** Values on the right of a secret-looking key that are code, types or placeholders, not secrets. */
export function isPlaceholderValue(v: string): boolean {
  const s = v.replace(/[)\]}>;,.]+$/, '');
  if (/[([{]/.test(s)) return true; // calls and literals: getToken(), {...}
  if (/^(?:process\.env|import\.meta|this\.|self\.|window\.|env\.|os\.environ|config\.)/i.test(s))
    return true;
  if (/^\$\{?[A-Za-z_]/.test(s) || /^<[^>]*>?$/.test(s) || /^%[A-Za-z_]/.test(s)) return true; // ${VAR}, <token>
  if (
    /^(?:x+|\*+|\.+|-+|your[_-]?\w*|my[_-]?\w*|changeme|example\w*|placeholder|redacted|undefined|null|none|true|false|string|number|boolean|required|optional)$/i.test(
      s,
    )
  )
    return true;
  // A plain identifier or member access without digits (type names, variables): password: string, token = newToken
  if (/^[A-Za-z_$][A-Za-z_$.]*$/.test(s) && s.length < 20) return true;
  return false;
}

const URL_TOKEN_PARAMS =
  /[?&#](?:token|access_token|id_token|key|api_key|apikey|sig|signature|auth|code|secret|session|sid|password|X-Amz-Signature|X-Amz-Credential)=([^&#\s]{6,})/i;

export function luhnValid(digits: string): boolean {
  const d = digits.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const re = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of re) {
    const v = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of v) rem = (rem * 10 + (digit.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

/** Shannon entropy in bits per char. */
export function entropy(s: string): number {
  const freq = new Map<string, number>();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** A long random-looking string (mixed classes, high entropy) is likely a token. */
export function looksLikeToken(s: string): boolean {
  const t = s.replace(/^["'`(]+|["'`),.;]+$/g, '');
  if (t.length < 24 || /\s/.test(t)) return false;
  if (/^https?:/i.test(t)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/].filter((r) => r.test(t)).length;
  if (classes < 2) return false;
  if (/^[a-f0-9]{32,}$/i.test(t)) return true; // hex digests / keys
  return entropy(t) >= 4;
}

/**
 * Hashes that are public, not secrets: git commit ids ("commit 3f2a..."), checksums and package
 * integrity strings ("sha512-...") that show up in terminal screenshots.
 */
export function isPublicHash(token: string, before: string): boolean {
  const t = token.replace(/^["'`(]+|["'`),.;]+$/g, '');
  if (/^sha(?:1|256|384|512)-/i.test(t)) return true;
  if (
    /^[a-f0-9]{7,64}$/i.test(t) &&
    /\b(?:commit|merge|sha(?:1|256)?|hash|digest|checksum|revision|rev|tree|parent|HEAD)\b[\s:=]*$/i.test(
      before,
    )
  )
    return true;
  return false;
}

export interface TextMatch {
  kind: FindingKind;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

function collect(
  re: RegExp,
  s: string,
  kind: FindingKind,
  conf: number,
  check?: (m: string) => boolean,
): TextMatch[] {
  const out: TextMatch[] = [];
  re.lastIndex = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const text = m[0];
    if (!check || check(text))
      out.push({ kind, start: m.index, end: m.index + text.length, text, confidence: conf });
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

/** Find sensitive spans in a line of text. Overlapping matches keep the most specific kind. */
export function findInText(s: string): TextMatch[] {
  const all: TextMatch[] = [];
  for (const re of SECRET_PATTERNS) all.push(...collect(re, s, 'secret', 0.98));
  SECRET_ASSIGN.lastIndex = 0;
  for (let m = SECRET_ASSIGN.exec(s); m; m = SECRET_ASSIGN.exec(s)) {
    const val = m[1]!;
    if (isPlaceholderValue(val)) continue;
    const start = m.index + m[0].lastIndexOf(val);
    all.push({ kind: 'secret', start, end: start + val.length, text: val, confidence: 0.9 });
  }
  for (const re of [AUTH_HEADER, URL_CREDENTIALS]) {
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const val = m[1]!;
      if (isPlaceholderValue(val)) continue;
      const start = m.index + m[0].lastIndexOf(val);
      all.push({ kind: 'secret', start, end: start + val.length, text: val, confidence: 0.92 });
    }
  }
  all.push(...collect(EMAIL, s, 'email', 0.97));
  for (const u of collect(URL, s, 'url-token', 0.9)) {
    const q = URL_TOKEN_PARAMS.exec(u.text);
    if (q) all.push(u);
  }
  all.push(...collect(IBAN, s, 'iban', 0.95, ibanValid));
  all.push(...collect(CARD, s, 'card', 0.9, luhnValid));
  all.push(...collect(IPV4, s, 'ip', 0.6, (m) => !/^(?:0|127|255)\./.test(m)));
  all.push(
    ...collect(PHONE, s, 'phone', 0.75, (m) => {
      const digits = m.replace(/\D/g, '');
      if (digits.length < 9 || digits.length > 15) return false;
      // Avoid dates and versions like 2024-01-15 or 1.2.3
      if (/^\d{4}[-./]\d{2}[-./]\d{2}$/.test(m.trim())) return false;
      return true;
    }),
  );
  // Generic high-entropy tokens: lowest-confidence guess, so it never overrides a specific finding
  // (an email inside NAME=value stays an email) and covers only the value of a NAME=value pair.
  const wordRe = /[^\s"'`]+/g;
  const specific = [...all];
  for (let m = wordRe.exec(s); m; m = wordRe.exec(s)) {
    let text = m[0];
    let start = m.index;
    const eq = /^[A-Za-z_][\w.-]*[=:]/.exec(text);
    if (eq) {
      text = text.slice(eq[0].length);
      start += eq[0].length;
    }
    const end = start + text.length;
    if (!text || specific.some((k) => start < k.end && k.start < end)) continue;
    if (!looksLikeToken(text) || isPublicHash(text, s.slice(0, start))) continue;
    all.push({ kind: 'secret', start, end, text, confidence: 0.7 });
  }
  return dedupe(all);
}

const PRIORITY: FindingKind[] = [
  'secret',
  'url-token',
  'iban',
  'card',
  'email',
  'phone',
  'ip',
  'name',
  'face',
];

function dedupe(ms: TextMatch[]): TextMatch[] {
  const sorted = [...ms].sort(
    (a, b) =>
      PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind) ||
      b.confidence - a.confidence ||
      b.end - b.start - (a.end - a.start),
  );
  const kept: TextMatch[] = [];
  for (const m of sorted) {
    if (kept.some((k) => m.start < k.end && k.start < m.end)) continue;
    kept.push(m);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/* ---------- Names ---------- */

/** Capitalized word pairs like "Olena Kovalenko" / "Олена Коваленко" next to typical chat/profile context. */
const NAME_PAIR =
  /(?<!\p{L})([A-Z][a-z]{1,20}|[А-ЯІЇЄҐ][а-яіїєґ']{1,20})\s+([A-Z][a-z]{1,25}|[А-ЯІЇЄҐ][а-яіїєґ']{1,25})(?!\p{L})/gu;
const NOT_NAMES = new Set([
  'Pull Request',
  'Merge Request',
  'Hello World',
  'Google Chrome',
  'Visual Studio',
  'New York',
  'San Francisco',
  'Read More',
  'Sign In',
  'Log In',
  'Get Started',
  'Last Seen',
  'Good Morning',
]);

export function findNames(s: string): TextMatch[] {
  const out: TextMatch[] = [];
  NAME_PAIR.lastIndex = 0;
  for (let m = NAME_PAIR.exec(s); m; m = NAME_PAIR.exec(s)) {
    if (NOT_NAMES.has(m[0])) continue;
    out.push({ kind: 'name', start: m.index, end: m.index + m[0].length, text: m[0], confidence: 0.45 });
  }
  return out;
}

/* ---------- From OCR words to boxes ---------- */

function unionBox(boxes: Rect[]): Rect {
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.width));
  const y2 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/**
 * OCR often reads underscores in monospace text as spaces ("STRIPE SECRET KEY=sk live 51Hx").
 * Put them back where the context is unambiguous, keeping the string length so offsets still map to words:
 * - an UPPER_CASE variable name right before "=" or ":"
 * - known key prefixes such as sk_live_, pk_test_, rk_live_, whsec_, xoxb-.
 */
export function restoreOcrUnderscores(line: string): string {
  return line
    .replace(/\b[A-Z][A-Z0-9]*(?: [A-Z0-9]+)+(?=\s?[=:])/g, (m) => m.replace(/ /g, '_'))
    .replace(/\b(sk|pk|rk) (live|test) (?=[A-Za-z0-9]{8,})/g, '$1_$2_')
    .replace(/\b(whsec|ghp|gho|ghs|github pat) (?=[A-Za-z0-9]{8,})/g, (m) => m.replace(/ /g, '_'));
}

/**
 * Join OCR words into lines, run detectors on each line, map character spans back to word boxes.
 * Boxes get a small padding so redaction fully covers glyphs.
 */
export function detectInWords(words: OcrWord[], opts: { names?: boolean; pad?: number } = {}): Finding[] {
  const pad = opts.pad ?? 3;
  const lines = new Map<number, OcrWord[]>();
  words.forEach((w, i) => {
    const key = w.line ?? i;
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key)!.push(w);
  });
  const out: Finding[] = [];
  let seq = 0;
  for (const lineWords of lines.values()) {
    lineWords.sort((a, b) => a.box.x - b.box.x);
    let text = '';
    const spans: { start: number; end: number; word: OcrWord }[] = [];
    for (const w of lineWords) {
      if (text) text += ' ';
      spans.push({ start: text.length, end: text.length + w.text.length, word: w });
      text += w.text;
    }
    const matches = [...findInText(restoreOcrUnderscores(text)), ...(opts.names ? findNames(text) : [])];
    for (const m of dedupe(matches)) {
      const hit = spans.filter((s) => s.start < m.end && m.start < s.end);
      if (!hit.length) continue;
      // Narrow the box horizontally to the matched characters when the match covers part of a word.
      const boxes = hit.map((s) => {
        const len = Math.max(1, s.end - s.start);
        const a = Math.max(0, m.start - s.start) / len;
        const b = Math.min(len, m.end - s.start) / len;
        const bx = s.word.box;
        return { x: bx.x + bx.width * a, y: bx.y, width: bx.width * (b - a), height: bx.height };
      });
      const u = unionBox(boxes);
      const conf = Math.min(m.confidence, ...hit.map((s) => (s.word.confidence ?? 100) / 100 + 0.2));
      out.push({
        id: `f${++seq}`,
        kind: m.kind,
        text: m.text,
        box: { x: u.x - pad, y: u.y - pad, width: u.width + pad * 2, height: u.height + pad * 2 },
        confidence: Math.max(0, Math.min(1, conf)),
      });
    }
  }
  return out;
}
