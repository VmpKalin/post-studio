import { describe, expect, it } from 'vitest';
import {
  ALT_TEXT_SCHEMA,
  CAPTION_SCHEMA,
  normalizeHashtags,
  parseJsonObject,
  validateAltTexts,
  validateCaption,
  validatePostTitle,
  validateTitleOptions,
} from './schemas';
import { AiError } from './types';

function kindOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof AiError ? e.kind : 'other';
  }
}

describe('schemas', () => {
  it('stay in the structured output subset', () => {
    for (const s of [CAPTION_SCHEMA, ALT_TEXT_SCHEMA]) {
      expect(s.additionalProperties).toBe(false);
      expect(s.required).toEqual(Object.keys(s.properties));
      expect(JSON.stringify(s)).not.toMatch(/minItems|maxItems|maxLength/);
    }
  });
});

describe('parseJsonObject', () => {
  it('parses plain, fenced and prose-wrapped JSON', () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(parseJsonObject('Here you go: {"a":3} Hope it helps')).toEqual({ a: 3 });
  });

  it('rejects non-objects', () => {
    expect(kindOf(() => parseJsonObject('[1,2]'))).toBe('invalid-output');
    expect(kindOf(() => parseJsonObject('nope'))).toBe('invalid-output');
    expect(kindOf(() => parseJsonObject(''))).toBe('invalid-output');
  });
});

describe('validateCaption', () => {
  it('cleans titles, post text and hashtags, and strips emoji', () => {
    const r = validateCaption({
      titles: ['"Ship faster 🚀"', 'Ship faster', 'Why we rebuilt it?', 'Fourth one'],
      post: 'First line 🎉\r\n\r\n\r\nSecond   paragraph ✅',
      hashtags: ['#DevTools', 'devtools', '#UI/UX', 'Розробка 🔥', '#'],
    });
    expect(r.titles).toEqual(['Ship faster', 'Why we rebuilt it?', 'Fourth one']);
    expect(r.post).toBe('First line\n\nSecond paragraph');
    expect(r.hashtags).toEqual(['#DevTools', '#UIUX', '#Розробка']);
  });

  it('fails on missing parts', () => {
    expect(kindOf(() => validateCaption({ titles: [], post: 'x', hashtags: [] }))).toBe('invalid-output');
    expect(kindOf(() => validateCaption({ titles: ['a'], post: '  ', hashtags: [] }))).toBe('invalid-output');
    expect(kindOf(() => validateCaption({ titles: 'a', post: 'x', hashtags: [] }))).toBe('invalid-output');
    expect(kindOf(() => validateCaption(null))).toBe('invalid-output');
  });

  it('accepts a missing hashtag list', () => {
    expect(validateCaption({ titles: ['a'], post: 'b' }).hashtags).toEqual([]);
  });
});

describe('other validators', () => {
  it('title options: unique, limited, non-empty', () => {
    expect(validateTitleOptions({ options: ['A', 'a', 'B', 'C', 'D'] }, 3).options).toEqual(['A', 'B', 'C']);
    expect(kindOf(() => validateTitleOptions({ options: ['', '  '] }))).toBe('invalid-output');
  });

  it('alt texts must match the image count', () => {
    expect(validateAltTexts({ altTexts: ['One.', 'Two\nlines.'] }, 2).altTexts).toEqual([
      'One.',
      'Two lines.',
    ]);
    expect(kindOf(() => validateAltTexts({ altTexts: ['One.'] }, 2))).toBe('invalid-output');
    expect(kindOf(() => validateAltTexts({ altTexts: ['One.', ''] }, 2))).toBe('invalid-output');
  });

  it('post title', () => {
    expect(validatePostTitle({ title: ' Морський світанок 🌅 ' }).title).toBe('Морський світанок');
    expect(kindOf(() => validatePostTitle({ title: '🌅' }))).toBe('invalid-output');
  });

  it('hashtags are capped', () => {
    const many = Array.from({ length: 20 }, (_, i) => `#t${i}`);
    expect(normalizeHashtags(many, 10)).toHaveLength(10);
    expect(normalizeHashtags(['a b, c'])).toEqual(['#a', '#b', '#c']);
  });
});
