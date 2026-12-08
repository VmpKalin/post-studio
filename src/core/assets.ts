/**
 * Runtime asset registry: original Blobs, proxy bitmaps for editing, full bitmaps on demand for export.
 * Owned by the persistence/assets module. The renderer only depends on `getProxy` / `loadFull` / `releaseFull`.
 *
 * Phase 0 version: main-thread decode. To be replaced by a worker-based decoder and IndexedDB storage.
 */
import { newId } from './ids';
import type { AssetMeta, Id } from './types';

export const PROXY_MAX_SIDE = 2048;

interface Entry {
  meta: AssetMeta;
  blob: Blob;
  proxy: ImageBitmap | null;
  proxyPromise: Promise<ImageBitmap> | null;
  full: ImageBitmap | null;
  fullRefs: number;
}

const entries = new Map<Id, Entry>();
const listeners = new Set<() => void>();

/** Called whenever a proxy finishes decoding, so views can re-render. */
export function onAssetsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit() {
  listeners.forEach((l) => l());
}

export function hasAsset(id: Id): boolean {
  return entries.has(id);
}

export function getAssetBlob(id: Id): Blob | null {
  return entries.get(id)?.blob ?? null;
}

export function getAssetMeta(id: Id): AssetMeta | null {
  return entries.get(id)?.meta ?? null;
}

/** Register an already known asset (e.g. loaded from IndexedDB). Proxy decodes lazily. */
export function registerAsset(meta: AssetMeta, blob: Blob): void {
  if (entries.has(meta.id)) return;
  entries.set(meta.id, { meta, blob, proxy: null, proxyPromise: null, full: null, fullRefs: 0 });
}

async function decodeProxy(blob: Blob, w: number, h: number): Promise<ImageBitmap> {
  const s = Math.min(1, PROXY_MAX_SIDE / Math.max(w, h));
  if (s >= 1) return createImageBitmap(blob);
  return createImageBitmap(blob, {
    resizeWidth: Math.round(w * s),
    resizeHeight: Math.round(h * s),
    resizeQuality: 'high',
  });
}

/** Sync access for the renderer. Returns null (and starts decoding) when not ready. */
export function getProxy(id: Id): ImageBitmap | null {
  const e = entries.get(id);
  if (!e) return null;
  if (e.proxy) return e.proxy;
  void ensureProxy(id);
  return null;
}

export function ensureProxy(id: Id): Promise<ImageBitmap> {
  const e = entries.get(id);
  if (!e) return Promise.reject(new Error(`Unknown asset ${id}`));
  if (e.proxy) return Promise.resolve(e.proxy);
  if (!e.proxyPromise) {
    e.proxyPromise = decodeProxy(e.blob, e.meta.width, e.meta.height).then((bmp) => {
      e.proxy = bmp;
      emit();
      return bmp;
    });
  }
  return e.proxyPromise;
}

/** Full resolution bitmap for export. Pair every call with releaseFull. */
export async function loadFull(id: Id): Promise<ImageBitmap> {
  const e = entries.get(id);
  if (!e) throw new Error(`Unknown asset ${id}`);
  e.fullRefs++;
  if (!e.full) e.full = await createImageBitmap(e.blob);
  return e.full;
}

export function getFull(id: Id): ImageBitmap | null {
  return entries.get(id)?.full ?? null;
}

export function releaseFull(id: Id): void {
  const e = entries.get(id);
  if (!e) return;
  e.fullRefs = Math.max(0, e.fullRefs - 1);
  if (e.fullRefs === 0 && e.full) {
    e.full.close();
    e.full = null;
  }
}

/** Decode a file, register it and return its meta. */
export async function ingestFile(file: Blob, name = 'image'): Promise<AssetMeta> {
  const probe = await createImageBitmap(file);
  const meta: AssetMeta = {
    id: newId('a'),
    name: (file as File).name ?? name,
    mime: file.type || 'image/png',
    width: probe.width,
    height: probe.height,
    bytes: file.size,
  };
  probe.close();
  registerAsset(meta, file);
  await ensureProxy(meta.id);
  return meta;
}

/** Drop runtime data for assets not in the keep set (project closed). */
export function releaseAssets(keep: Set<Id> = new Set()): void {
  for (const [id, e] of entries) {
    if (keep.has(id)) continue;
    e.proxy?.close();
    e.full?.close();
    entries.delete(id);
  }
}
