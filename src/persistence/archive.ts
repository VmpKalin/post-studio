/**
 * `.poststudio` project file: a zip with
 *   manifest.json   { format: 'poststudio', version: 1, name, createdAt, exportedAt, assets: AssetMeta[] }
 *   project.json    PostDocument
 *   history.json    SerializedHistory (optional)
 *   assets/<assetId>.<ext>   original bytes
 * Pure functions over Uint8Array / plain objects (no DOM, no IndexedDB), so they are unit tested.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { extensionForMime } from '@/core/assets';
import type { SerializedHistory } from '@/core/history';
import type { AssetMeta, Id, PostDocument } from '@/core/types';
import { isNum, isObj, validateDocument } from './validate';

export { validateDocument };

export const ARCHIVE_FORMAT = 'poststudio';
export const ARCHIVE_VERSION = 1;
export const ARCHIVE_EXT = '.poststudio';
export const ARCHIVE_MIME = 'application/x-poststudio+zip';

export interface ArchiveManifest {
  format: typeof ARCHIVE_FORMAT;
  version: number;
  name: string;
  createdAt: number;
  exportedAt: number;
  /** Metas of every packed asset (also those only referenced by history). */
  assets: AssetMeta[];
}

export interface ArchiveAsset {
  meta: AssetMeta;
  bytes: Uint8Array;
}

export interface ProjectArchive {
  doc: PostDocument;
  history: SerializedHistory | null;
  assets: ArchiveAsset[];
}

export interface UnpackedArchive extends ProjectArchive {
  manifest: ArchiveManifest;
  /** Asset ids listed in the manifest whose bytes are missing from the zip. */
  missingAssets: Id[];
}

export type ArchiveErrorCode = 'not-zip' | 'not-poststudio' | 'newer-version' | 'corrupt';

export class ArchiveError extends Error {
  readonly code: ArchiveErrorCode;
  constructor(code: ArchiveErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ArchiveError';
    this.code = code;
  }
}

const assetPath = (meta: AssetMeta) => `assets/${meta.id}.${extensionForMime(meta.mime)}`;

export function packProject(a: ProjectArchive, now = Date.now()): Uint8Array {
  const manifest: ArchiveManifest = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    name: a.doc.name,
    createdAt: a.doc.createdAt,
    exportedAt: now,
    assets: a.assets.map((x) => x.meta),
  };
  const files: Zippable = {
    'manifest.json': [strToU8(JSON.stringify(manifest, null, 2)), { level: 6 }],
    'project.json': [strToU8(JSON.stringify(a.doc)), { level: 6 }],
  };
  if (a.history) files['history.json'] = [strToU8(JSON.stringify(a.history)), { level: 6 }];
  // Images are already compressed: store them (level 0) to keep packing fast.
  for (const asset of a.assets) files[assetPath(asset.meta)] = [asset.bytes, { level: 0 }];
  return zipSync(files, { mtime: new Date(now) });
}

function isHistory(x: unknown): x is SerializedHistory {
  return isObj(x) && Array.isArray(x.past) && Array.isArray(x.future);
}

function readJson(files: Record<string, Uint8Array>, name: string): unknown {
  const f = files[name];
  if (!f) return undefined;
  try {
    return JSON.parse(strFromU8(f));
  } catch {
    throw new ArchiveError('corrupt', `${name} is not valid JSON`);
  }
}

export function unpackProject(data: Uint8Array): UnpackedArchive {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new ArchiveError('not-zip');
  }
  const manifest = readJson(files, 'manifest.json');
  if (!isObj(manifest) || manifest.format !== ARCHIVE_FORMAT) throw new ArchiveError('not-poststudio');
  if (!isNum(manifest.version) || manifest.version > ARCHIVE_VERSION) throw new ArchiveError('newer-version');
  const doc = readJson(files, 'project.json');
  if (!validateDocument(doc)) throw new ArchiveError('corrupt', 'project.json is not a PostStudio document');
  const rawHistory = readJson(files, 'history.json');
  const history = isHistory(rawHistory) ? rawHistory : null;

  // Metas: manifest list first, then doc.assets for anything the manifest missed.
  const metas = new Map<Id, AssetMeta>();
  if (Array.isArray(manifest.assets)) {
    for (const m of manifest.assets as unknown[])
      if (isObj(m) && typeof m.id === 'string') metas.set(m.id, m as unknown as AssetMeta);
  }
  for (const m of Object.values(doc.assets)) if (!metas.has(m.id)) metas.set(m.id, m);

  const byId = new Map<Id, Uint8Array>();
  for (const [path, bytes] of Object.entries(files)) {
    const m = /^assets\/([^/.]+)(\.[a-z0-9]+)?$/i.exec(path);
    if (m) byId.set(m[1]!, bytes);
  }
  const assets: ArchiveAsset[] = [];
  const missingAssets: Id[] = [];
  for (const meta of metas.values()) {
    const bytes = byId.get(meta.id);
    if (bytes) assets.push({ meta, bytes });
    else missingAssets.push(meta.id);
  }
  return {
    manifest: {
      format: ARCHIVE_FORMAT,
      version: manifest.version,
      name: typeof manifest.name === 'string' ? manifest.name : doc.name,
      createdAt: isNum(manifest.createdAt) ? manifest.createdAt : doc.createdAt,
      exportedAt: isNum(manifest.exportedAt) ? manifest.exportedAt : Date.now(),
      assets: [...metas.values()],
    },
    doc,
    history,
    assets,
    missingAssets,
  };
}
