/**
 * Prompt building. Pure functions: the exact text built here is what the send preview shows and what the
 * provider receives.
 */
import { ALT_TEXT_SCHEMA, CAPTION_SCHEMA, POST_TITLE_SCHEMA, TITLE_OPTIONS_SCHEMA } from './schemas';
import type { AiImage, AiRequest, OutputLanguage, Platform } from './types';

export const PLATFORMS: Platform[] = ['linkedin', 'telegram', 'instagram', 'youtube', 'threads'];

export interface TonePreset {
  /** Tone shown in the UI and given to the model. */
  tone: 'professional' | 'casual' | 'short' | 'descriptive' | 'conversational';
  /** Length and structure rules for the post text. */
  length: string;
  /** How many hashtags to ask for: [min, max]. */
  hashtags: [number, number];
}

export const TONE_PRESETS: Record<Platform, TonePreset> = {
  linkedin: {
    tone: 'professional',
    length:
      'Professional and clear. 80 to 180 words in 3 to 5 short paragraphs. Start with a strong first line, share one concrete insight, end with a question to the reader.',
    hashtags: [3, 5],
  },
  telegram: {
    tone: 'casual',
    length:
      'Casual and friendly, like a message to subscribers who know you. 40 to 120 words, 2 or 3 short paragraphs.',
    hashtags: [0, 3],
  },
  instagram: {
    tone: 'short',
    length: 'Short and visual. 1 to 3 sentences, at most 50 words. The first sentence must work on its own.',
    hashtags: [5, 10],
  },
  youtube: {
    tone: 'descriptive',
    length:
      'A video description: 2 or 3 sentences that say what the viewer will see and learn, then one short line inviting them to watch to the end.',
    hashtags: [3, 5],
  },
  threads: {
    tone: 'conversational',
    length: 'Conversational, one idea. At most 450 characters in total. No headings.',
    hashtags: [0, 2],
  },
};

const PLATFORM_NAMES: Record<Platform, string> = {
  linkedin: 'LinkedIn',
  telegram: 'Telegram',
  instagram: 'Instagram',
  youtube: 'YouTube',
  threads: 'Threads',
};

/** Language rules. English must stay simple (B1-B2). */
export function languageRule(lang: OutputLanguage): string {
  return lang === 'uk'
    ? 'Write in Ukrainian. Use natural modern Ukrainian, no Russian words or calques from English.'
    : 'Write in simple English at B1-B2 level: short sentences, common everyday words, no complex idioms, no slang, no rare phrasal verbs.';
}

/** Shared system prompt. Includes the no-emoji rule; output is also stripped of emoji defensively. */
export function systemPrompt(lang: OutputLanguage): string {
  return [
    'You write text for social media posts made in an image editor called PostStudio.',
    'Rules:',
    '- Never use emoji, emoticons, kaomoji or decorative Unicode symbols, in any field.',
    '- Do not invent facts, names, numbers or places that are not visible in the images or stated by the user.',
    '- Plain text only: no Markdown, no bold, no bullet symbols.',
    `- ${languageRule(lang)}`,
    '- Answer only with JSON that matches the requested schema.',
  ].join('\n');
}

function noteBlock(note: string): string {
  const n = note.trim();
  return n
    ? `Note from the author (use it as the main source of facts):\n"""\n${n}\n"""`
    : 'The author gave no note.';
}

/* ---------- Caption assistant ---------- */

export interface CaptionPromptInput {
  platform: Platform;
  language: OutputLanguage;
  note: string;
  images: AiImage[];
}

export function buildCaptionRequest(input: CaptionPromptInput): AiRequest {
  const preset = TONE_PRESETS[input.platform];
  const [hMin, hMax] = preset.hashtags;
  const n = input.images.length;
  const lines = [
    `Write a ${PLATFORM_NAMES[input.platform]} post.`,
    n
      ? `The post shows ${n === 1 ? 'the attached image' : `the ${n} attached images, in this order`}.`
      : 'There are no images; rely on the note.',
    noteBlock(input.note),
    '',
    'Return:',
    '- "titles": 3 different hook titles for the visual, each at most 8 words, no period at the end. Make them different in approach: a benefit, a question, a surprising fact or number from the note.',
    `- "post": the post text. Tone: ${preset.tone}. ${preset.length}`,
    hMax === 0
      ? '- "hashtags": an empty list.'
      : `- "hashtags": ${hMin === hMax ? hMax : `${hMin} to ${hMax}`} relevant hashtags, each one word with a leading #. Do not put hashtags inside "post".`,
    languageRule(input.language),
    'No emoji anywhere.',
  ];
  return {
    task: 'caption',
    system: systemPrompt(input.language),
    prompt: lines.join('\n'),
    images: input.images,
    schema: CAPTION_SCHEMA,
    schemaName: 'post_caption',
    effort: 'medium',
    maxTokens: 16000,
  };
}

/* ---------- Title fitter ---------- */

export interface TitleFitPromptInput {
  title: string;
  /** Approximate characters that fit the box at the current font size. */
  maxChars: number;
  count: number;
}

export function buildTitleFitRequest(input: TitleFitPromptInput): AiRequest {
  const prompt = [
    'This title does not fit its text box. Shorten it so it fits, without losing its meaning.',
    `Title:\n"""\n${input.title.trim()}\n"""`,
    '',
    `Return "options": ${input.count} different shorter versions, each at most ${input.maxChars} characters including spaces.`,
    'Keep the language of the original title. Keep names, numbers and the key message. Prefer short common words. No period at the end, no quotes, no emoji.',
    `Order them from longest to shortest.`,
  ].join('\n');
  return {
    task: 'titlefit',
    system: [
      'You edit short titles for social media visuals.',
      '- Never use emoji or decorative Unicode symbols.',
      '- Keep the language of the given title.',
      '- Answer only with JSON that matches the requested schema.',
    ].join('\n'),
    prompt,
    images: [],
    schema: TITLE_OPTIONS_SCHEMA,
    schemaName: 'title_options',
    effort: 'low',
    maxTokens: 8000,
  };
}

/* ---------- Alt text ---------- */

export function buildAltTextRequest(input: { language: OutputLanguage; images: AiImage[] }): AiRequest {
  const n = input.images.length;
  const prompt = [
    `Write alt text for screen reader users for each of the ${n} attached images, in the same order.`,
    'For each image: 1 or 2 sentences, at most 250 characters. Describe what is visible and why it matters for the post. If the image contains important text, include it (short text verbatim).',
    'Do not start with "Image of" or "Picture of". Do not guess names of people.',
    `Return "altTexts": a list of exactly ${n} strings, one per image, in order.`,
    languageRule(input.language),
  ].join('\n');
  return {
    task: 'alttext',
    system: systemPrompt(input.language),
    prompt,
    images: input.images,
    schema: ALT_TEXT_SCHEMA,
    schemaName: 'alt_texts',
    effort: 'medium',
    maxTokens: 16000,
  };
}

/* ---------- Make a post ---------- */

export function buildPostTitleRequest(input: { language: OutputLanguage; images: AiImage[] }): AiRequest {
  const prompt = [
    `Write one short title for a social media post made from the ${input.images.length === 1 ? 'attached photo' : 'attached photos'}.`,
    'At most 7 words, no period at the end. Neutral and concrete: say what the photos show. Do not invent names, places or events.',
    'Return "title".',
    languageRule(input.language),
  ].join('\n');
  return {
    task: 'posttitle',
    system: systemPrompt(input.language),
    prompt,
    images: input.images,
    schema: POST_TITLE_SCHEMA,
    schemaName: 'post_title',
    effort: 'low',
    maxTokens: 8000,
  };
}

/** The prompt line that describes the expected JSON, used when a provider cannot enforce a schema. */
export function schemaHint(req: AiRequest): string {
  return `Reply with one JSON object only, matching this JSON schema:\n${JSON.stringify(req.schema)}`;
}
