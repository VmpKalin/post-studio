/**
 * Experimental on-device model for titles and hashtags without a key: Qwen2.5 1.5B Instruct (4-bit, MLC build)
 * through web-llm, running in a web worker on WebGPU. The download (about 0.9-1 GB, cached by the browser
 * afterwards) is gated by ensureModelConsent. Text only, nothing leaves the device.
 *
 * This module is a lazy chunk; web-llm itself loads only when the engine is created.
 */
import type { WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import { ensureModelConsent, type ModelSpec } from '@/smart/ml/models';
import { languageRule } from '../prompts';
import { cleanLine, normalizeHashtags, parseJsonObject } from '../schemas';
import { AiError, type OutputLanguage } from '../types';

/** Qwen2.5 handles Ukrainian noticeably better than other 1-2B builds in web-llm's prebuilt list. */
const MODEL_F16 = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
const MODEL_F32 = 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC';

export const LOCAL_MODEL_NAME = 'Qwen2.5 1.5B Instruct (q4)';
export const LOCAL_MODEL_BYTES = 950 * 1024 * 1024;

export const LOCAL_MODEL_SPEC: ModelSpec = {
  id: 'webllm-qwen2.5-1.5b-instruct-q4',
  labelKey: 'ai.local.modelName',
  purposeKey: 'ai.local.modelPurpose',
  bytes: LOCAL_MODEL_BYTES,
};

interface GpuLike {
  requestAdapter(): Promise<{ features: { has(f: string): boolean } } | null>;
}

function gpu(): GpuLike | null {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) return null;
  return ((navigator as unknown as { gpu?: GpuLike }).gpu ?? null) as GpuLike | null;
}

export function webGpuAvailable(): boolean {
  return !!gpu();
}

let engine: Promise<WebWorkerMLCEngine> | null = null;
let busy = false;

export type LocalProgress = (fraction: number, text: string) => void;

async function getEngine(onProgress?: LocalProgress): Promise<WebWorkerMLCEngine> {
  if (engine) return engine;
  const g = gpu();
  if (!g) throw new AiError('webgpu-unavailable');
  const adapter = await g.requestAdapter().catch(() => null);
  if (!adapter) throw new AiError('webgpu-unavailable');
  if (!(await ensureModelConsent(LOCAL_MODEL_SPEC))) throw new AiError('aborted');
  const modelId = adapter.features.has('shader-f16') ? MODEL_F16 : MODEL_F32;
  engine = (async () => {
    const webllm = await import('@mlc-ai/web-llm');
    const worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' });
    return webllm.CreateWebWorkerMLCEngine(worker, modelId, {
      initProgressCallback: (r) => onProgress?.(r.progress, r.text),
    });
  })();
  engine.catch(() => {
    engine = null;
  });
  return engine;
}

async function runJson(
  system: string,
  prompt: string,
  schema: Record<string, unknown>,
  signal?: AbortSignal,
  onProgress?: LocalProgress,
): Promise<Record<string, unknown>> {
  if (busy) throw new AiError('rate-limit', 'local model is busy');
  busy = true;
  try {
    const e = await getEngine(onProgress);
    if (signal?.aborted) throw new AiError('aborted');
    const onAbort = () => e.interruptGenerate();
    signal?.addEventListener('abort', onAbort);
    try {
      const reply = await e.chat.completions.create({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        temperature: 0.7,
        max_tokens: 400,
        response_format: { type: 'json_object', schema: JSON.stringify(schema) },
      });
      if (signal?.aborted) throw new AiError('aborted');
      const choice = reply.choices[0];
      if (choice?.finish_reason === 'length') throw new AiError('truncated');
      return parseJsonObject(choice?.message.content ?? '');
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  } catch (err) {
    if (err instanceof AiError) throw err;
    throw new AiError('unknown', err instanceof Error ? err.message : String(err));
  } finally {
    busy = false;
  }
}

const LOCAL_SYSTEM = (lang: OutputLanguage) =>
  `You write short texts for social media posts. Never use emoji. ${languageRule(lang)} Answer with JSON only.`;

/** Three titles and some hashtags from the author's note (no images: the local model is text only). */
export async function localTitlesAndHashtags(
  note: string,
  lang: OutputLanguage,
  signal?: AbortSignal,
  onProgress?: LocalProgress,
): Promise<{ titles: string[]; hashtags: string[] }> {
  const schema = {
    type: 'object',
    properties: {
      titles: { type: 'array', items: { type: 'string' } },
      hashtags: { type: 'array', items: { type: 'string' } },
    },
    required: ['titles', 'hashtags'],
  };
  const prompt = [
    'Topic of the post:',
    note.trim(),
    '',
    'Write 3 short different titles (at most 8 words each) and 5 hashtags.',
    'JSON format: {"titles": ["...", "...", "..."], "hashtags": ["#...", "#..."]}',
  ].join('\n');
  const raw = await runJson(LOCAL_SYSTEM(lang), prompt, schema, signal, onProgress);
  const titles = (Array.isArray(raw.titles) ? raw.titles : [])
    .filter((x): x is string => typeof x === 'string')
    .map(cleanLine)
    .filter(Boolean)
    .slice(0, 3);
  if (!titles.length) throw new AiError('invalid-output', 'no titles');
  return { titles, hashtags: normalizeHashtags(Array.isArray(raw.hashtags) ? raw.hashtags : [], 8) };
}

/** Shorter versions of a title (title fitter without a key). */
export async function localShortenTitle(
  title: string,
  maxChars: number,
  signal?: AbortSignal,
  onProgress?: LocalProgress,
): Promise<string[]> {
  const schema = {
    type: 'object',
    properties: { options: { type: 'array', items: { type: 'string' } } },
    required: ['options'],
  };
  const prompt = [
    `Shorten this title to at most ${maxChars} characters. Keep its language and meaning.`,
    title.trim(),
    '',
    'Give 4 different options. JSON format: {"options": ["...", "..."]}',
  ].join('\n');
  const raw = await runJson(
    'You shorten titles. Never use emoji. Keep the language of the title. Answer with JSON only.',
    prompt,
    schema,
    signal,
    onProgress,
  );
  return (Array.isArray(raw.options) ? raw.options : [])
    .filter((x): x is string => typeof x === 'string')
    .map(cleanLine)
    .filter(Boolean);
}
