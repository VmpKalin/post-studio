/**
 * Provider-neutral entry point. Picks the active provider from settings, loads its client lazily and validates
 * the structured answer. Callers must have shown the send preview and got confirmation before calling run().
 */
import { getKey, getSettings, isProviderReady, type AiSettings } from './keys';
import { AiError, type AiRequest, type ProviderId } from './types';

export type ProviderCall = (req: AiRequest, signal?: AbortSignal) => Promise<Record<string, unknown>>;

/** Overridable in tests to mock the network. */
let override: ProviderCall | null = null;
export function setProviderOverride(fn: ProviderCall | null): void {
  override = fn;
}

export function activeProvider(s: AiSettings = getSettings()): ProviderId {
  return s.provider;
}

/** Name shown in the send preview: where the data goes. */
export function destinationLabel(s: AiSettings = getSettings()): string {
  if (s.provider === 'anthropic') return `Anthropic (api.anthropic.com), ${s.anthropicModel}`;
  let host = s.openaiBaseUrl.trim();
  try {
    host = new URL(/^https?:/i.test(host) ? host : `https://${host}`).host;
  } catch {
    /* keep raw */
  }
  return `${host}, ${s.openaiModel.trim()}`;
}

async function callProvider(req: AiRequest, signal?: AbortSignal): Promise<Record<string, unknown>> {
  if (override) return override(req, signal);
  const s = getSettings();
  if (!isProviderReady(s)) throw new AiError('no-key');
  if (s.provider === 'anthropic') {
    const { callAnthropic } = await import('./anthropic');
    return callAnthropic(req, { apiKey: getKey('anthropic'), model: s.anthropicModel }, signal);
  }
  const { callOpenAi } = await import('./openai');
  return callOpenAi(
    req,
    { baseUrl: s.openaiBaseUrl, apiKey: getKey('openai'), model: s.openaiModel },
    signal,
  );
}

/**
 * Run a structured request and validate it. One retry when the answer does not validate (rare with
 * structured output, more common with OpenAI-compatible servers).
 */
export async function runStructured<T>(
  req: AiRequest,
  validate: (raw: unknown) => T,
  signal?: AbortSignal,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw new AiError('aborted');
    try {
      return validate(await callProvider(req, signal));
    } catch (e) {
      lastErr = e;
      if (!(e instanceof AiError) || e.kind !== 'invalid-output') throw e;
    }
  }
  throw lastErr;
}

/** Test the active (or given) provider without sending content. Returns a model display name. */
export async function testConnection(s: AiSettings = getSettings(), signal?: AbortSignal): Promise<string> {
  if (s.provider === 'anthropic') {
    const { testAnthropic } = await import('./anthropic');
    return testAnthropic({ apiKey: getKey('anthropic'), model: s.anthropicModel }, signal);
  }
  const { testOpenAi } = await import('./openai');
  return testOpenAi({ baseUrl: s.openaiBaseUrl, apiKey: getKey('openai'), model: s.openaiModel }, signal);
}
