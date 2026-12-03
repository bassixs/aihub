const DB_NAME = 'aihub_media_v2';
const STORE_NAME = 'blobs';

const memoryFallback = new Map<string, Blob>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => T
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      const result = operation(tx.objectStore(STORE_NAME));
    });
  } finally {
    db.close();
  }
}

export async function saveMediaBlob(id: string, blob: Blob, canPersist = true): Promise<void> {
  if (!canPersist) {
    memoryFallback.set(id, blob);
    return;
  }
  try {
    await transaction('readwrite', store => store.put(blob, id));
    memoryFallback.delete(id);
  } catch {
    // The preview may use this file, but snapshot validation only accepts durable bytes.
    memoryFallback.set(id, blob);
  }
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  const fallback = memoryFallback.get(id);
  if (fallback) return fallback;
  try {
    const request = await transaction('readonly', store => store.get(id));
    return request.result instanceof Blob ? request.result : null;
  } catch {
    return null;
  }
}

export async function findMissingMedia(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const requests = await transaction('readonly', store => ids.map(id => store.get(id)));
  return new Set(ids.filter((_, index) => !(requests[index].result instanceof Blob)));
}

export async function listMediaIds(): Promise<string[]> {
  const keys = await transaction('readonly', store => store.getAllKeys());
  return keys.result.filter((key): key is string => typeof key === 'string');
}

export async function deleteMediaBlobs(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await transaction('readwrite', store => ids.forEach(id => store.delete(id)));
  ids.forEach(forgetMediaFallback);
}

export function forgetMediaFallback(id: string) {
  memoryFallback.delete(id);
}
