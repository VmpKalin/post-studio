/** Thin typed reads/writes over the IndexedDB stores. No app state here. */
import type { SerializedHistory } from '@/core/history';
import type { AssetMeta, Id, PostDocument } from '@/core/types';
import { assetKey, getDB, type AssetRecord, type ProjectRecord } from './db';

export function toRecord(doc: PostDocument): ProjectRecord {
  return { id: doc.id, name: doc.name, createdAt: doc.createdAt, updatedAt: doc.updatedAt, doc };
}

export async function readProject(id: Id): Promise<ProjectRecord | undefined> {
  return (await getDB()).get('projects', id);
}

export async function readAllProjects(): Promise<ProjectRecord[]> {
  return (await getDB()).getAll('projects');
}

/** Most recently updated project, if any. */
export async function readLatestProject(): Promise<ProjectRecord | undefined> {
  const db = await getDB();
  const cursor = await db.transaction('projects').store.index('updatedAt').openCursor(null, 'prev');
  return cursor?.value;
}

export async function readHistory(id: Id): Promise<SerializedHistory | undefined> {
  return (await getDB()).get('history', id);
}

export async function readThumb(id: Id): Promise<Blob | undefined> {
  return (await getDB()).get('thumbs', id);
}

export async function readAssets(projectId: Id): Promise<AssetRecord[]> {
  return (await getDB()).getAllFromIndex('assets', 'projectId', projectId);
}

/** Save document and history atomically. */
export async function writeProject(doc: PostDocument, history: SerializedHistory | null): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['projects', 'history'], 'readwrite');
  const ops: Promise<unknown>[] = [tx.objectStore('projects').put(toRecord(doc))];
  if (history) ops.push(tx.objectStore('history').put(history, doc.id));
  else ops.push(tx.objectStore('history').delete(doc.id));
  await Promise.all([...ops, tx.done]);
}

export async function writeThumb(id: Id, blob: Blob): Promise<void> {
  await (await getDB()).put('thumbs', blob, id);
}

export async function writeAsset(projectId: Id, meta: AssetMeta, blob: Blob): Promise<void> {
  await (
    await getDB()
  ).put('assets', { key: assetKey(projectId, meta.id), id: meta.id, projectId, blob, meta });
}

export async function writeAssets(projectId: Id, items: { meta: AssetMeta; blob: Blob }[]): Promise<void> {
  if (!items.length) return;
  const db = await getDB();
  const tx = db.transaction('assets', 'readwrite');
  await Promise.all([
    ...items.map(({ meta, blob }) =>
      tx.store.put({ key: assetKey(projectId, meta.id), id: meta.id, projectId, blob, meta }),
    ),
    tx.done,
  ]);
}

/** Remove a project with its history, thumbnail and assets. */
export async function deleteProjectData(id: Id): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['projects', 'history', 'thumbs', 'assets'], 'readwrite');
  const keys = await tx.objectStore('assets').index('projectId').getAllKeys(id);
  await Promise.all([
    tx.objectStore('projects').delete(id),
    tx.objectStore('history').delete(id),
    tx.objectStore('thumbs').delete(id),
    ...keys.map((k) => tx.objectStore('assets').delete(k)),
    tx.done,
  ]);
}
