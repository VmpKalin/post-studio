/**
 * Claude provider (lazy chunk: pulls in @anthropic-ai/sdk). The browser talks to the API directly with the
 * user's own key, which is why the SDK's browser mode is enabled: the key belongs to the person using this
 * page and never leaves their browser except to api.anthropic.com.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlockParam, BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { kindForStatus } from './errors';
import { claudeRequestOptions } from './models';
import { parseJsonObject } from './schemas';
import { AiError, type AiRequest } from './types';

/** Per attempt; the SDK retries connection errors, 408/409/429 and 5xx twice by itself. */
const TIMEOUT_MS = 180_000;

function client(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, timeout: TIMEOUT_MS, maxRetries: 2 });
}

/** Translate SDK errors (typed classes, most specific first) into AiError kinds. */
export function mapAnthropicError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new AiError('aborted');
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiError('timeout');
  if (e instanceof Anthropic.APIConnectionError) return new AiError('network', e.message);
  if (e instanceof Anthropic.AuthenticationError) return new AiError('invalid-key');
  if (e instanceof Anthropic.PermissionDeniedError) return new AiError('permission', e.message);
  if (e instanceof Anthropic.NotFoundError) return new AiError('model-not-found', e.message);
  if (e instanceof Anthropic.RateLimitError) return new AiError('rate-limit', e.message);
  if (e instanceof Anthropic.BadRequestError) return new AiError('bad-request', e.message);
  if (e instanceof Anthropic.APIError) {
    const status = typeof e.status === 'number' ? e.status : 0;
    return new AiError(status ? kindForStatus(status) : 'unknown', e.message);
  }
  if (e instanceof DOMException && e.name === 'AbortError') return new AiError('aborted');
  return new AiError('unknown', e instanceof Error ? e.message : String(e));
}

/** Build the Messages request body. Exported for tests. */
export function buildAnthropicParams(req: AiRequest, model: string) {
  const opts = claudeRequestOptions(model, req.effort);
  const content: BetaContentBlockParam[] = [
    ...req.images.map((img): BetaContentBlockParam => ({
      type: 'image',
      source: { type: 'base64', media_type: img.mediaType, data: img.base64 },
    })),
    { type: 'text', text: req.prompt },
  ];
  return {
    model,
    max_tokens: req.maxTokens,
    system: req.system,
    messages: [{ role: 'user' as const, content }],
    output_config: {
      ...(opts.effort ? { effort: opts.effort } : {}),
      format: { type: 'json_schema' as const, schema: req.schema },
    },
    ...(opts.thinking ? { thinking: opts.thinking } : {}),
    ...(opts.betas ? { betas: opts.betas, fallbacks: opts.fallbacks } : {}),
  };
}

/** Read the JSON answer from a final message; refusals and truncation become errors. */
export function readStructured(
  msg: Pick<BetaMessage, 'stop_reason' | 'content' | 'stop_details'>,
): Record<string, unknown> {
  // Check stop_reason before reading content: a refusal has empty or partial content.
  if (msg.stop_reason === 'refusal') {
    const category = msg.stop_details?.category ?? undefined;
    throw new AiError('refusal', category ?? undefined);
  }
  if (msg.stop_reason === 'max_tokens') throw new AiError('truncated');
  const text = msg.content
    .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return parseJsonObject(text);
}

/**
 * One structured call. Streams (vision input can be large) and waits for the final message; the
 * AbortSignal cancels the stream.
 */
export async function callAnthropic(
  req: AiRequest,
  cfg: { apiKey: string; model: string },
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (!cfg.apiKey) throw new AiError('no-key');
  try {
    const stream = client(cfg.apiKey).beta.messages.stream(buildAnthropicParams(req, cfg.model), { signal });
    const msg = await stream.finalMessage();
    return readStructured(msg);
  } catch (e) {
    throw mapAnthropicError(e);
  }
}

/** Check key and model without sending any content: GET /v1/models/{model}. */
export async function testAnthropic(
  cfg: { apiKey: string; model: string },
  signal?: AbortSignal,
): Promise<string> {
  if (!cfg.apiKey) throw new AiError('no-key');
  try {
    const info = await client(cfg.apiKey).models.retrieve(cfg.model, {}, { signal });
    return info.display_name || info.id;
  } catch (e) {
    throw mapAnthropicError(e);
  }
}
