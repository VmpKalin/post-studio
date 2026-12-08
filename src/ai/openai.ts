/**
 * OpenAI-compatible provider (any server with POST {baseUrl}/chat/completions, e.g. a local Ollama or LM Studio,
 * or a hosted gateway). Called with fetch straight from the browser, so the server must allow CORS.
 */
import { dataUrl } from './image';
import { kindForStatus } from './errors';
import { schemaHint } from './prompts';
import { parseJsonObject } from './schemas';
import { AiError, type AiRequest } from './types';

const TIMEOUT_MS = 180_000;

export interface OpenAiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** "https://host/v1/" -> "https://host/v1". Adds https:// when the scheme is missing (except localhost). */
export function normalizeBaseUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = (/^(localhost|127\.|\[::1\])/i.test(u) ? 'http://' : 'https://') + u;
  return u.replace(/\/chat\/completions$/i, '');
}

/** Request body. `strictSchema` false drops response_format for servers that reject json_schema. */
export function buildOpenAiBody(req: AiRequest, model: string, strictSchema: boolean) {
  const content: unknown[] = [{ type: 'text', text: `${req.prompt}\n\n${schemaHint(req)}` }];
  for (const img of req.images) content.push({ type: 'image_url', image_url: { url: dataUrl(img) } });
  return {
    model,
    max_tokens: Math.min(req.maxTokens, 4096),
    messages: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.images.length ? content : `${req.prompt}\n\n${schemaHint(req)}` },
    ],
    ...(strictSchema
      ? {
          response_format: {
            type: 'json_schema',
            json_schema: { name: req.schemaName, strict: true, schema: req.schema },
          },
        }
      : {}),
  };
}

interface ChatResponse {
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  error?: { message?: string };
}

/** fetch with an abort signal and a timeout; network failures become 'network' (usually CORS). */
async function post(url: string, apiKey: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    return await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch (e) {
    if (signal?.aborted) throw new AiError('aborted');
    if (timedOut) throw new AiError('timeout');
    throw new AiError('network', e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function errorFrom(res: Response): Promise<AiError> {
  let detail = `HTTP ${res.status}`;
  try {
    const j = (await res.json()) as ChatResponse;
    if (j.error?.message) detail = j.error.message;
  } catch {
    /* not JSON */
  }
  return new AiError(kindForStatus(res.status), detail);
}

/** Read the JSON answer from a chat completion. Exported for tests. */
export function readOpenAiResponse(j: ChatResponse): Record<string, unknown> {
  const choice = j.choices?.[0];
  if (!choice?.message) throw new AiError('invalid-output', 'no choices');
  if (choice.message.refusal) throw new AiError('refusal', choice.message.refusal);
  if (choice.finish_reason === 'content_filter') throw new AiError('refusal');
  if (choice.finish_reason === 'length') throw new AiError('truncated');
  return parseJsonObject(choice.message.content ?? '');
}

export async function callOpenAi(
  req: AiRequest,
  cfg: OpenAiConfig,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const base = normalizeBaseUrl(cfg.baseUrl);
  if (!base || !cfg.model.trim()) throw new AiError('no-key');
  const url = `${base}/chat/completions`;
  let res = await post(url, cfg.apiKey, buildOpenAiBody(req, cfg.model.trim(), true), signal);
  // Some compatible servers do not support json_schema response_format: retry once with the schema in the prompt only.
  if (res.status === 400 || res.status === 422) {
    res = await post(url, cfg.apiKey, buildOpenAiBody(req, cfg.model.trim(), false), signal);
  }
  if (!res.ok) throw await errorFrom(res);
  let j: ChatResponse;
  try {
    j = (await res.json()) as ChatResponse;
  } catch {
    throw new AiError('invalid-output', 'response is not JSON');
  }
  return readOpenAiResponse(j);
}

/** Check that the endpoint answers and allows CORS: GET {baseUrl}/models. Sends no content. */
export async function testOpenAi(cfg: OpenAiConfig, signal?: AbortSignal): Promise<string> {
  const base = normalizeBaseUrl(cfg.baseUrl);
  if (!base) throw new AiError('no-key');
  const res = await post(`${base}/models`, cfg.apiKey, undefined, signal);
  if (!res.ok) throw await errorFrom(res);
  try {
    const j = (await res.json()) as { data?: { id?: string }[] };
    const ids = (j.data ?? []).map((m) => m.id).filter((x): x is string => !!x);
    if (cfg.model.trim() && ids.length && !ids.includes(cfg.model.trim()))
      throw new AiError('model-not-found', cfg.model.trim());
  } catch (e) {
    if (e instanceof AiError) throw e;
  }
  return cfg.model.trim() || base;
}
