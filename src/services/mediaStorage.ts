import { mediaStore, requestResult, runTransaction } from './localDatabase';

const memoryFallback = new Map<string, Blob>();
const temporaryBudget = 32 * 1024 * 1024;
let temporaryBytes = 0;

export type MediaRead = { status: 'stored' | 'temporary'; blob: Blob } | { status: 'missing' | 'unavailable' };

function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => T) {
  return runTransaction([mediaStore], mode, tx => operation(tx.objectStore(mediaStore)));
}

export async function saveMediaBlob(id: string, blob: Blob, canPersist: boolean): Promise<'stored' | 'temporary' | 'failed'> {
  if (canPersist) {
    try {
      await transaction('readwrite', store => store.put(blob, id));
      forgetMediaFallback(id);
      return 'stored';
    } catch { /* The preview can still use the file within the temporary budget. */ }
  }
  const previous = memoryFallback.get(id)?.size ?? 0;
  if (temporaryBytes - previous + blob.size > temporaryBudget) return 'failed';
  memoryFallback.set(id, blob);
  temporaryBytes += blob.size - previous;
  return 'temporary';
}

export async function readMediaBlob(id: string): Promise<MediaRead> {
  const fallback = memoryFallback.get(id);
  if (fallback) return { status: 'temporary', blob: fallback };
  try {
    const request = await transaction('readonly', store => store.get(id));
    return request.result instanceof Blob ? { status: 'stored', blob: request.result } : { status: 'missing' };
  } catch {
    return { status: 'unavailable' };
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
  const blob = memoryFallback.get(id);
  if (!blob) return;
  temporaryBytes -= blob.size;
  memoryFallback.delete(id);
}
