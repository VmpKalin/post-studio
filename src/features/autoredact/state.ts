/**
 * Auto-redact session state (UI only, not in the document or history).
 */
import { create } from 'zustand';
import type { EffectKind, Id } from '@/core/types';
import type { Suggestion, SuggestionStatus } from '@/smart/redact/suggestions';

export type Phase = 'idle' | 'consent' | 'loading' | 'reading' | 'faces' | 'done' | 'error';

export interface Prefs {
  /** Read text (OCR) and look for emails, phones, keys, ... */
  text: boolean;
  faces: boolean;
  /** Also suggest person names (heuristic, more false positives). */
  names: boolean;
  textStyle: EffectKind;
  faceStyle: EffectKind;
}

export const DEFAULT_PREFS: Prefs = {
  text: true,
  faces: true,
  names: true,
  textStyle: 'redact',
  faceStyle: 'blur',
};

export interface Target {
  artboardId: Id;
  /** Image layer being scanned, or null for the whole artboard. */
  layerId: Id | null;
}

export interface AutoredactState {
  phase: Phase;
  /** 0..1 for the current phase, null when unknown. */
  progress: number | null;
  /** i18n key of the error shown in phase 'error'. */
  errorKey: string | null;
  /** i18n key of a non-fatal note (e.g. faces skipped). */
  noteKey: string | null;
  target: Target | null;
  suggestions: Suggestion[];
  hoverId: string | null;
  prefs: Prefs;
}

const PREFS_KEY = 'ps.autoredact.prefs';

function readPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>;
    return { ...DEFAULT_PREFS, ...raw };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const useAutoredact = create<AutoredactState>(() => ({
  phase: 'idle',
  progress: null,
  errorKey: null,
  noteKey: null,
  target: null,
  suggestions: [],
  hoverId: null,
  prefs: readPrefs(),
}));

export const ar = () => useAutoredact.getState();
const set = useAutoredact.setState;

export function setPrefs(patch: Partial<Prefs>): void {
  const prefs = { ...ar().prefs, ...patch };
  set({ prefs });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export function resetSession(): void {
  set({
    phase: 'idle',
    progress: null,
    errorKey: null,
    noteKey: null,
    target: null,
    suggestions: [],
    hoverId: null,
  });
}

export function setHover(id: string | null): void {
  if (ar().hoverId !== id) set({ hoverId: id });
}

/** Click on a box or list row: pending / rejected -> accepted, accepted -> rejected. */
export function toggleSuggestion(id: string): void {
  set({
    suggestions: ar().suggestions.map((s) =>
      s.id === id ? { ...s, status: s.status === 'accepted' ? 'rejected' : 'accepted' } : s,
    ),
  });
}

export function setSuggestionStatus(id: string, status: SuggestionStatus): void {
  set({ suggestions: ar().suggestions.map((s) => (s.id === id ? { ...s, status } : s)) });
}

export function setAllStatus(status: SuggestionStatus): void {
  set({ suggestions: ar().suggestions.map((s) => ({ ...s, status })) });
}

export function countAccepted(list: Suggestion[]): number {
  return list.reduce((n, s) => n + (s.status === 'accepted' ? 1 : 0), 0);
}

export const isBusy = (p: Phase) => p === 'consent' || p === 'loading' || p === 'reading' || p === 'faces';
