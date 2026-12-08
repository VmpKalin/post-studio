/**
 * Tiny i18n. Dictionaries are nested JSON objects; keys are dot paths ("layers.title").
 * Interpolation: "{name}". Plurals: key with ".one" / ".few" / ".many" / ".other" children and a {count} param.
 * Add a language by dropping `<lang>.json` into ./locales with the same keys as uk.json.
 */
import { useSyncExternalStore } from 'react';
import uk from './locales/uk.json';

type Dict = { [k: string]: string | Dict };

const loaders = import.meta.glob<{ default: Dict }>(['./locales/*.json', '!./locales/uk.json']);

/**
 * Parallel module work: a module may keep its strings in ./parts/<module>.json (Ukrainian) and
 * ./parts/<module>.<lang>.json (other languages). They are deep-merged here and folded into the
 * locale files at integration time.
 */
const parts = import.meta.glob<{ default: Dict }>('./parts/*.json', { eager: true });

function deepMerge(a: Dict, b: Dict): Dict {
  const out: Dict = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    out[k] = typeof v === 'object' && typeof cur === 'object' ? deepMerge(cur, v) : v;
  }
  return out;
}

function partsFor(language: string): Dict[] {
  return Object.entries(parts)
    .filter(([path]) => {
      const m = /\/[^/.]+(?:\.([a-z]{2}))?\.json$/.exec(path);
      return (m?.[1] ?? 'uk') === language;
    })
    .map(([, mod]) => mod.default);
}

const dicts: Record<string, Dict> = { uk: partsFor('uk').reduce(deepMerge, uk as Dict) };
let lang = 'uk';
const listeners = new Set<() => void>();

export const DEFAULT_LANG = 'uk';

export function availableLanguages(): string[] {
  return ['uk', ...Object.keys(loaders).map((p) => p.replace('./locales/', '').replace('.json', ''))];
}

export async function setLanguage(next: string): Promise<void> {
  if (!dicts[next]) {
    const loader = loaders[`./locales/${next}.json`];
    if (!loader) return;
    dicts[next] = partsFor(next).reduce(deepMerge, (await loader()).default);
  }
  lang = next;
  try {
    localStorage.setItem('ps.lang', next);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

export function getLanguage(): string {
  return lang;
}

function lookup(d: Dict | undefined, key: string): string | Dict | undefined {
  let cur: string | Dict | undefined = d;
  for (const part of key.split('.')) {
    if (!cur || typeof cur === 'string') return undefined;
    cur = cur[part];
  }
  return cur;
}

function pluralForm(l: string, n: number): string {
  try {
    return new Intl.PluralRules(l).select(n);
  } catch {
    return n === 1 ? 'one' : 'other';
  }
}

export type TParams = Record<string, string | number>;

export function t(key: string, params?: TParams): string {
  let v = lookup(dicts[lang], key) ?? lookup(dicts[DEFAULT_LANG], key);
  if (v && typeof v === 'object' && params && typeof params.count === 'number') {
    const form = pluralForm(lang, params.count);
    v = (v[form] as string | undefined) ?? (v.other as string | undefined) ?? (v.many as string | undefined);
  }
  if (typeof v !== 'string') {
    if (import.meta.env.DEV) console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  return params ? v.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`)) : v;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Re-render on language change. */
export function useT(): typeof t {
  useSyncExternalStore(subscribe, getLanguage, getLanguage);
  return t;
}

export async function initI18n(): Promise<void> {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('ps.lang');
  } catch {
    /* ignore */
  }
  if (saved && saved !== lang) await setLanguage(saved);
  document.documentElement.lang = lang;
}
