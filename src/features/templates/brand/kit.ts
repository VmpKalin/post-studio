/**
 * Brand kit persistence (localStorage, this browser only) and the doc initializer that gives every new
 * post the brand background and handle. Deliberately tiny: it is imported at startup.
 * The logo image is a Blob in IndexedDB (logoStore.ts, lazy).
 */
import type { PostDocument } from '@/core/types';

export const BRAND_KIT_KEY = 'ps.brandKit';

/** Minimal view of the stored kit needed at startup (full validation lives in src/templates/brand.ts). */
interface StoredKitHead {
  enabled?: boolean;
  handle?: string;
  palette?: string[];
}

const HEX = /^#[0-9a-f]{6}$/i;

export function readStoredKit(storage: Pick<Storage, 'getItem'> | null = safeStorage()): unknown {
  try {
    const raw = storage?.getItem(BRAND_KIT_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeStoredKit(
  kit: unknown,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): boolean {
  try {
    storage?.setItem(BRAND_KIT_KEY, JSON.stringify(kit));
    return !!storage;
  } catch {
    return false;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * New documents get the brand handle and the brand background on empty artboards with a plain
 * background. Without a saved (enabled) kit the document is returned unchanged.
 */
export function applyBrandToNewDoc(doc: PostDocument, stored: unknown): PostDocument {
  if (!stored || typeof stored !== 'object') return doc;
  const kit = stored as StoredKitHead;
  if (kit.enabled !== true) return doc;
  const handle = typeof kit.handle === 'string' ? kit.handle.trim() : '';
  const bg =
    Array.isArray(kit.palette) && typeof kit.palette[0] === 'string' && HEX.test(kit.palette[0])
      ? kit.palette[0]
      : null;
  if (!handle && !bg) return doc;
  return {
    ...doc,
    settings: { ...doc.settings, ...(handle ? { handle } : {}) },
    artboards: doc.artboards.map((ab) =>
      bg && ab.children.length === 0 && ab.background.type === 'solid'
        ? { ...ab, background: { type: 'solid', color: bg } }
        : ab,
    ),
  };
}

/** The registered DocInitializer. */
export function brandDocInitializer(doc: PostDocument): PostDocument {
  return applyBrandToNewDoc(doc, readStoredKit());
}
