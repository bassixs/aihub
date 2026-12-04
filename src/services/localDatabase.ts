export const mediaStore = 'blobs';
export const snapshotStore = 'projectSnapshots';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open('aihub_media_v2', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(mediaStore)) db.createObjectStore(mediaStore);
      db.createObjectStore(snapshotStore);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
      // A blocked request can still succeed after its caller has stopped waiting.
      if (blocked) db.close();
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('IndexedDB upgrade blocked'));
    };
  });
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// The operation may await requests issued on this transaction only.
export async function runTransaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  operation: (transaction: IDBTransaction) => T | Promise<T>
): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(stores, mode);
    const complete = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB transaction aborted', 'AbortError'));
    });
    void complete.catch(() => {});
    try {
      const result = await operation(tx);
      await complete;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* The browser may already have aborted. */ }
      await complete.catch(() => {});
      throw error;
    }
  } finally {
    db.close();
  }
}
