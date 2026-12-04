import { mediaStore, requestResult, runTransaction } from './localDatabase';

const memoryFallback = new Map<string, Blob>();

function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => T) {
  return runTransaction([mediaStore], mode, tx => operation(tx.objectStore(mediaStore)));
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

export async function findMissingMedia(store: IDBObjectStore, ids: string[]): Promise<Set<string>> {
  const blobs = await Promise.all(ids.map(id => requestResult(store.get(id))));
  return new Set(ids.filter((_, index) => !(blobs[index] instanceof Blob)));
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
