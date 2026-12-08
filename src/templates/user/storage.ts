/**
 * Where user templates live. The UI uses the IndexedDB implementation (database "poststudio-templates",
 * separate from projects); tests use the in-memory one. Nothing leaves the device.
 */
import type { UserTemplateRecord } from './model';

export interface UserTemplateStore {
  /** Newest first. */
  list(): Promise<UserTemplateRecord[]>;
  get(id: string): Promise<UserTemplateRecord | undefined>;
  put(rec: UserTemplateRecord): Promise<void>;
  delete(id: string): Promise<void>;
}

const byNewest = (a: UserTemplateRecord, b: UserTemplateRecord) => b.updatedAt - a.updatedAt;

export class MemoryTemplateStore implements UserTemplateStore {
  private items = new Map<string, UserTemplateRecord>();
  async list() {
    return [...this.items.values()].sort(byNewest);
  }
  async get(id: string) {
    return this.items.get(id);
  }
  async put(rec: UserTemplateRecord) {
    this.items.set(rec.id, rec);
  }
  async delete(id: string) {
    this.items.delete(id);
  }
}

const DB_NAME = 'poststudio-templates';
const STORE = 'templates';

export class IdbTemplateStore implements UserTemplateStore {
  private db: Promise<import('idb').IDBPDatabase> | null = null;

  private open() {
    if (!this.db) {
      this.db = import('idb')
        .then(({ openDB }) =>
          openDB(DB_NAME, 1, {
            upgrade(db) {
              if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
            },
          }),
        )
        .catch((err: unknown) => {
          this.db = null;
          throw err;
        });
    }
    return this.db;
  }
  async list() {
    const all = (await (await this.open()).getAll(STORE)) as UserTemplateRecord[];
    return all.sort(byNewest);
  }
  async get(id: string) {
    return (await (await this.open()).get(STORE, id)) as UserTemplateRecord | undefined;
  }
  async put(rec: UserTemplateRecord) {
    await (await this.open()).put(STORE, rec);
  }
  async delete(id: string) {
    await (await this.open()).delete(STORE, id);
  }
}

/** Rename a stored template. Returns false when it does not exist or the name is blank. */
export async function renameTemplate(store: UserTemplateStore, id: string, name: string): Promise<boolean> {
  const clean = name.trim().slice(0, 80);
  const rec = await store.get(id);
  if (!rec || !clean) return false;
  await store.put({ ...rec, name: clean, updatedAt: Date.now() });
  return true;
}
