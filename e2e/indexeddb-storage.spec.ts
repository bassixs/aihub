import { expect, test, type Page } from '@playwright/test';
import { faultSnapshotWrite, fixturePage, savedSnapshot } from './storageFixtures';

const key = 'aihub_v2_state';
const id = 'migration-project';
const mediaId = 'migration-blob';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=';
const attachment = { id: mediaId, name: 'migration.png', kind: 'image', mimeType: 'image/png', size: 68, hasBlob: true };
const legacy = {
  version: 0, revision: 7, projectRevisions: { [id]: 7 },
  state: {
    projects: [{
      id, title: 'Существующий проект', initialPrompt: 'Исходный промт', modelId: 'legacy-model',
      tier: 'lite', createdAt: 1, updatedAt: 1,
      messages: [{ id: 'existing-message', text: 'Сохранённая история', role: 'user', createdAt: 1, attachments: [attachment] }],
    }],
    draftsByProjectId: { [id]: { text: 'Существующий черновик', attachments: [attachment] } },
    reducedMotion: true,
  },
};

const card = (page: Page) => page.getByTestId(`project-card-${id}`);
const warning = (page: Page) => page.getByRole('alert');
const title = (page: Page) => page.getByTestId('overlay-title-btn');
const draft = (page: Page) => page.getByTestId('overlay-prompt-input');
const counters = (page: Page) => page.evaluate(() => Reflect.get(window, 'snapshotFault') as {
  attempts: number; requestsSucceeded: number; committed: number; aborted: number;
});
const raw = (page: Page) => page.evaluate(key => localStorage.getItem(key), key);

async function seed(page: Page, options: { damaged?: boolean; media?: boolean } = {}) {
  await fixturePage(page);
  await page.evaluate(async ({ key, legacy, png, mediaId, options }) => {
    localStorage.setItem(key, options.damaged ? '{"state":' : JSON.stringify(legacy));
    if (!options.media) return;
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('aihub_media_v2', 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.result.createObjectStore('blobs');
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('blobs', 'readwrite');
        const bytes = Uint8Array.from(atob(png), char => char.charCodeAt(0));
        tx.objectStore('blobs').put(new Blob([bytes], { type: 'image/png' }), mediaId);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, { key, legacy, png, mediaId, options });
}

async function seedWithoutAttachment(page: Page) {
  await seed(page);
  await page.evaluate(key => {
    const source = JSON.parse(localStorage.getItem(key)!);
    source.state.projects[0].messages = [];
    source.state.draftsByProjectId = {};
    localStorage.setItem(key, JSON.stringify(source));
  }, key);
}

async function load(page: Page) {
  await page.goto('./');
  await expect(page.getByTestId('top-notch-trigger')).toBeVisible();
}

async function open(page: Page) {
  await card(page).getByTestId('project-open-btn').press('Enter');
  await expect(title(page)).toBeVisible();
}

async function rename(page: Page, name: string) {
  await title(page).click();
  const input = page.getByTestId('overlay-title-input');
  await input.fill(name);
  await input.press('Enter');
}

test.beforeEach(async ({ context }) => {
  await context.route('https://fonts.googleapis.com/**', route =>
    route.fulfill({ contentType: 'text/css', body: '' }));
});

test('DEC-009 concurrent startup imports the version 1 database once and never reinstates deleted projects', async ({ context, page }) => {
  await seed(page, { media: true });
  const second = await context.newPage();
  const legacyRaw = await raw(page);
  // Both migration attempts run without the optional outer lock. IndexedDB serializes the imports.
  for (const tab of [page, second]) {
    await tab.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
  }
  await Promise.all([load(page), load(second)]);
  await expect(card(page)).toBeVisible();
  await expect(card(second)).toBeVisible();
  expect(await savedSnapshot(page)).toEqual(legacy);
  expect(await raw(page)).toBe(legacyRaw);

  const writer = await context.newPage();
  await load(writer);
  await open(writer);
  await expect(draft(writer)).toHaveValue('Существующий черновик');
  await expect(writer.getByText('Сохранённая история')).toBeVisible();
  const preview = writer.getByTestId('overlay-attachments').getByRole('img', { name: attachment.name });
  await expect.poll(() => preview.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1);
  expect(await preview.evaluate(async img => {
    const bytes = new Uint8Array(await (await fetch((img as HTMLImageElement).src)).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  })).toBe(png);

  await rename(writer, 'Правка второй вкладки после импорта');
  await expect.poll(async () => (await savedSnapshot(page))?.state.projects[0].title).toBe('Правка второй вкладки после импорта');
  await page.evaluate(key => {
    const stale = JSON.parse(localStorage.getItem(key)!);
    stale.revision = 100;
    stale.state.projects[0].title = 'Просроченная L100';
    localStorage.setItem(key, JSON.stringify(stale));
  }, key);
  await load(second);
  await expect(card(second)).toContainText('Правка второй вкладки после импорта');

  await writer.getByTestId('overlay-delete-btn').click();
  await writer.getByTestId('confirm-dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(async () => (await savedSnapshot(page))?.state.projects).toEqual([]);
  await Promise.all([load(page), load(second), load(writer)]);
  await expect(card(page)).toHaveCount(0);
  await expect(card(second)).toHaveCount(0);
  expect((await savedSnapshot(writer))?.projectRevisions?.[id]).toBe(-9);
  expect(await raw(page)).toContain('Просроченная L100');
});

test('DEC-009 import request success followed by abort leaves the migration retryable', async ({ page }) => {
  await seed(page, { media: true });
  const original = await raw(page);
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args);
      if (this.name === 'projectSnapshots') {
        request.addEventListener('success', () => {
          IDBObjectStore.prototype.add = add;
          Reflect.set(window, 'migrationRequested', true);
          this.transaction.abort();
        });
      }
      return request;
    };
  });
  await page.goto('./');
  await expect(warning(page)).toContainText('Не удалось прочитать');
  expect(await page.evaluate(() => Reflect.get(window, 'migrationRequested'))).toBe(true);
  expect(await savedSnapshot(page)).toBeUndefined();
  expect(await raw(page)).toBe(original);
  await page.getByRole('button', { name: 'Повторить загрузку проектов' }).click();
  await expect(card(page)).toBeVisible();
  expect(await savedSnapshot(page)).toEqual(legacy);
  await open(page);
  await expect.poll(() => page.getByTestId('overlay-attachments').getByRole('img')
    .evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1);
});

test('DEC-009 retry of IndexedDB read failure prefers the authoritative snapshot', async ({ page }) => {
  await seedWithoutAttachment(page);
  await load(page);
  await open(page);
  await rename(page, 'Авторитетная правка');
  await expect.poll(async () => (await savedSnapshot(page))?.state.projects[0].title).toBe('Авторитетная правка');
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function () {
      IDBFactory.prototype.open = original;
      throw new DOMException('Denied', 'SecurityError');
    };
  });
  await page.reload();
  await expect(warning(page)).toContainText('из IndexedDB');
  await expect(card(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Повторить загрузку проектов' }).click();
  await expect(card(page)).toContainText('Авторитетная правка');
});

test('DEC-009 snapshot put success before abort rolls back and keeps the edit dirty', async ({ page }) => {
  await seedWithoutAttachment(page);
  await load(page);
  await open(page);
  const original = await savedSnapshot(page);
  await faultSnapshotWrite(page, 'after-success');
  await rename(page, 'Незаписанная правка');
  await expect(warning(page)).toContainText('транзакция прервана');
  expect(await counters(page)).toEqual({ attempts: 1, requestsSucceeded: 1, committed: 0, aborted: 1 });
  expect(await savedSnapshot(page)).toEqual(original);
  await expect(title(page)).toHaveText('Незаписанная правка');
  const dialog = page.waitForEvent('dialog').then(async dialog => {
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
  });
  await page.close({ runBeforeUnload: true });
  await dialog;
  await expect(title(page)).toHaveText('Незаписанная правка');
  await page.evaluate(() => Reflect.get(window, 'restoreSnapshotWrite')());
  await draft(page).fill('Повтор после прерывания');
  await expect.poll(async () => (await savedSnapshot(page))?.revision).toBe(8);
  await page.reload();
  await open(page);
  await expect(title(page)).toHaveText('Незаписанная правка');
  await expect(draft(page)).toHaveValue('Повтор после прерывания');
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const size = `${viewport.width}×${viewport.height}`;
  for (const fault of ['QuotaExceededError', 'SecurityError', 'damaged'] as const) {
    test(`NOVA-016-101 IndexedDB matrix ${size} ${fault}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()}`); });
      page.on('requestfailed', request => errors.push(request.failure()?.errorText ?? request.url()));
      await page.setViewportSize(viewport);
      if (fault === 'damaged') {
        await seed(page, { damaged: true });
        await page.addInitScript(() => {
          const add = IDBObjectStore.prototype.add;
          let attempts = 0;
          Reflect.set(window, 'importAttempts', () => attempts);
          IDBObjectStore.prototype.add = function (...args) {
            if (this.name === 'projectSnapshots') attempts++;
            return add.apply(this, args);
          };
        });
        const importAttempts = () => page.evaluate(() => Reflect.get(window, 'importAttempts')() as number);
        await page.goto('./');
        await expect(warning(page)).toContainText('Не удалось прочитать прежние проекты');
        expect(await importAttempts()).toBe(0);
        expect(await savedSnapshot(page)).toBeUndefined();
        expect(await raw(page)).toBe('{"state":');
        await warning(page).getByRole('button', { name: 'Скрыть предупреждение' }).click();
        await expect(warning(page)).toHaveCount(0);
        expect(await importAttempts()).toBe(0);
        expect(await savedSnapshot(page)).toBeUndefined();
        expect(await raw(page)).toBe('{"state":');

        await page.evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify(legacy)), { key, legacy });
        await page.getByRole('button', { name: 'Повторить загрузку проектов' }).click();
        await expect(card(page)).toContainText(legacy.state.projects[0].title);
        expect(await importAttempts()).toBe(1);
        expect(await savedSnapshot(page)).toEqual(legacy);
        await expect(warning(page)).toHaveCount(0);
      } else {
        await seedWithoutAttachment(page);
        await load(page);
        await open(page);
        const original = await savedSnapshot(page);
        const originalRaw = await raw(page);
        const faultMessage = fault === 'QuotaExceededError' ? 'Превышен лимит' : 'доступ к хранилищу ограничен';
        const editedTitle = 'Правка при отказе';
        const pendingDraft = 'Черновик, введённый при отказе';
        await faultSnapshotWrite(page, fault);
        await rename(page, editedTitle);
        await expect(warning(page)).toContainText(faultMessage);
        expect(await counters(page)).toEqual({ attempts: 1, requestsSucceeded: 0, committed: 0, aborted: 1 });
        expect(await savedSnapshot(page)).toEqual(original);
        await expect(title(page)).toHaveText(editedTitle);
        await warning(page).getByRole('button', { name: 'Скрыть предупреждение' }).click();
        await expect(warning(page)).toHaveCount(0);
        expect((await counters(page)).attempts).toBe(1);

        await draft(page).fill(pendingDraft);
        await expect(warning(page)).toContainText(faultMessage);
        expect(await counters(page)).toEqual({ attempts: 2, requestsSucceeded: 0, committed: 0, aborted: 2 });
        expect(await savedSnapshot(page)).toEqual(original);
        await expect(title(page)).toHaveText(editedTitle);
        await expect(draft(page)).toHaveValue(pendingDraft);
        await warning(page).getByRole('button', { name: 'Скрыть предупреждение' }).click();
        await expect(warning(page)).toHaveCount(0);
        expect((await counters(page)).attempts).toBe(2);

        // A separate persisted setting triggers the next save without re-entering either edit.
        await page.evaluate(() => Reflect.get(window, 'resumeSnapshotWrite')());
        // The active project traps keyboard focus, but the notch remains available to the pointer.
        await page.getByTestId('top-notch-trigger').click();
        await page.getByTestId('notch-tab-settings').press('Enter');
        await page.getByTestId('glow-variant-soft').press('Enter');
        await expect.poll(() => counters(page)).toEqual({ attempts: 3, requestsSucceeded: 1, committed: 1, aborted: 2 });
        const recovered = await savedSnapshot(page);
        expect(recovered).toMatchObject({
          revision: 8,
          state: {
            projects: [{ id, title: editedTitle }],
            draftsByProjectId: { [id]: { text: pendingDraft, attachments: [] } },
            glowVariant: 'soft',
          },
        });
        expect(recovered).not.toHaveProperty('storageWarning');
        expect(recovered?.state).not.toHaveProperty('storageWarning');
        expect(await raw(page)).toBe(originalRaw);
        const fresh = await page.context().newPage();
        await fresh.setViewportSize(viewport);
        await load(fresh);
        await open(fresh);
        await expect(title(fresh)).toHaveText(editedTitle);
        await expect(draft(fresh)).toHaveValue(pendingDraft);
        await expect(warning(fresh)).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    });
  }
}

for (const mode of ['absent', 'rejected'] as const) {
  test(`DEC-009 preserves the Web Locks failure contract: ${mode}`, async ({ page }) => {
    await seedWithoutAttachment(page);
    if (mode === 'absent') {
      await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
    }
    await load(page);
    await open(page);
    const original = await savedSnapshot(page);
    if (mode === 'rejected') {
      await page.evaluate(() => {
        const original = navigator.locks.request;
        navigator.locks.request = () => Promise.reject(new Error('Synthetic lock denial'));
        Reflect.set(window, 'restoreLockRequest', () => { navigator.locks.request = original; });
      });
    }
    await rename(page, 'Правка только в памяти');
    await expect(warning(page)).toContainText(mode === 'absent' ? 'не поддерживает блокировку' : 'Не удалось получить доступ');
    await expect(title(page)).toHaveText('Правка только в памяти');
    expect(await savedSnapshot(page)).toEqual(original);
    if (mode === 'rejected') {
      await page.evaluate(() => Reflect.get(window, 'restoreLockRequest')());
      await draft(page).fill('Повтор после отказа блокировки');
      await expect.poll(async () => (await savedSnapshot(page))?.state.projects[0].title).toBe('Правка только в памяти');
    } else {
      page.once('dialog', dialog => dialog.accept());
    }
    await page.reload();
    await expect(card(page)).toContainText(mode === 'absent' ? 'Существующий проект' : 'Правка только в памяти');
  });
}

test('DEC-009 blocked version upgrade is recoverable after the legacy connection closes', async ({ context, page }) => {
  await seed(page, { media: true });
  const blocker = await context.newPage();
  await fixturePage(blocker);
  await blocker.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('aihub_media_v2', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      Reflect.set(window, 'closeVersionOne', () => open.result.close());
      resolve();
    };
  }));
  await page.goto('./');
  await expect(warning(page)).toContainText('из IndexedDB');
  await blocker.evaluate(() => Reflect.get(window, 'closeVersionOne')());
  await page.getByRole('button', { name: 'Повторить загрузку проектов' }).click();
  await expect(card(page)).toBeVisible();
  expect(await savedSnapshot(page)).toEqual(legacy);
});
