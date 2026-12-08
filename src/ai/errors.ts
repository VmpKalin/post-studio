/** Plain-language error messages (i18n keys) for every AiError kind. */
import { AiError, type AiErrorKind, type ProviderId } from './types';

export function errorMessageKey(kind: AiErrorKind, provider?: ProviderId | 'local'): string {
  if (kind === 'network' && provider === 'openai') return 'ai.errors.networkOpenai';
  return `ai.errors.${kind}`;
}

/** Map an HTTP status from any provider to an error kind. */
export function kindForStatus(status: number): AiErrorKind {
  if (status === 401) return 'invalid-key';
  if (status === 402) return 'billing';
  if (status === 403) return 'permission';
  if (status === 404) return 'model-not-found';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 413) return 'too-large';
  if (status === 429) return 'rate-limit';
  if (status === 529 || status === 503) return 'overloaded';
  if (status >= 400 && status < 500) return 'bad-request';
  return 'unknown';
}

export function toAiError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof DOMException && e.name === 'AbortError') return new AiError('aborted');
  return new AiError('unknown', e instanceof Error ? e.message : String(e));
}
