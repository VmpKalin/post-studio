/**
 * IndexedDB schema (database "poststudio", version 1).
 *
 * - projects: { id, name, createdAt, updatedAt, doc }              key: id (= doc.id)
 * - thumbs:   Blob (JPEG, ~320 px)                                  key: projectId
 * - assets:   { key, id, projectId, blob, meta }                    key: key = `${projectId}/${assetId}`, index projectId
 * - history:  SerializedHistory                                     key: projectId
 *
 * Assets are keyed per project so a duplicated or imported project can keep the same asset ids
 * (history patches reference them) without clashing with the original.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SerializedHistory } from '@/core/history';
import type { AssetMeta, Id, PostDocument } from '@/core/types';

export interface ProjectRecord {
  id: Id;
  name: string;
  createdAt: number;
  updatedAt: number;
  doc: PostDocument;
}

export interface AssetRecord {
  key: string;
  id: Id;
  projectId: Id;
  blob: Blob;
  meta: AssetMeta;
}

export interface PostStudioDB extends DBSchema {
  projects: { key: string; value: ProjectRecord; indexes: { updatedAt: number } };
  thumbs: { key: string; value: Blob };
  assets: { key: string; value: AssetRecord; indexes: { projectId: string } };
  history: { key: string; value: SerializedHistory };
}

export const DB_NAME = 'poststudio';
export const DB_VERSION = 1;

export const assetKey = (projectId: Id, assetId: Id) => `${projectId}/${assetId}`;

let dbPromise: Promise<IDBPDatabase<PostStudioDB>> | null = null;

export function isStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function getDB(): Promise<IDBPDatabase<PostStudioDB>> {
  if (!isStorageAvailable()) return Promise.reject(new Error('IndexedDB is not available'));
  if (!dbPromise) {
    dbPromise = openDB<PostStudioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          const s = db.createObjectStore('projects', { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('thumbs')) db.createObjectStore('thumbs');
        if (!db.objectStoreNames.contains('assets')) {
          const s = db.createObjectStore('assets', { keyPath: 'key' });
          s.createIndex('projectId', 'projectId');
        }
        if (!db.objectStoreNames.contains('history')) db.createObjectStore('history');
      },
      blocking() {
        // A newer version wants to open (another tab updated the app): let it.
        void dbPromise?.then((db) => db.close());
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
    }).catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/** True for errors that mean "the disk / quota is full". */
export function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; inner?: { name?: string } };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.inner?.name === 'QuotaExceededError'
  );
}
