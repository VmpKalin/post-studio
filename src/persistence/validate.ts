/** Structural validation of documents read from storage or files (no heavy imports). */
import type { PostDocument } from '@/core/types';

export function isObj(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

export const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Structural check of a document read from an untrusted file. */
export function validateDocument(x: unknown): x is PostDocument {
  if (!isObj(x)) return false;
  if (x.version !== 1 || typeof x.id !== 'string') return false;
  if (!Array.isArray(x.artboards) || !x.artboards.length) return false;
  if (!isObj(x.layers) || !isObj(x.assets)) return false;
  for (const ab of x.artboards as unknown[]) {
    if (!isObj(ab) || typeof ab.id !== 'string') return false;
    if (!isNum(ab.width) || !isNum(ab.height) || ab.width <= 0 || ab.height <= 0) return false;
    if (!Array.isArray(ab.children) || !isObj(ab.background)) return false;
  }
  for (const l of Object.values(x.layers)) {
    if (!isObj(l) || typeof l.id !== 'string' || typeof l.type !== 'string') return false;
    if (typeof l.artboardId !== 'string' || !isObj(l.transform)) return false;
  }
  return true;
}
