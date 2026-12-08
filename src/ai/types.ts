/** Shared types of the AI module (provider clients, prompts, results). Pure, no runtime imports. */
import type { PostCaption } from '@/core/types';

export type ProviderId = 'anthropic' | 'openai';
export type OutputLanguage = PostCaption['language'];
export type Platform = PostCaption['platform'];
export type Effort = 'low' | 'medium' | 'high';

/** An image exactly as it will be sent: JPEG, already downscaled. */
export interface AiImage {
  /** Human readable label shown in the send preview ("Photo 1", "Artboard 2"). */
  label: string;
  mediaType: 'image/jpeg';
  /** Base64 without the data: prefix. */
  base64: string;
  width: number;
  height: number;
  /** Encoded size in bytes. */
  bytes: number;
}

/** One structured request. Providers turn it into their wire format. */
export interface AiRequest {
  /** Short id for logs and tests ("caption", "titlefit", ...). */
  task: string;
  system: string;
  /** The user text prompt (shown in full in the send preview). */
  prompt: string;
  images: AiImage[];
  /** JSON schema of the expected answer (structured output). */
  schema: Record<string, unknown>;
  schemaName: string;
  effort: Effort;
  maxTokens: number;
}

export type AiErrorKind =
  | 'no-key'
  | 'invalid-key'
  | 'permission'
  | 'rate-limit'
  | 'billing'
  | 'network'
  | 'cors'
  | 'timeout'
  | 'aborted'
  | 'refusal'
  | 'truncated'
  | 'model-not-found'
  | 'overloaded'
  | 'too-large'
  | 'bad-request'
  | 'invalid-output'
  | 'webgpu-unavailable'
  | 'unknown';

export class AiError extends Error {
  readonly kind: AiErrorKind;
  /** Extra detail from the provider (not localized), shown small under the main message. */
  readonly detail?: string;
  constructor(kind: AiErrorKind, detail?: string) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'AiError';
    this.kind = kind;
    this.detail = detail;
  }
}

export function isAiError(e: unknown): e is AiError {
  return e instanceof AiError;
}

/* ---------- Results ---------- */

export interface CaptionResult {
  titles: string[];
  post: string;
  hashtags: string[];
}

export interface TitleOptionsResult {
  options: string[];
}

export interface AltTextResult {
  altTexts: string[];
}

export interface PostTitleResult {
  title: string;
}
