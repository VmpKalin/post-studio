/**
 * JSON schemas for structured output and the validators that turn raw model text into checked results.
 * Schemas stay inside the structured-output subset (objects with additionalProperties: false, every
 * property required, no length or count limits); counts and lengths are checked here instead.
 */
import { stripEmoji } from './emoji';
import {
  AiError,
  type AltTextResult,
  type CaptionResult,
  type PostTitleResult,
  type TitleOptionsResult,
} from './types';

const str = { type: 'string' } as const;
const strList = { type: 'array', items: str } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const CAPTION_SCHEMA = obj({ titles: strList, post: str, hashtags: strList });
export const TITLE_OPTIONS_SCHEMA = obj({ options: strList });
export const ALT_TEXT_SCHEMA = obj({ altTexts: strList });
export const POST_TITLE_SCHEMA = obj({ title: str });

/* ---------- Parsing ---------- */

/**
 * Parse JSON from model text. Accepts a bare object, a ```json fenced block, or an object surrounded by
 * prose (some OpenAI-compatible servers ignore response_format).
 */
export function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const candidates: string[] = [trimmed];
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence?.[1]) candidates.push(fence[1].trim());
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const c of candidates) {
    try {
      const v: unknown = JSON.parse(c);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* try the next candidate */
    }
  }
  throw new AiError('invalid-output', 'not a JSON object');
}

/** Clean one line of model text: strip emoji, collapse whitespace, drop wrapping quotes. */
export function cleanLine(s: string): string {
  return stripEmoji(s)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'«“„](.*)["'»”]$/u, '$1')
    .trim();
}

/** Clean multi-line text (post body): strip emoji, keep paragraphs, trim lines. */
export function cleanText(s: string): string {
  return stripEmoji(s)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Normalize hashtags: one word each, leading #, letters/digits/underscore only, unique (case-insensitive). */
export function normalizeHashtags(list: unknown[], max = 10): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    for (const part of stripEmoji(item).split(/[\s,]+/)) {
      const body = part.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
      if (!body) continue;
      const key = body.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`#${body}`);
      if (out.length >= max) return out;
    }
  }
  return out;
}

function stringList(v: unknown, field: string): string[] {
  if (!Array.isArray(v)) throw new AiError('invalid-output', `${field} is not a list`);
  return v
    .filter((x): x is string => typeof x === 'string')
    .map(cleanLine)
    .filter(Boolean);
}

function uniq(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ---------- Validators ---------- */

export function validateCaption(raw: unknown): CaptionResult {
  if (!raw || typeof raw !== 'object') throw new AiError('invalid-output', 'caption');
  const r = raw as Record<string, unknown>;
  const titles = uniq(stringList(r.titles, 'titles')).slice(0, 3);
  if (!titles.length) throw new AiError('invalid-output', 'no titles');
  const post = typeof r.post === 'string' ? cleanText(r.post) : '';
  if (!post) throw new AiError('invalid-output', 'empty post text');
  const hashtags = normalizeHashtags(Array.isArray(r.hashtags) ? r.hashtags : []);
  return { titles, post, hashtags };
}

export function validateTitleOptions(raw: unknown, max = 3): TitleOptionsResult {
  if (!raw || typeof raw !== 'object') throw new AiError('invalid-output', 'options');
  const options = uniq(stringList((raw as Record<string, unknown>).options, 'options')).slice(0, max);
  if (!options.length) throw new AiError('invalid-output', 'no options');
  return { options };
}

/** Alt texts must come back one per image, in order. */
export function validateAltTexts(raw: unknown, expected: number): AltTextResult {
  if (!raw || typeof raw !== 'object') throw new AiError('invalid-output', 'altTexts');
  const list = (raw as Record<string, unknown>).altTexts;
  if (!Array.isArray(list)) throw new AiError('invalid-output', 'altTexts is not a list');
  const altTexts = list.map((x) => (typeof x === 'string' ? cleanText(x).replace(/\n+/g, ' ') : ''));
  if (altTexts.length !== expected || altTexts.some((a) => !a))
    throw new AiError('invalid-output', `expected ${expected} alt texts, got ${altTexts.length}`);
  return { altTexts };
}

export function validatePostTitle(raw: unknown): PostTitleResult {
  if (!raw || typeof raw !== 'object') throw new AiError('invalid-output', 'title');
  const t = (raw as Record<string, unknown>).title;
  const title = typeof t === 'string' ? cleanLine(t) : '';
  if (!title) throw new AiError('invalid-output', 'empty title');
  return { title };
}
