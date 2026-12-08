/**
 * AI settings and API keys. Stored only in this browser's localStorage, never in the document, never sent
 * anywhere except to the provider the user chose. Every key has its own delete.
 */
import type { OutputLanguage, ProviderId } from './types';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/** Claude models offered in settings. Any other id can be typed in as a custom model. */
export const ANTHROPIC_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;

export interface AiSettings {
  provider: ProviderId;
  anthropicModel: string;
  openaiBaseUrl: string;
  openaiModel: string;
  language: OutputLanguage;
  /** The user enabled the experimental on-device model. */
  localEnabled: boolean;
}

export const DEFAULT_SETTINGS: AiSettings = {
  provider: 'anthropic',
  anthropicModel: DEFAULT_ANTHROPIC_MODEL,
  openaiBaseUrl: '',
  openaiModel: '',
  language: 'uk',
  localEnabled: false,
};

const SETTINGS_KEY = 'ps.ai.settings';
const KEY_PREFIX = 'ps.ai.key.';

/** Minimal storage interface so tests can pass an in-memory map. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

let storage: KeyValueStorage | null | undefined;
const store = (): KeyValueStorage | null => (storage === undefined ? (storage = defaultStorage()) : storage);

/** Replace the storage (tests). Pass undefined to go back to localStorage. */
export function setAiStorage(s: KeyValueStorage | null | undefined): void {
  storage = s;
  version++;
  emit();
}

/* ---------- Change notifications (for useSyncExternalStore) ---------- */

const listeners = new Set<() => void>();
let version = 0;
function emit(): void {
  listeners.forEach((l) => l());
}
export function subscribeAi(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
/** Changes on every settings or key change. */
export function aiVersion(): number {
  return version;
}
function changed(): void {
  version++;
  emit();
}

/* ---------- Settings ---------- */

export function getSettings(): AiSettings {
  const raw = safeGet(SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    const s = { ...DEFAULT_SETTINGS, ...parsed };
    if (s.provider !== 'anthropic' && s.provider !== 'openai') s.provider = 'anthropic';
    if (s.language !== 'uk' && s.language !== 'en') s.language = 'uk';
    if (typeof s.anthropicModel !== 'string' || !s.anthropicModel.trim())
      s.anthropicModel = DEFAULT_ANTHROPIC_MODEL;
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function updateSettings(patch: Partial<AiSettings>): AiSettings {
  const next = { ...getSettings(), ...patch };
  safeSet(SETTINGS_KEY, JSON.stringify(next));
  changed();
  return next;
}

/* ---------- Keys ---------- */

export function getKey(provider: ProviderId): string {
  return (safeGet(KEY_PREFIX + provider) ?? '').trim();
}

export function setKey(provider: ProviderId, key: string): void {
  const k = key.trim();
  if (!k) deleteKey(provider);
  else {
    safeSet(KEY_PREFIX + provider, k);
    changed();
  }
}

export function deleteKey(provider: ProviderId): void {
  try {
    store()?.removeItem(KEY_PREFIX + provider);
  } catch {
    /* ignore */
  }
  changed();
}

export function hasKey(provider: ProviderId): boolean {
  return !!getKey(provider);
}

/** The active provider is usable: it has a key (and for the OpenAI-compatible one, a base URL and model). */
export function isProviderReady(s: AiSettings = getSettings()): boolean {
  if (s.provider === 'anthropic') return hasKey('anthropic');
  return hasKey('openai') && !!s.openaiBaseUrl.trim() && !!s.openaiModel.trim();
}

/** Show the last 4 characters only. */
export function maskKey(key: string): string {
  if (!key) return '';
  return key.length <= 8 ? '****' : `${key.slice(0, 3)}...${key.slice(-4)}`;
}

function safeGet(k: string): string | null {
  try {
    return store()?.getItem(k) ?? null;
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string): void {
  try {
    store()?.setItem(k, v);
  } catch {
    /* quota or private mode: the key just is not remembered */
  }
}
