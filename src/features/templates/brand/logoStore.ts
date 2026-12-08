/** The brand logo image, kept as a Blob in IndexedDB on this device (database "poststudio-brand"). */
const DB_NAME = 'poststudio-brand';
const STORE = 'files';
const LOGO_KEY = 'logo';

let dbPromise: Promise<import('idb').IDBPDatabase> | null = null;

function open() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is not available'));
  if (!dbPromise) {
    dbPromise = import('idb')
      .then(({ openDB }) =>
        openDB(DB_NAME, 1, {
          upgrade(db) {
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
          },
        }),
      )
      .catch((err: unknown) => {
        dbPromise = null;
        throw err;
      });
  }
  return dbPromise;
}

export async function readLogoBlob(): Promise<Blob | null> {
  try {
    return ((await (await open()).get(STORE, LOGO_KEY)) as Blob | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function writeLogoBlob(blob: Blob | null): Promise<void> {
  const db = await open();
  if (blob) await db.put(STORE, blob, LOGO_KEY);
  else await db.delete(STORE, LOGO_KEY);
}
