import type { Snapshot } from '../src/store/snapshotDatabase';
import type { Page } from '@playwright/test';

export async function savedSnapshot(page: Page): Promise<Snapshot | undefined> {
  return page.evaluate(() => new Promise<Snapshot | undefined>((resolve, reject) => {
    const open = indexedDB.open('aihub_media_v2');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('projectSnapshots')) {
        db.close();
        resolve(undefined);
        return;
      }
      const tx = db.transaction('projectSnapshots');
      const get = tx.objectStore('projectSnapshots').get('aihub_v2_state');
      tx.oncomplete = () => { db.close(); resolve(get.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

export async function fixturePage(page: Page) {
  await page.route('**/nova-storage-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    { times: 1 });
  await page.goto('./nova-storage-fixture');
}

export async function faultSnapshotWrite(page: Page, fault: 'QuotaExceededError' | 'SecurityError' | 'after-success') {
  await page.evaluate(fault => {
    const original = IDBObjectStore.prototype.put;
    const counters = { attempts: 0, requestsSucceeded: 0, committed: 0, aborted: 0 };
    let active = true;
    Reflect.set(window, 'snapshotFault', counters);
    Reflect.set(window, 'resumeSnapshotWrite', () => { active = false; });
    Reflect.set(window, 'restoreSnapshotWrite', () => { IDBObjectStore.prototype.put = original; });
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== 'projectSnapshots') return original.apply(this, args);
      counters.attempts++;
      const tx = this.transaction;
      tx.addEventListener('complete', () => counters.committed++);
      tx.addEventListener('abort', () => counters.aborted++);
      const injectFault = active;
      if (injectFault && fault !== 'after-success') throw new DOMException('Synthetic storage failure', fault);
      const put = original.apply(this, args);
      put.addEventListener('success', () => {
        counters.requestsSucceeded++;
        if (injectFault) tx.abort();
      });
      return put;
    };
  }, fault);
}
