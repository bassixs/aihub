const DB_NAME = 'aihub_media_v2';
const DB_VERSION = 1;
const STORE_NAME = 'blobs';

const memoryFallback = new Map<string, Blob>();

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open error'));
  });
}

export async function saveMediaBlob(id: string, blob: Blob): Promise<void> {
  memoryFallback.set(id, blob);
  if (!hasIndexedDB()) return;

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB put error'));
      };
    });
  } catch {
    // Fallback remains in memoryFallback
  }
}

export async function getMediaBlob(id: string): Promise<Blob | null> {
  const cached = memoryFallback.get(id);
  if (cached) return cached;
  if (!hasIndexedDB()) return null;

  try {
    const db = await openDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        db.close();
        const result = req.result instanceof Blob ? req.result : null;
        if (result) memoryFallback.set(id, result);
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('IndexedDB get error'));
      };
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlobs(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  ids.forEach(id => memoryFallback.delete(id));
  if (!hasIndexedDB()) return;

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      ids.forEach(id => store.delete(id));
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB delete error'));
      };
    });
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function clearAllMediaBlobs(): Promise<void> {
  memoryFallback.clear();
  if (!hasIndexedDB()) return;

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB clear error'));
      };
    });
  } catch {
    // Ignore
  }
}
