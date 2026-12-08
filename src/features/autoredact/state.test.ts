import { beforeEach, describe, expect, it } from 'vitest';
import type { Suggestion } from '@/smart/redact/suggestions';
import {
  ar,
  countAccepted,
  resetSession,
  setAllStatus,
  setPrefs,
  setSuggestionStatus,
  toggleSuggestion,
  useAutoredact,
} from './state';

const s = (id: string): Suggestion => ({
  id,
  kind: 'email',
  text: 'a@b.co',
  box: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
  confidence: 0.9,
  status: 'pending',
});

describe('autoredact session state', () => {
  beforeEach(() => {
    resetSession();
    useAutoredact.setState({ phase: 'done', suggestions: [s('a'), s('b'), s('c')] });
  });

  it('toggles a suggestion between accepted and rejected', () => {
    toggleSuggestion('a');
    expect(ar().suggestions[0]!.status).toBe('accepted');
    toggleSuggestion('a');
    expect(ar().suggestions[0]!.status).toBe('rejected');
    toggleSuggestion('a');
    expect(ar().suggestions[0]!.status).toBe('accepted');
  });

  it('accepts or rejects everything at once', () => {
    setSuggestionStatus('b', 'rejected');
    setAllStatus('accepted');
    expect(countAccepted(ar().suggestions)).toBe(3);
    setAllStatus('rejected');
    expect(countAccepted(ar().suggestions)).toBe(0);
  });

  it('persists style preferences', () => {
    setPrefs({ faceStyle: 'pixelate' });
    expect(ar().prefs.faceStyle).toBe('pixelate');
    expect(JSON.parse(localStorage.getItem('ps.autoredact.prefs') ?? '{}').faceStyle).toBe('pixelate');
  });

  it('reset clears the session but keeps preferences', () => {
    setPrefs({ textStyle: 'blur' });
    resetSession();
    expect(ar().phase).toBe('idle');
    expect(ar().suggestions).toEqual([]);
    expect(ar().prefs.textStyle).toBe('blur');
  });
});
