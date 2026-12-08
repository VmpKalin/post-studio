import { initializeDocument } from '@/plugins/registry';
/**
 * Project session: open the last project (or keep the fresh one) on start, autosave on change,
 * thumbnails, asset storage, project switching.
 *
 * The project id is always `doc.id`. Any `load(doc)` with a new id (from here or from other modules)
 * is treated as a project switch: the previous project is flushed and its bitmaps are released.
 */
import { History } from '@/core/history';
import { releaseAssets, registerAsset, setAssetStorage } from '@/core/assets';
import { clearRenderCaches } from '@/render';
import { useEditor, type EditorState } from '@/core/store';
import type { AssetMeta, Id, PostDocument } from '@/core/types';
import { t } from '@/i18n';
import { registerIoShortcuts } from '@/ui/import/shortcuts';
import { validateDocument } from './validate';
import { isQuotaError, isStorageAvailable, getDB } from './db';
import * as repo from './repo';
import { startPwa } from './pwa';
import { renderThumbnail } from './thumbs';

export const AUTOSAVE_DELAY_MS = 800;
export const THUMB_INTERVAL_MS = 5000;

let storageOk = false;
let initialized = false;

/** Project id with unsaved changes (the current one), or null. */
let dirtyId: Id | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Serialize writes so they never interleave. */
let writeChain: Promise<void> = Promise.resolve();
/** Projects deleted in this session: never write them again. */
const deleted = new Set<Id>();
/** Set while openProject() loads a project whose assets it registered itself. */
let switchingTo: Id | null = null;

let lastThumbAt = 0;
let thumbTimer: ReturnType<typeof setTimeout> | null = null;
let thumbDirtyId: Id | null = null;

let lastErrorToastAt = 0;

/* ---------- Status ---------- */

export function isPersistenceAvailable(): boolean {
  return storageOk;
}

export function currentProjectId(): Id {
  return useEditor.getState().doc.id;
}

function errorToast(text: string) {
  const now = Date.now();
  if (now - lastErrorToastAt < 15000) return;
  lastErrorToastAt = now;
  useEditor.getState().toast(text, 'error');
}

export function reportStorageError(err: unknown): void {
  if (isQuotaError(err)) errorToast(t('io.errors.storageFull'));
  else {
    console.warn('[persistence]', err);
    errorToast(t('io.errors.saveFailed'));
  }
}

let persistAsked = false;
/** Ask the browser not to evict our data (once). */
export function requestPersistentStorage(): void {
  if (persistAsked) return;
  persistAsked = true;
  try {
    if (localStorage.getItem('ps.persistAsked')) return;
    localStorage.setItem('ps.persistAsked', '1');
  } catch {
    /* ignore */
  }
  void navigator.storage?.persist?.().catch(() => false);
}

/* ---------- Saving ---------- */

interface Snapshot {
  doc: PostDocument;
  history: History;
}

function enqueueWrite(snap: Snapshot): Promise<void> {
  const history = snap.history.toJSON();
  const doc = snap.doc;
  writeChain = writeChain
    .then(async () => {
      if (!storageOk || deleted.has(doc.id)) return;
      await repo.writeProject(doc, history);
      scheduleThumb(doc.id);
    })
    .catch(reportStorageError);
  return writeChain;
}

function scheduleSave(id: Id) {
  dirtyId = id;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), AUTOSAVE_DELAY_MS);
}

/** Write pending changes of the current project now. Resolves when written. */
export function flushSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const s = useEditor.getState();
  if (dirtyId && dirtyId === s.doc.id) {
    dirtyId = null;
    return enqueueWrite({ doc: s.doc, history: s.history });
  }
  dirtyId = null;
  return writeChain;
}

/** Forget unsaved changes of a project (it is being deleted). */
export function discardProject(id: Id): void {
  deleted.add(id);
  if (dirtyId === id) {
    dirtyId = null;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
  }
}

/* ---------- Thumbnails ---------- */

function scheduleThumb(id: Id) {
  thumbDirtyId = id;
  if (thumbTimer) return;
  const wait = Math.max(0, lastThumbAt + THUMB_INTERVAL_MS - Date.now());
  thumbTimer = setTimeout(() => {
    thumbTimer = null;
    void generateThumb();
  }, wait);
}

async function generateThumb() {
  const doc = useEditor.getState().doc;
  if (!thumbDirtyId || thumbDirtyId !== doc.id || deleted.has(doc.id)) return;
  thumbDirtyId = null;
  lastThumbAt = Date.now();
  try {
    const blob = await renderThumbnail(doc);
    if (blob && !deleted.has(doc.id)) await repo.writeThumb(doc.id, blob);
  } catch (err) {
    if (isQuotaError(err)) reportStorageError(err);
    // Thumbnails are best effort otherwise.
  }
}

/* ---------- Assets ---------- */

setAssetStorage({
  async put(meta: AssetMeta, blob: Blob) {
    if (!storageOk) return;
    requestPersistentStorage();
    try {
      await repo.writeAsset(currentProjectId(), meta, blob);
    } catch (err) {
      reportStorageError(err);
    }
  },
});

/* ---------- Opening projects ---------- */

async function loadRecord(id: Id): Promise<boolean> {
  const rec = await repo.readProject(id);
  if (!rec || !validateDocument(rec.doc)) return false;
  const [serialized, assets] = await Promise.all([
    repo.readHistory(id).catch(() => undefined),
    repo.readAssets(id).catch(() => []),
  ]);
  let history: History;
  try {
    history = History.fromJSON(serialized);
  } catch {
    history = new History();
  }
  releaseAssets();
  clearRenderCaches();
  for (const a of assets) registerAsset(a.meta, a.blob);
  switchingTo = rec.doc.id;
  try {
    useEditor.getState().load(rec.doc, history);
  } finally {
    switchingTo = null;
  }
  const s = useEditor.getState();
  if (s.activeToolId !== 'select') s.setTool('select');
  // Imported or legacy projects may lack a thumbnail.
  void repo.readThumb(id).then(
    (b) => (b ? undefined : scheduleThumb(id)),
    () => undefined,
  );
  return true;
}

/** Save the current project and open another one from storage. */
export async function openProject(id: Id): Promise<boolean> {
  if (!storageOk) return false;
  if (id === currentProjectId()) return true;
  await flushSave();
  return loadRecord(id);
}

/** Replace the current document with a brand new one (saved immediately so it shows in the list). */
export async function startNewDocument(doc: PostDocument): Promise<void> {
  await flushSave();
  useEditor.getState().load(doc);
  await flushSave();
}

/* ---------- Store subscription ---------- */

function onStoreChange(s: EditorState, prev: EditorState) {
  if (s.doc === prev.doc) return;
  if (s.doc.id !== prev.doc.id) {
    // Project switch. Flush the previous project if it had pending changes.
    if (dirtyId === prev.doc.id) {
      dirtyId = null;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      void enqueueWrite({ doc: prev.doc, history: prev.history });
    }
    lastThumbAt = 0;
    if (switchingTo !== s.doc.id) {
      // Loaded by another module (e.g. new project): release bitmaps the new doc does not use and save it.
      releaseAssets(new Set(Object.keys(s.doc.assets)));
      clearRenderCaches();
      scheduleSave(s.doc.id);
    }
    return;
  }
  scheduleSave(s.doc.id);
}

/* ---------- Init ---------- */

/** First launch: run doc initializers (brand kit) on the empty startup document. */
function applyInitializersToFreshDoc(): void {
  const s = useEditor.getState();
  const next = initializeDocument(s.doc);
  if (next !== s.doc) s.load(next);
}

export async function initPersistence(): Promise<void> {
  if (initialized) return;
  initialized = true;
  registerIoShortcuts();
  void startPwa();

  if (isStorageAvailable()) {
    try {
      await getDB();
      storageOk = true;
    } catch (err) {
      console.warn('[persistence] IndexedDB unavailable', err);
    }
  }
  if (!storageOk) {
    applyInitializersToFreshDoc();
    useEditor.getState().toast(t('io.errors.storageUnavailable'), 'error');
  } else {
    try {
      const latest = await repo.readLatestProject();
      if (latest) await loadRecord(latest.id);
      else applyInitializersToFreshDoc();
    } catch (err) {
      console.warn('[persistence] could not open the last project', err);
    }
  }

  useEditor.subscribe(onStoreChange);

  const flushOnHide = () => {
    if (document.visibilityState === 'hidden') void flushSave();
  };
  document.addEventListener('visibilitychange', flushOnHide);
  window.addEventListener('pagehide', () => void flushSave());
}
