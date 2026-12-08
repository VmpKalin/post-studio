/**
 * Runtime asset registry: original Blobs, proxy bitmaps for editing, full bitmaps on demand for export.
 * Owned by the persistence/assets module. The renderer only depends on `getProxy` / `ensureProxy` /
 * `loadFull` / `getFull` / `releaseFull`.
 *
 * Decoding runs in a small worker pool (src/workers/decodeClient.ts) with a concurrency limit, so many
 * large photos never block the UI. Proxies have a long side of at most PROXY_MAX_SIDE px; full-resolution
 * bitmaps are reference counted and closed when the last user releases them.
 *
 * Storage is pluggable (`setAssetStorage`) so this module does not depend on IndexedDB.
 */
import { newId } from './ids';
import type { AssetMeta, Id } from './types';
import { decodeImage } from '@/workers/decodeClient';

export const PROXY_MAX_SIDE = 2048;
/** Files above this size are rejected before decoding. */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
/** Images above this pixel count are rejected (memory). */
export const MAX_PIXELS = 120_000_000;

interface Entry {
  meta: AssetMeta;
  blob: Blob;
  proxy: ImageBitmap | null;
  proxyPromise: Promise<ImageBitmap> | null;
  full: ImageBitmap | null;
  fullPromise: Promise<ImageBitmap> | null;
  fullRefs: number;
}

const entries = new Map<Id, Entry>();
const listeners = new Set<() => void>();

/** Called whenever a proxy finishes decoding (or assets are released), so views can re-render. */
export function onAssetsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit() {
  listeners.forEach((l) => l());
}

/* ---------- Storage hook ---------- */

export interface AssetStorage {
  /** Persist an ingested original. Errors are handled (and reported) by the storage itself. */
  put(meta: AssetMeta, blob: Blob): Promise<void>;
}

let storage: AssetStorage | null = null;

export function setAssetStorage(s: AssetStorage | null): void {
  storage = s;
}

/* ---------- Errors and validation ---------- */

export type AssetErrorCode =
  'not-image' | 'unsupported' | 'heic-unsupported' | 'too-large' | 'too-many-pixels' | 'decode-failed';

export class AssetError extends Error {
  readonly code: AssetErrorCode;
  readonly fileName: string;
  constructor(code: AssetErrorCode, fileName: string, message?: string) {
    super(message ?? code);
    this.name = 'AssetError';
    this.code = code;
    this.fileName = fileName;
  }
}

const ascii = (b: Uint8Array, from: number, len: number) =>
  String.fromCharCode(...b.subarray(from, from + len));

/** Detect a raster image type from the first bytes. Returns a MIME type or null. */
export function sniffImageType(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png';
  if (ascii(b, 0, 4) === 'GIF8') return 'image/gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'].includes(brand)) return 'image/heic';
    if (brand === 'mif1' || brand === 'msf1') {
      // Generic HEIF brand: look at compatible brands.
      const rest = ascii(b, 16, Math.min(32, b.length - 16));
      return rest.includes('avif') ? 'image/avif' : 'image/heif';
    }
  }
  return null;
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp)$/i;

/** Cheap check before reading bytes: is this file plausibly an image we can try? */
export function looksLikeImageFile(file: { name: string; type: string }): boolean {
  if (file.type === 'image/svg+xml') return false;
  if (file.type.startsWith('image/')) return true;
  return IMAGE_EXT.test(file.name);
}

export function extensionForMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/heic':
      return 'heic';
    case 'image/heif':
      return 'heif';
    case 'image/bmp':
      return 'bmp';
    default:
      return 'bin';
  }
}

/* ---------- Registry ---------- */

export function hasAsset(id: Id): boolean {
  return entries.has(id);
}

export function listAssetIds(): Id[] {
  return [...entries.keys()];
}

export function getAssetBlob(id: Id): Blob | null {
  return entries.get(id)?.blob ?? null;
}

export function getAssetMeta(id: Id): AssetMeta | null {
  return entries.get(id)?.meta ?? null;
}

/** Register an already known asset (e.g. loaded from IndexedDB). Proxy decodes lazily. */
export function registerAsset(meta: AssetMeta, blob: Blob, proxy: ImageBitmap | null = null): void {
  const cur = entries.get(meta.id);
  if (cur) {
    if (proxy && !cur.proxy) {
      cur.proxy = proxy;
      emit();
    } else proxy?.close();
    return;
  }
  entries.set(meta.id, {
    meta,
    blob,
    proxy,
    proxyPromise: null,
    full: null,
    fullPromise: null,
    fullRefs: 0,
  });
  if (proxy) emit();
}

/** Sync access for the renderer. Returns null (and starts decoding) when not ready. */
export function getProxy(id: Id): ImageBitmap | null {
  const e = entries.get(id);
  if (!e) return null;
  if (e.proxy) return e.proxy;
  void ensureProxy(id).catch(() => {
    /* reported elsewhere; the renderer just skips the image */
  });
  return null;
}

export function ensureProxy(id: Id): Promise<ImageBitmap> {
  const e = entries.get(id);
  if (!e) return Promise.reject(new Error(`Unknown asset ${id}`));
  if (e.proxy) return Promise.resolve(e.proxy);
  if (!e.proxyPromise) {
    e.proxyPromise = decodeImage(e.blob, 'proxy', PROXY_MAX_SIDE).then(
      ({ bitmap }) => {
        if (entries.get(id) !== e) {
          // Released while decoding (project closed).
          bitmap.close();
          throw new Error(`Asset ${id} was released`);
        }
        e.proxy = bitmap;
        e.proxyPromise = null;
        emit();
        return bitmap;
      },
      (err: unknown) => {
        e.proxyPromise = null;
        throw err;
      },
    );
  }
  return e.proxyPromise;
}

/** Full resolution bitmap for export. Pair every call with releaseFull. */
export async function loadFull(id: Id): Promise<ImageBitmap> {
  const e = entries.get(id);
  if (!e) throw new Error(`Unknown asset ${id}`);
  e.fullRefs++;
  if (e.full) return e.full;
  if (!e.fullPromise) {
    e.fullPromise = decodeImage(e.blob, 'full').then(
      ({ bitmap }) => {
        e.fullPromise = null;
        if (entries.get(id) !== e || e.fullRefs === 0) {
          bitmap.close();
          throw new Error(`Asset ${id} was released`);
        }
        e.full = bitmap;
        return bitmap;
      },
      (err: unknown) => {
        e.fullPromise = null;
        throw err;
      },
    );
  }
  try {
    return await e.fullPromise;
  } catch (err) {
    e.fullRefs = Math.max(0, e.fullRefs - 1);
    throw err;
  }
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

/* ---------- Ingest ---------- */

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '') || name;
}

/** Validate, decode (worker), register and persist one file. */
export async function ingestFile(file: Blob, name = 'image'): Promise<AssetMeta> {
  const fileName = (file as File).name || name;
  if (file.size > MAX_FILE_BYTES) throw new AssetError('too-large', fileName);
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const sniffed = sniffImageType(head);
  if (!sniffed) {
    if (!looksLikeImageFile({ name: fileName, type: file.type })) throw new AssetError('not-image', fileName);
    // Unknown signature but image-like name/type: let the browser try.
  }
  const mime = sniffed ?? (file.type || 'image/png');
  let decoded;
  try {
    decoded = await decodeImage(file, 'proxy', PROXY_MAX_SIDE);
  } catch (err) {
    if (mime === 'image/heic' || mime === 'image/heif') throw new AssetError('heic-unsupported', fileName);
    if (!sniffed) throw new AssetError('not-image', fileName, String(err));
    throw new AssetError('unsupported', fileName, String(err));
  }
  if (decoded.width * decoded.height > MAX_PIXELS) {
    decoded.bitmap.close();
    throw new AssetError('too-many-pixels', fileName);
  }
  const meta: AssetMeta = {
    id: newId('a'),
    name: baseName(fileName),
    mime,
    width: decoded.width,
    height: decoded.height,
    bytes: file.size,
  };
  // Re-wrap with the detected type so stored blobs and archives carry a correct MIME.
  const blob = file.type === mime ? file : new Blob([file], { type: mime });
  registerAsset(meta, blob, decoded.bitmap);
  if (storage) await storage.put(meta, blob);
  return meta;
}

export interface IngestOptions {
  /** Called after each file finishes (success or failure). */
  onProgress?(done: number, total: number): void;
  /** Called for each file that could not be imported. */
  onError?(error: AssetError): void;
}

/**
 * Ingest many files in parallel (decode concurrency is limited by the pool).
 * Resolves with the metas of the successful files, in input order.
 */
export async function ingestFiles(files: File[], opts: IngestOptions = {}): Promise<AssetMeta[]> {
  let done = 0;
  const total = files.length;
  opts.onProgress?.(0, total);
  const results = await Promise.all(
    files.map(async (f) => {
      try {
        return await ingestFile(f);
      } catch (err) {
        opts.onError?.(
          err instanceof AssetError ? err : new AssetError('decode-failed', f.name, String(err)),
        );
        return null;
      } finally {
        opts.onProgress?.(++done, total);
      }
    }),
  );
  return results.filter((m): m is AssetMeta => !!m);
}

/** Drop runtime data (proxies, full bitmaps, blobs) for assets not in the keep set (project closed). */
export function releaseAssets(keep: Set<Id> = new Set()): void {
  let changed = false;
  for (const [id, e] of entries) {
    if (keep.has(id)) continue;
    e.proxy?.close();
    e.full?.close();
    entries.delete(id);
    changed = true;
  }
  if (changed) emit();
}
