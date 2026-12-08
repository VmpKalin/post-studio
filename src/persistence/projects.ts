import { initializeDocument } from '@/plugins/registry';
/**
 * Project operations for the projects dialog: list, open, create, rename, duplicate, delete,
 * export / import `.poststudio` files.
 */
import { getAssetBlob, getAssetMeta, listAssetIds } from '@/core/assets';
import { createDocument } from '@/core/doc';
import { getFormat } from '@/core/formats';
import { newId } from '@/core/ids';
import { activeArtboard, useEditor } from '@/core/store';
import type { AssetMeta, Id, PostDocument } from '@/core/types';
import { t } from '@/i18n';
import { slugify } from '@/export/sizing';
import { ARCHIVE_EXT, ARCHIVE_MIME, packProject, unpackProject, type ArchiveAsset } from './archive';
import * as repo from './repo';
import {
  currentProjectId,
  discardProject,
  flushSave,
  isPersistenceAvailable,
  openProject,
  startNewDocument,
} from './session';

export { openProject };

export interface ProjectSummary {
  id: Id;
  name: string;
  createdAt: number;
  updatedAt: number;
  artboardCount: number;
  /** Object URL of the thumbnail. Revoke with revokeSummaries(). */
  thumbUrl: string | null;
  isCurrent: boolean;
}

/** Display name: the default English placeholder shows as the localized "untitled". */
export function displayName(name: string): string {
  const n = name.trim();
  return !n || n === 'Untitled' || n === t('app.untitled') ? t('app.untitled') : n;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  if (!isPersistenceAvailable()) return [];
  await flushSave();
  const records = await repo.readAllProjects();
  records.sort((a, b) => b.updatedAt - a.updatedAt);
  const current = currentProjectId();
  return Promise.all(
    records.map(async (r) => {
      const thumb = await repo.readThumb(r.id).catch(() => undefined);
      return {
        id: r.id,
        name: r.name,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        artboardCount: r.doc.artboards.length,
        thumbUrl: thumb ? URL.createObjectURL(thumb) : null,
        isCurrent: r.id === current,
      };
    }),
  );
}

export function revokeSummaries(list: ProjectSummary[]): void {
  for (const p of list) if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
}

/** Start an empty project with the same format as the current artboard. Opens straight into the drop zone. */
export async function createProject(): Promise<void> {
  const formatId = activeArtboard().formatId;
  const doc = createDocument({
    name: t('app.untitled'),
    formatId: getFormat(formatId) ? formatId : undefined,
    handle: useEditor.getState().doc.settings.handle,
  });
  await startNewDocument(initializeDocument(doc));
  useEditor.getState().setTool('select');
}

export async function renameProject(id: Id, name: string): Promise<void> {
  const clean = name.trim().slice(0, 120);
  if (!clean) return;
  if (id === currentProjectId()) {
    useEditor.getState().apply(t('io.projects.renameCommand'), (d) => {
      d.name = clean;
    });
    await flushSave();
    return;
  }
  const rec = await repo.readProject(id);
  if (!rec) return;
  const doc: PostDocument = { ...rec.doc, name: clean, updatedAt: Date.now() };
  const history = await repo.readHistory(id);
  await repo.writeProject(doc, history ?? null);
}

/** Copy a project (document, history, thumbnail, assets) under a new id. Returns the new id. */
export async function duplicateProject(id: Id): Promise<Id> {
  if (id === currentProjectId()) await flushSave();
  const rec = await repo.readProject(id);
  if (!rec) throw new Error(`Unknown project ${id}`);
  const [history, thumb, assets] = await Promise.all([
    repo.readHistory(id),
    repo.readThumb(id),
    repo.readAssets(id),
  ]);
  const now = Date.now();
  const doc: PostDocument = {
    ...rec.doc,
    id: newId('doc'),
    name: t('io.projects.copyName', { name: displayName(rec.doc.name) }),
    createdAt: now,
    updatedAt: now,
  };
  await repo.writeAssets(
    doc.id,
    assets.map((a) => ({ meta: a.meta, blob: a.blob })),
  );
  await repo.writeProject(doc, history ?? null);
  if (thumb) await repo.writeThumb(doc.id, thumb);
  return doc.id;
}

/** Delete a project with all its data. Deleting the open project starts a new empty one. */
export async function deleteProject(id: Id): Promise<void> {
  const isCurrent = id === currentProjectId();
  discardProject(id);
  await repo.deleteProjectData(id);
  if (isCurrent) await createProject();
}

/* ---------- .poststudio files ---------- */

async function blobBytes(b: Blob): Promise<Uint8Array> {
  return new Uint8Array(await b.arrayBuffer());
}

/** Build a `.poststudio` file. The open project is packed from memory (works without storage too). */
export async function exportProjectFile(
  id: Id = currentProjectId(),
): Promise<{ blob: Blob; fileName: string }> {
  let doc: PostDocument;
  let history;
  let items: { meta: AssetMeta; blob: Blob }[];
  if (id === currentProjectId()) {
    const s = useEditor.getState();
    doc = s.doc;
    history = s.history.toJSON();
    items = listAssetIds()
      .map((aid) => ({ meta: getAssetMeta(aid) ?? s.doc.assets[aid], blob: getAssetBlob(aid) }))
      .filter((x): x is { meta: AssetMeta; blob: Blob } => !!x.meta && !!x.blob);
  } else {
    const rec = await repo.readProject(id);
    if (!rec) throw new Error(`Unknown project ${id}`);
    doc = rec.doc;
    history = (await repo.readHistory(id)) ?? null;
    items = (await repo.readAssets(id)).map((a) => ({ meta: a.meta, blob: a.blob }));
  }
  const assets: ArchiveAsset[] = await Promise.all(
    items.map(async (x) => ({ meta: x.meta, bytes: await blobBytes(x.blob) })),
  );
  const zip = packProject({ doc, history, assets });
  return {
    blob: new Blob([zip as Uint8Array<ArrayBuffer>], { type: ARCHIVE_MIME }),
    fileName: `${slugify(displayName(doc.name))}${ARCHIVE_EXT}`,
  };
}

export function isProjectFile(file: { name: string; type: string }): boolean {
  return file.name.toLowerCase().endsWith(ARCHIVE_EXT) || file.type === ARCHIVE_MIME;
}

/**
 * Import a `.poststudio` file as a NEW project (new id, so it never clashes with the original) and open it.
 * Throws ArchiveError for invalid files. Returns the number of missing assets.
 */
export async function importProjectFile(file: Blob): Promise<{ id: Id; missingAssets: number }> {
  const data = unpackProject(await blobBytes(file));
  const now = Date.now();
  const doc: PostDocument = { ...data.doc, id: newId('doc'), updatedAt: now };
  const assets = data.assets.map((a) => ({
    meta: a.meta,
    blob: new Blob([a.bytes as Uint8Array<ArrayBuffer>], { type: a.meta.mime }),
  }));
  if (!isPersistenceAvailable()) throw new Error('storage-unavailable');
  await repo.writeAssets(doc.id, assets);
  await repo.writeProject(doc, data.history);
  await openProject(doc.id);
  return { id: doc.id, missingAssets: data.missingAssets.length };
}
