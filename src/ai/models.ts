/**
 * Request options per Claude model. Pure, so the choice of parameters is unit tested.
 *
 * - Thinking: adaptive on every current model listed here (Opus 5.5 cannot disable it).
 * - Effort: set explicitly because the default differs per model (medium on Opus 5.5 and Haiku 5.5).
 * - Refusal fallback: server-side `fallbacks: "default"` (beta server-side-fallback-2026-07-01) on the models
 *   that support it; Haiku 5.5 has no server-side fallback, so it is not sent there.
 * - Unknown (custom) model ids get none of these, so an older model does not reject the request.
 */
import type { Effort } from './types';

export interface ClaudeModelCaps {
  adaptiveThinking: boolean;
  effort: boolean;
  serverFallback: boolean;
}

const CAPS: Record<string, ClaudeModelCaps> = {
  'claude-opus-5-5': { adaptiveThinking: true, effort: true, serverFallback: true },
  'claude-sonnet-5-5': { adaptiveThinking: true, effort: true, serverFallback: true },
  'claude-haiku-5-5': { adaptiveThinking: true, effort: true, serverFallback: false },
  'claude-fable-5-2': { adaptiveThinking: true, effort: true, serverFallback: true },
  'claude-opus-5': { adaptiveThinking: true, effort: true, serverFallback: true },
};

const NONE: ClaudeModelCaps = { adaptiveThinking: false, effort: false, serverFallback: false };

export function claudeCaps(model: string): ClaudeModelCaps {
  return CAPS[model.trim()] ?? NONE;
}

export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** The model-dependent part of a Messages request. */
export function claudeRequestOptions(model: string, effort: Effort) {
  const caps = claudeCaps(model);
  return {
    thinking: caps.adaptiveThinking ? ({ type: 'adaptive' } as const) : undefined,
    effort: caps.effort ? effort : undefined,
    betas: caps.serverFallback ? [FALLBACK_BETA] : undefined,
    fallbacks: caps.serverFallback ? ('default' as const) : undefined,
  };
}
