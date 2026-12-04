import { expect, test, type Page } from '@playwright/test';
import { faultSnapshotWrite, fixturePage, savedSnapshot } from './storageFixtures';

const key = 'aihub_v2_state';
const blobId = 'nova-102-legacy-blob';
const attachment = {
  id: blobId, name: 'legacy.png', size: 68, kind: 'image', mimeType: 'image/png', hasBlob: true,
};
const project = (id: string, title: string) => ({
  id, title, initialPrompt: title, modelId: 'nova-core-1', tier: 'lite',
  messages: [] as { id: string; role: string; text: string; createdAt: number; attachments: typeof attachment[] }[],
  createdAt: 1700000000000, updatedAt: 1700000000000,
});
const aId = 'qa-102-a';
const bId = 'qa-102-b';
const card = (page: Page, id: string) => page.getByTestId(`project-card-${id}`);
const title = (page: Page) => page.getByTestId('overlay-title-btn');
const input = (page: Page) => page.getByTestId('overlay-title-input');

async function load(page: Page) {
  await page.goto('./');
  await expect(page.getByTestId('top-notch-trigger')).toBeVisible();
}

async function seed(page: Page, fixture: 'empty' | 'legacy' | 'shared' = 'empty') {
  await fixturePage(page);
  await page.evaluate(async ({ key, projects, attachment, fixture }) => {
    const [first, second] = projects;
    const drafts = fixture === 'legacy' ? { [first.id]: { text: 'Старый черновик', attachments: [attachment] } }
      : fixture === 'shared' ? { [second.id]: { text: 'Общий черновик', attachments: [attachment] } } : {};
    if (fixture === 'shared') {
      first.messages.push({ id: 'legacy-message', role: 'user', text: 'Общее вложение', createdAt: first.createdAt, attachments: [attachment] });
    }
    localStorage.setItem(key, JSON.stringify({
      state: {
        projects,
        reducedMotion: true,
        draftsByProjectId: drafts,
      },
      version: 0,
    }));
    if (fixture === 'empty') return;
    await new Promise<void>((done, reject) => {
      const open = indexedDB.open('aihub_media_v2', 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.result.createObjectStore('blobs');
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('blobs', 'readwrite');
        const image = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=');
        const blob = new Blob([Uint8Array.from(image, char => char.charCodeAt(0))], { type: 'image/png' });
        tx.objectStore('blobs').put(blob, attachment.id);
        tx.oncomplete = () => { db.close(); done(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, { key, projects: [project(aId, 'Проект A'), project(bId, 'Проект B')], attachment, fixture });
  await load(page);
}

async function open(page: Page, id: string) {
  await card(page, id).getByTestId('project-open-btn').click();
  await expect(title(page)).toBeVisible();
}

async function prepareRename(page: Page, value: string) {
  await title(page).click();
  await input(page).fill(value);
}

async function rename(page: Page, value: string) {
  await prepareRename(page, value);
  await input(page).press('Enter');
}

async function titles(page: Page): Promise<Record<string, string>> {
  return Object.fromEntries(((await savedSnapshot(page))?.state.projects ?? []).map(({ id, title }) => [id, title]));
}

async function remove(page: Page) {
  await page.getByTestId('overlay-delete-btn').click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
}

async function expectReloaded(pages: Page[], expected: Record<string, string>, removed?: string) {
  await Promise.all(pages.map(async page => {
    await load(page);
    for (const [id, value] of Object.entries(expected)) await expect(card(page, id)).toContainText(value);
    if (removed) await expect(card(page, removed)).toHaveCount(0);
    expect(await titles(page)).toEqual(expected);
  }));
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`NOVA-016-102 TopNotch preserves the stored snapshot at ${viewport.width}×${viewport.height}`, async ({ context, page: first }) => {
    const second = await context.newPage();
    await Promise.all([first.setViewportSize(viewport), second.setViewportSize(viewport)]);
    const errors: string[] = [];
    for (const page of [first, second]) {
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
      page.on('requestfailed', request => errors.push(`${request.failure()?.errorText} ${request.url()}`));
    }
    await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
    await seed(first);
    await load(second);
    const prompt = 'Новый проект из другой вкладки';
    await first.getByTestId('home-prompt-input').fill(prompt);
    await first.getByTestId('home-submit-btn').click();
    await expect.poll(async () => (await savedSnapshot(first))?.state.projects[0]?.messages[1]?.generation?.state).toBe('success');
    const before = await savedSnapshot(first);
    const expected = await titles(first);
    expect(Object.values(expected)).toContain(prompt);
    await second.getByTestId('top-notch-trigger').click();
    await expect(second.getByTestId('top-notch-panel')).toBeVisible();
    expect(await savedSnapshot(second)).toEqual(before);
    await expectReloaded([first, second], expected);
    expect(errors).toEqual([]);
  });
}

async function gateWrites(page: Page) {
  await page.evaluate(key => new Promise<void>(ready => {
    void navigator.locks.request(key, async () => {
      await new Promise<void>(release => {
        document.addEventListener('nova-102-release', () => release(), { once: true });
        ready();
      });
    });
  }), key);
  return () => page.evaluate(() => document.dispatchEvent(new Event('nova-102-release')));
}

async function queuedWrites(page: Page) {
  return page.evaluate(async key => (await navigator.locks.query()).pending?.filter(lock => lock.name === key).length, key);
}

async function storedDraft(page: Page, id: string) {
  return (await savedSnapshot(page))?.state.draftsByProjectId[id];
}

async function blobBytes(page: Page) {
  return page.evaluate(async id => {
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const open = indexedDB.open('aihub_media_v2');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('blobs');
        const request = tx.objectStore('blobs').get(id);
        tx.oncomplete = () => { db.close(); resolve(request.result); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
    return blob ? [...new Uint8Array(await blob.arrayBuffer())] : null;
  }, blobId);
}

async function confirmConflict(page: Page, choice: string) {
  const resolved = page.waitForEvent('dialog').then(dialog => dialog.accept(choice));
  await Promise.all([page.evaluate(() => window.dispatchEvent(new Event('focus'))), resolved]);
}

for (const outcome of ['save', 'discard', 'close'] as const) {
  test(`NOVA-016-102 rework protects shared Blob across deferred conflict: ${outcome}`, async ({ context, page: first }) => {
    const second = await context.newPage();
    const gate = await context.newPage();
    await fixturePage(gate); // Observer has no live references.
    await seed(first, 'shared');
    await load(second);
    const bytes = await blobBytes(gate);
    expect(bytes?.length).toBe(68);
    await open(first, bId);
    await open(second, bId);
    const firstDraft = first.getByTestId('overlay-attachments');
    await firstDraft.getByRole('button').click();
    await expect.poll(async () => (await storedDraft(gate, bId))?.attachments).toEqual([]);
    expect(await blobBytes(gate)).toEqual(bytes); // The saved history still shares it.
    await first.getByTestId('overlay-close-btn').click();
    await expect(title(first)).toHaveCount(0);
    await open(first, aId);

    const release = await gateWrites(gate);
    const edit = () => second.getByTestId('overlay-prompt-input').fill('Отложенная правка с вложением');
    if (outcome === 'discard') {
      await edit();
      await remove(first);
    } else {
      await remove(first);
      await edit();
    }
    await expect.poll(() => queuedWrites(gate)).toBe(2);
    const conflict = second.waitForEvent('dialog').then(dialog => dialog.dismiss());
    await release();
    await conflict;
    await expect(second.getByRole('alert')).toContainText('Правка в памяти');
    await expect.poll(() => titles(gate)).toEqual({ [bId]: 'Проект B' });
    expect(await blobBytes(gate)).toEqual(bytes);

    if (outcome === 'save') {
      await confirmConflict(second, '1');
      await expect.poll(async () => (await storedDraft(gate, bId))?.text).toBe('Отложенная правка с вложением');
      expect(await blobBytes(gate)).toEqual(bytes);
      await expectReloaded([first, second], { [bId]: 'Проект B' }, aId);
      await open(second, bId);
      const image = second.getByRole('img', { name: attachment.name });
      await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(1);
      // The reload in both pages pinned the new saved reference. Navigate the extra view away,
      // then remove the final reference and confirm that the original bytes are collected.
      await first.close();
      await second.getByTestId('overlay-attachments').getByRole('button').click();
      await expect.poll(async () => (await storedDraft(gate, bId))?.attachments).toEqual([]);
    } else if (outcome === 'discard') {
      await confirmConflict(second, '2');
      await expect(second.getByTestId('overlay-attachments')).toHaveCount(0);
    } else {
      const leave = second.waitForEvent('dialog').then(async dialog => {
        expect(dialog.type()).toBe('beforeunload');
        await dialog.accept();
      });
      const closed = second.waitForEvent('close');
      await second.close({ runBeforeUnload: true });
      await Promise.all([leave, closed]);
    }
    await expect.poll(() => blobBytes(gate), { timeout: 22_000 }).toBeNull();
  });
}

for (const fault of ['missing', 'read-abort', 'write-abort'] as const) {
  test(`NOVA-016-102 rework refuses unavailable attachment: ${fault}`, async ({ page }) => {
    await seed(page, fault === 'write-abort' ? 'empty' : 'legacy');
    await open(page, aId);
    const before = await savedSnapshot(page);
    if (fault === 'missing') {
      await page.evaluate(async id => {
        await new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('aihub_media_v2');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('blobs', 'readwrite');
            tx.objectStore('blobs').delete(id);
            tx.oncomplete = () => { db.close(); resolve(); };
            tx.onabort = () => { db.close(); reject(tx.error); };
          };
        });
      }, blobId);
    } else {
      await page.evaluate(fault => {
        const method = fault === 'read-abort' ? 'get' : 'put';
        const original = IDBObjectStore.prototype[method];
        IDBObjectStore.prototype[method] = function (value: unknown, key?: IDBValidKey) {
          const request = Reflect.apply(original, this, method === 'get' ? [value] : [value, key]);
          if (this.name === 'blobs' && (method === 'put' || this.transaction.mode === 'readwrite')) {
            if (method === 'get') queueMicrotask(() => this.transaction.abort());
            else request.addEventListener('success', () => this.transaction.abort());
          }
          return request;
        };
        Reflect.set(window, 'restoreTransactions', () => { IDBObjectStore.prototype[method] = original; });
      }, fault);
    }
    if (fault === 'write-abort') {
      await page.getByTestId('overlay-file-input').setInputFiles({
        name: 'failed.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=', 'base64'),
      });
    } else {
      await page.getByTestId('overlay-prompt-input').fill('Этот текст останется в открытом черновике');
    }
    await expect(page.getByRole('alert')).toContainText('вложение отсутствует или IndexedDB недоступна');
    expect(await savedSnapshot(page)).toEqual(before);
    await expect(page.getByTestId('overlay-attachments')).toBeVisible();
    if (fault !== 'missing') await page.evaluate(() => Reflect.get(window, 'restoreTransactions')());
    if (fault === 'read-abort') {
      expect(await blobBytes(page)).not.toBeNull();
      await expect(page.getByTestId('overlay-prompt-input')).toHaveValue('Этот текст останется в открытом черновике');
    }
    await page.getByTestId('overlay-attachments').getByRole('button').click();
    await expect.poll(async () => (await storedDraft(page, aId))?.attachments).toEqual([]);
    await expectReloaded([page], { [aId]: 'Проект A', [bId]: 'Проект B' });
  });
}

for (const mode of ['queued', 'conflict', 'denied'] as const) {
  test(`NOVA-016-102 rework protects navigation and keeps a ${mode} edit when the user stays`, async ({ context, page }) => {
    const other = await context.newPage();
    await seed(page);
    await load(other);
    await open(page, aId);
    let unblock: (() => Promise<unknown>) | undefined;
    if (mode === 'queued') unblock = await gateWrites(other);
    else if (mode === 'conflict') {
      await open(other, aId);
      await rename(other, 'Сохранённая версия другой вкладки');
      await expect.poll(async () => (await titles(other))[aId]).toBe('Сохранённая версия другой вкладки');
    } else {
      await faultSnapshotWrite(page, 'SecurityError');
      unblock = () => page.evaluate(() => Reflect.get(window, 'restoreSnapshotWrite')());
    }
    const proposed = 'Правка до ухода';
    const conflict = mode === 'conflict' ? page.waitForEvent('dialog').then(dialog => dialog.dismiss()) : undefined;
    await rename(page, proposed);
    await conflict;
    if (mode === 'queued') await expect.poll(() => queuedWrites(other)).toBe(1);
    else await expect(page.getByRole('alert')).toBeVisible();

    async function declineLeave(action: () => Promise<unknown>) {
      const dialog = page.waitForEvent('dialog', { timeout: 3000 }).then(async dialog => {
        expect(dialog.type()).toBe('beforeunload');
        await dialog.dismiss();
      });
      await Promise.all([action(), dialog]);
      expect(page.isClosed()).toBe(false);
      await expect(title(page)).toHaveText(proposed);
    }
    await declineLeave(() => page.close({ runBeforeUnload: true }));
    await declineLeave(() => page.reload({ timeout: 2000 }).catch(error => {
      // Chromium can leave the reload waiting for navigation after a dismissed beforeunload.
      if (!(error instanceof Error) || (error.name !== 'TimeoutError' && !error.message.includes('ERR_ABORTED'))) throw error;
    }));

    await unblock?.();
    if (mode === 'conflict') await confirmConflict(page, '1');
    if (mode === 'denied') await page.getByTestId('overlay-prompt-input').fill('Повторная попытка записи');
    await expect.poll(async () => (await titles(other))[aId]).toBe(proposed);

    const unexpected: string[] = [];
    page.on('dialog', async dialog => { unexpected.push(dialog.type()); await dialog.accept(); });
    await expectReloaded([page], { [aId]: proposed, [bId]: 'Проект B' });
    expect(unexpected).toEqual([]);
  });
}

for (const reverse of [false, true]) {
  test(`NOVA-016-102 preserves independent queued edits ${reverse ? 'B then A' : 'A then B'}`, async ({ context, page: first }) => {
    const second = await context.newPage();
    const gate = await context.newPage();
    await seed(first);
    await load(second);
    await load(gate);
    await open(first, aId);
    await open(second, bId);
    await prepareRename(first, 'Новый A');
    await prepareRename(second, 'Новый B');

    // Hold the real origin lock until both tabs have submitted from the same saved snapshot.
    await gate.evaluate(key => new Promise<void>(ready => {
      void navigator.locks.request(key, async () => {
        await new Promise<void>(release => {
          document.addEventListener('nova-102-release', () => release(), { once: true });
          ready();
        });
      });
    }), key);
    for (const page of reverse ? [second, first] : [first, second]) await input(page).press('Enter');
    expect(await titles(gate)).toEqual({ [aId]: 'Проект A', [bId]: 'Проект B' });
    await gate.evaluate(() => document.dispatchEvent(new Event('nova-102-release')));
    const expected = { [aId]: 'Новый A', [bId]: 'Новый B' };
    await expect.poll(() => titles(first)).toEqual(expected);
    expect(await savedSnapshot(first)).toMatchObject({
      revision: 2, projectRevisions: { [aId]: reverse ? 2 : 1, [bId]: reverse ? 1 : 2 },
    });
    await expectReloaded([first, second], expected);
  });
}

for (const choice of ['1', '2']) {
  test(`NOVA-016-102 same project retains input until explicit choice ${choice}`, async ({ context, page: first }) => {
    const second = await context.newPage();
    await seed(first);
    await load(second);
    await open(first, aId);
    await open(second, aId);
    await prepareRename(first, 'Версия A');
    await prepareRename(second, 'Версия B');
    await input(first).press('Enter');
    await expect.poll(async () => (await titles(first))[aId]).toBe('Версия A');

    // Dismiss the first prompt and confirm the local proposal is still present.
    const rejected = second.waitForEvent('dialog').then(async dialog => {
      expect(dialog.message()).toContain('Версия A');
      expect(dialog.message()).toContain('Версия B');
      await dialog.dismiss();
    });
    await Promise.all([input(second).press('Enter'), rejected]);
    await expect(title(second)).toHaveText('Версия B');
    await expect(second.getByRole('alert')).toContainText('Правка в памяти');
    expect((await titles(second))[aId]).toBe('Версия A');

    const confirmed = second.waitForEvent('dialog').then(dialog => dialog.accept(choice));
    await Promise.all([second.evaluate(() => window.dispatchEvent(new Event('focus'))), confirmed]);
    const agreed = choice === '1' ? 'Версия B' : 'Версия A';
    await expect.poll(async () => (await titles(second))[aId]).toBe(agreed);
    await expect(title(second)).toHaveText(agreed);
    await expectReloaded([first, second], { [aId]: agreed, [bId]: 'Проект B' });
  });
}

test('NOVA-016-102 rejects a delayed stale edit after a newer write and a deletion', async ({ context, page: first }) => {
  const second = await context.newPage();
  await seed(first, 'legacy');
  await second.addInitScript(() => {
    // Drop storage notifications. Correctness must come from the snapshot read under the lock.
    window.addEventListener('storage', event => event.stopImmediatePropagation(), true);
  });
  await load(second);
  await open(first, aId);
  await open(second, bId);
  await prepareRename(second, 'Запоздалая правка удалённого B');
  await rename(first, 'Новый A');
  await expect.poll(async () => (await titles(first))[aId]).toBe('Новый A');
  await first.getByTestId('overlay-close-btn').click();
  await expect(title(first)).toHaveCount(0);
  await open(first, bId);
  await remove(first);
  await expect.poll(() => titles(first)).toEqual({ [aId]: 'Новый A' });

  await input(second).press('Enter');
  await expect(second.getByRole('alert')).toContainText('Проект удалён в другой вкладке');
  await expect.poll(() => titles(second)).toEqual({ [aId]: 'Новый A' });
  await expectReloaded([first, second], { [aId]: 'Новый A' }, bId);
  await open(second, aId);
  await expect(second.getByText('legacy.png')).toBeVisible();
  const persistedDraft = await storedDraft(second, aId);
  expect(persistedDraft?.text).toBe('Старый черновик');
  expect(persistedDraft?.attachments[0].id).toBe(blobId);
  expect(await blobBytes(second)).toHaveLength(68);
});

for (const outcome of ['commit', 'abort'] as const) {
  test(`DEC-009 coordinates Blob cleanup with an active snapshot transaction: ${outcome}`, async ({ context, page }) => {
    await seed(page, 'shared');
    const remover = await context.newPage();
    await load(remover);
    await open(page, bId);
    await open(remover, aId);
    const before = await savedSnapshot(page);
    const bytes = await blobBytes(page);

    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.name !== 'projectSnapshots') return request;
        IDBObjectStore.prototype.put = put;
        const tx = this.transaction;
        const keepAlive = () => {
          if (!Reflect.get(window, 'finishSnapshot')) {
            this.count().onsuccess = keepAlive;
          } else if (Reflect.get(window, 'finishSnapshot') === 'abort') tx.abort();
        };
        request.addEventListener('success', () => {
          Reflect.set(window, 'snapshotWriteRequested', true);
          keepAlive();
        });
        return request;
      };
    });
    try {
      await page.getByTestId('overlay-prompt-input').fill('Сохранение со ссылкой');
      await expect.poll(() => page.evaluate(() => Reflect.get(window, 'snapshotWriteRequested'))).toBe(true);
      await remove(remover);
      await expect.poll(() => queuedWrites(page)).toBe(1);
    } finally {
      await page.evaluate(outcome => Reflect.set(window, 'finishSnapshot', outcome), outcome);
    }

    await expect.poll(() => titles(remover)).toEqual({ [bId]: 'Проект B' });
    expect(await blobBytes(remover)).toEqual(bytes);
    const result = await savedSnapshot(remover);
    expect(result?.revision).toBe(outcome === 'commit' ? 2 : 1);
    expect(result?.state.draftsByProjectId[bId].text).toBe(
      outcome === 'commit' ? 'Сохранение со ссылкой' : before?.state.draftsByProjectId[bId].text
    );
    if (outcome === 'abort') await expect(page.getByRole('alert')).toContainText('транзакция прервана');
    await expectReloaded([remover], { [bId]: 'Проект B' }, aId);
    await expect.poll(() => queuedWrites(remover)).toBe(0);
  });
}
