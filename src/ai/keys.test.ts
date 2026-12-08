import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  deleteKey,
  getKey,
  getSettings,
  hasKey,
  isProviderReady,
  maskKey,
  setAiStorage,
  setKey,
  subscribeAi,
  updateSettings,
  type KeyValueStorage,
} from './keys';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

let mem: ReturnType<typeof memoryStorage>;
beforeEach(() => {
  mem = memoryStorage();
  setAiStorage(mem);
});
afterEach(() => setAiStorage(undefined));

describe('key storage', () => {
  it('sets, gets and deletes a key per provider', () => {
    expect(getKey('anthropic')).toBe('');
    setKey('anthropic', '  sk-ant-test-123456  ');
    expect(getKey('anthropic')).toBe('sk-ant-test-123456');
    expect(hasKey('anthropic')).toBe(true);
    expect(hasKey('openai')).toBe(false);
    deleteKey('anthropic');
    expect(getKey('anthropic')).toBe('');
    expect([...mem.data.keys()].some((k) => k.includes('anthropic'))).toBe(false);
  });

  it('an empty key deletes the stored one', () => {
    setKey('openai', 'abc');
    setKey('openai', '   ');
    expect(hasKey('openai')).toBe(false);
  });

  it('keeps keys out of the settings object', () => {
    setKey('anthropic', 'sk-secret');
    updateSettings({ language: 'en' });
    const raw = mem.data.get('ps.ai.settings') ?? '';
    expect(raw).not.toContain('sk-secret');
  });

  it('notifies subscribers on changes', () => {
    const cb = vi.fn();
    const off = subscribeAi(cb);
    setKey('anthropic', 'k');
    updateSettings({ language: 'en' });
    deleteKey('anthropic');
    off();
    setKey('anthropic', 'k2');
    expect(cb).toHaveBeenCalledTimes(3);
  });

  it('masks keys', () => {
    expect(maskKey('sk-ant-api03-abcdefgh1234')).toBe('sk-...1234');
    expect(maskKey('short')).toBe('****');
    expect(maskKey('')).toBe('');
  });
});

describe('settings', () => {
  it('returns defaults (Claude Opus 5.5, Ukrainian) and merges updates', () => {
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(getSettings().anthropicModel).toBe('claude-opus-5-5');
    updateSettings({ anthropicModel: 'claude-haiku-5-5', language: 'en' });
    expect(getSettings()).toMatchObject({
      anthropicModel: 'claude-haiku-5-5',
      language: 'en',
      provider: 'anthropic',
    });
  });

  it('repairs invalid stored values', () => {
    mem.setItem('ps.ai.settings', JSON.stringify({ provider: 'x', language: 'de', anthropicModel: '' }));
    expect(getSettings()).toMatchObject({
      provider: 'anthropic',
      language: 'uk',
      anthropicModel: 'claude-opus-5-5',
    });
    mem.setItem('ps.ai.settings', '{not json');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('knows when the active provider is ready', () => {
    expect(isProviderReady()).toBe(false);
    setKey('anthropic', 'k');
    expect(isProviderReady()).toBe(true);
    updateSettings({ provider: 'openai' });
    setKey('openai', 'k');
    expect(isProviderReady()).toBe(false); // base URL and model missing
    updateSettings({ openaiBaseUrl: 'http://localhost:11434/v1', openaiModel: 'llama3' });
    expect(isProviderReady()).toBe(true);
  });
});
