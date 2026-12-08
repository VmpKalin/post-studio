/**
 * Internal layer clipboard. Copy / cut keep a JSON snapshot in memory and put a JSON marker on the
 * system clipboard (via the native copy / cut event). Paste listens to the window "paste" event:
 * image files are left to the import module; otherwise our layers are pasted with a 20 px offset.
 */
import type { Draft } from 'immer';
import { descendantsOf, getArtboard } from '@/core/doc';
import { newId } from '@/core/ids';
import { removeLayers, syncGroupBounds } from '@/core/ops';
import { useEditor } from '@/core/store';
import type { Id, Layer, PostDocument } from '@/core/types';
import { t } from '@/i18n';
import { editableIds } from './selection';

export const CLIPBOARD_MARKER = 'poststudio/layers';

export interface ClipboardPayload {
  kind: typeof CLIPBOARD_MARKER;
  /** Unique per copy, to recognize our own marker. */
  copyId: string;
  docId: Id;
  /** Top-level copied ids, bottom -> top. */
  roots: Id[];
  /** Copied layers including group descendants. */
  layers: Layer[];
}

let internal: ClipboardPayload | null = null;
let pasteCount = 0;
let lastCopyAt = 0;
/** Our marker is (believed to be) on the system clipboard. */
let markerOnClipboard = false;

function snapshot(ids: Id[]): ClipboardPayload | null {
  const { doc } = useEditor.getState();
  const order = new Map<Id, number>();
  // Bottom -> top order as in the layer tree.
  const walk = (list: Id[]) => {
    for (const id of list) {
      order.set(id, order.size);
      const l = doc.layers[id];
      if (l?.type === 'group') walk(l.children);
    }
  };
  for (const ab of doc.artboards) walk(ab.children);
  // Drop ids whose ancestor is also copied.
  const set = new Set(ids);
  const roots = ids
    .filter((id) => {
      let p = doc.layers[id]?.parentId ?? null;
      while (p) {
        if (set.has(p)) return false;
        p = doc.layers[p]?.parentId ?? null;
      }
      return !!doc.layers[id];
    })
    .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  if (!roots.length) return null;
  const all = new Set<Id>();
  for (const r of roots) {
    all.add(r);
    for (const d of descendantsOf(doc, r)) all.add(d);
  }
  return {
    kind: CLIPBOARD_MARKER,
    copyId: newId('cp'),
    docId: doc.id,
    roots,
    layers: [...all].map((id) => structuredClone(doc.layers[id]!)),
  };
}

export function copySelection(): boolean {
  const s = useEditor.getState();
  const p = snapshot(s.selection);
  if (!p) return false;
  internal = p;
  pasteCount = 0;
  noteCopy();
  return true;
}

export function cutSelection(): boolean {
  const s = useEditor.getState();
  const ids = editableIds(s.doc, s.selection);
  if (!ids.length || !copySelection()) return false;
  pasteCount = -1; // paste of a cut lands in place
  s.apply(t('editor.history.cut'), (d) => removeLayers(d, ids));
  s.select([]);
  return true;
}

export function hasClipboardLayers(): boolean {
  return !!internal;
}

/** Paste a payload onto the active artboard. Returns the new top-level ids. */
export function pastePayload(p: ClipboardPayload, offset: number): Id[] {
  const s = useEditor.getState();
  const abId = s.activeArtboardId;
  if (!getArtboard(s.doc, abId)) return [];
  const byId = new Map(p.layers.map((l) => [l.id, l]));
  const idMap = new Map<Id, Id>();
  for (const l of p.layers) idMap.set(l.id, newId('l'));
  const out: Id[] = [];
  s.apply(t('editor.history.paste'), (d) => {
    const add = (oldId: Id, parentId: Id | null): Id | null => {
      const src = byId.get(oldId);
      if (!src) return null;
      if (src.type === 'image' && !d.assets[src.assetId]) return null;
      const l = structuredClone(src) as Layer;
      l.id = idMap.get(oldId)!;
      l.artboardId = abId;
      l.parentId = parentId;
      if (p.docId !== d.id) delete l.linkId;
      if (l.type !== 'group') {
        l.transform.x += offset;
        l.transform.y += offset;
      }
      d.layers[l.id] = l as Draft<Layer>;
      if (l.type === 'group') {
        const kids = (src as Extract<Layer, { type: 'group' }>).children;
        const g = d.layers[l.id] as Draft<Extract<Layer, { type: 'group' }>>;
        g.children = [];
        for (const k of kids) {
          const nk = add(k, l.id);
          if (nk) g.children.push(nk);
        }
      }
      return l.id;
    };
    const ab = d.artboards.find((a) => a.id === abId)!;
    for (const r of p.roots) {
      const nid = add(r, null);
      if (nid) {
        ab.children.push(nid);
        out.push(nid);
      }
    }
    syncGroupBounds(d as Draft<PostDocument>, [...idMap.values()]);
  });
  s.select(out);
  return out;
}

export function pasteInternal(): boolean {
  if (!internal) return false;
  pasteCount++;
  return pastePayload(internal, pasteCount * 20).length > 0;
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'range', 'button', 'color', 'file'].includes(el.type);
  }
  return false;
}

function parseMarker(text: string): ClipboardPayload | null {
  if (!text || !text.includes(CLIPBOARD_MARKER)) return null;
  try {
    const v = JSON.parse(text) as ClipboardPayload;
    return v && v.kind === CLIPBOARD_MARKER && Array.isArray(v.layers) && Array.isArray(v.roots) ? v : null;
  } catch {
    return null;
  }
}

let installed = false;

/** Install the copy / cut / paste listeners (idempotent). */
export function installClipboard(target: Window = window): () => void {
  if (installed) return () => {};
  installed = true;

  const onCopyOrCut = (e: ClipboardEvent) => {
    if (isEditableTarget(e.target) || !internal) return;
    // Only when our shortcut just copied something (the native event follows the keydown).
    if (Date.now() - lastCopyAt > 1000) return;
    try {
      e.clipboardData?.setData('text/plain', JSON.stringify(internal));
      e.preventDefault();
      markerOnClipboard = true;
    } catch {
      markerOnClipboard = false;
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    if (isEditableTarget(e.target)) return;
    if (useEditor.getState().ui.dialog) return;
    const dt = e.clipboardData;
    if (dt) {
      // Images are handled by the import module.
      const hasImage =
        [...dt.items].some((i) => i.kind === 'file' && i.type.startsWith('image/')) ||
        [...dt.files].some((f) => f.type.startsWith('image/'));
      if (hasImage) return;
    }
    const text = dt?.getData('text/plain') ?? '';
    const marker = parseMarker(text);
    if (marker) {
      if (internal && marker.copyId === internal.copyId) pasteInternal();
      else {
        internal = marker;
        pasteCount = 0;
        pasteInternal();
      }
      e.preventDefault();
      return;
    }
    // Something else was copied after us: do not paste stale layers over it.
    if (text && markerOnClipboard) return;
    if (internal && pasteInternal()) e.preventDefault();
  };

  target.addEventListener('copy', onCopyOrCut);
  target.addEventListener('cut', onCopyOrCut);
  target.addEventListener('paste', onPaste);
  return () => {
    target.removeEventListener('copy', onCopyOrCut);
    target.removeEventListener('cut', onCopyOrCut);
    target.removeEventListener('paste', onPaste);
    installed = false;
  };
}

/** Remember a copy and make sure the marker reaches the system clipboard. */
function noteCopy(): void {
  lastCopyAt = Date.now();
  markerOnClipboard = false;
  if (internal && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    // Best effort fallback when the native event does not reach us.
    // Runs after the native copy event (which sets the marker synchronously when it fires).
    setTimeout(() => {
      if (markerOnClipboard || !internal) return;
      navigator.clipboard.writeText(JSON.stringify(internal)).then(
        () => (markerOnClipboard = true),
        () => (markerOnClipboard = false),
      );
    }, 50);
  }
}
