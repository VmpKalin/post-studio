import { describe, expect, it } from 'vitest';
import {
  buildAltTextRequest,
  buildCaptionRequest,
  buildPostTitleRequest,
  buildTitleFitRequest,
  languageRule,
  PLATFORMS,
  systemPrompt,
  TONE_PRESETS,
} from './prompts';
import { CAPTION_SCHEMA } from './schemas';
import type { AiImage } from './types';

const img = (label: string): AiImage => ({
  label,
  mediaType: 'image/jpeg',
  base64: 'AAAA',
  width: 10,
  height: 10,
  bytes: 3,
});

describe('system prompt', () => {
  it('forbids emoji and asks for JSON in both languages', () => {
    for (const lang of ['uk', 'en'] as const) {
      const s = systemPrompt(lang);
      expect(s).toMatch(/Never use emoji/);
      expect(s).toMatch(/JSON/);
      expect(s).toContain(languageRule(lang));
    }
  });

  it('English is simple B1-B2 without complex idioms; Ukrainian asks for Ukrainian', () => {
    expect(languageRule('en')).toMatch(/B1-B2/);
    expect(languageRule('en')).toMatch(/no complex idioms/);
    expect(languageRule('uk')).toMatch(/Ukrainian/);
  });
});

describe('caption request', () => {
  it('has a tone preset for every platform', () => {
    expect(PLATFORMS).toHaveLength(5);
    for (const p of PLATFORMS) expect(TONE_PRESETS[p]).toBeTruthy();
    expect(TONE_PRESETS.linkedin.tone).toBe('professional');
    expect(TONE_PRESETS.telegram.tone).toBe('casual');
    expect(TONE_PRESETS.instagram.tone).toBe('short');
  });

  it.each(PLATFORMS)('builds a %s prompt with its tone and hashtag range', (platform) => {
    const req = buildCaptionRequest({ platform, language: 'en', note: 'We shipped v2', images: [img('a')] });
    const preset = TONE_PRESETS[platform];
    expect(req.prompt).toContain(`Tone: ${preset.tone}.`);
    expect(req.prompt).toContain(preset.length);
    expect(req.prompt).toContain('3 different hook titles');
    expect(req.prompt).toContain('We shipped v2');
    expect(req.prompt).toMatch(/No emoji/);
    expect(req.schema).toBe(CAPTION_SCHEMA);
    expect(req.images).toHaveLength(1);
  });

  it('LinkedIn is professional, Telegram casual, Instagram short', () => {
    const li = buildCaptionRequest({ platform: 'linkedin', language: 'uk', note: '', images: [] }).prompt;
    const tg = buildCaptionRequest({ platform: 'telegram', language: 'uk', note: '', images: [] }).prompt;
    const ig = buildCaptionRequest({ platform: 'instagram', language: 'uk', note: '', images: [] }).prompt;
    expect(li).toMatch(/LinkedIn post/);
    expect(li).toMatch(/professional/i);
    expect(tg).toMatch(/casual/i);
    expect(ig).toMatch(/at most 50 words/);
    expect(ig).toMatch(/5 to 10 relevant hashtags/);
  });

  it('switches the language rule and mentions images or their absence', () => {
    const uk = buildCaptionRequest({ platform: 'threads', language: 'uk', note: '', images: [] });
    const en = buildCaptionRequest({
      platform: 'threads',
      language: 'en',
      note: '',
      images: [img('a'), img('b')],
    });
    expect(uk.prompt).toContain(languageRule('uk'));
    expect(uk.prompt).toMatch(/no images/i);
    expect(uk.prompt).toMatch(/no note/i);
    expect(en.prompt).toContain(languageRule('en'));
    expect(en.prompt).toContain('the 2 attached images, in this order');
    expect(en.system).toContain(languageRule('en'));
  });
});

describe('other requests', () => {
  it('title fit is text only, low effort, and carries the char budget', () => {
    const req = buildTitleFitRequest({ title: 'A very long title that overflows', maxChars: 18, count: 5 });
    expect(req.images).toEqual([]);
    expect(req.effort).toBe('low');
    expect(req.prompt).toContain('at most 18 characters');
    expect(req.prompt).toContain('5 different shorter versions');
    expect(req.system).toMatch(/emoji/);
  });

  it('alt text asks for exactly one text per image', () => {
    const req = buildAltTextRequest({ language: 'en', images: [img('1'), img('2'), img('3')] });
    expect(req.prompt).toContain('exactly 3 strings');
    expect(req.images).toHaveLength(3);
  });

  it('post title asks for a short neutral title', () => {
    const req = buildPostTitleRequest({ language: 'uk', images: [img('1')] });
    expect(req.prompt).toMatch(/At most 7 words/);
    expect(req.prompt).toContain('attached photo');
  });
});
