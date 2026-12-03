import { expect, test, type Page } from '@playwright/test';

const key = 'aihub_v2_state';
const blobId = 'nova-102-legacy-blob';
const attachment = {
  id: blobId, name: 'legacy.png', size: 68, kind: 'image', mimeType: 'image/png', hasBlob: true,
};
const project = (id: string, title: string) => ({
  id, title, initialPrompt: title, modelId: 'nova-core-1', tier: 'lite', messages: [],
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

async function seed(page: Page, legacyBlob = false) {
  await load(page);
  await page.evaluate(async ({ key, projects, attachment, legacyBlob }) => {
    localStorage.setItem(key, JSON.stringify({
      state: {
        projects,
        reducedMotion: true,
        draftsByProjectId: legacyBlob ? { [projects[0].id]: { text: 'Старый черновик', attachments: [attachment] } } : {},
      },
      version: 0,
    }));
    if (!legacyBlob) return;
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
  }, { key, projects: [project(aId, 'Проект A'), project(bId, 'Проект B')], attachment, legacyBlob });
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
  return page.evaluate(key => {
    const projects: { id: string; title: string }[] = JSON.parse(localStorage.getItem(key)!).state.projects;
    return Object.fromEntries(projects.map(({ id, title }) => [id, title]));
  }, key);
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
    await expect.poll(() => first.evaluate(key => {
      const projects = JSON.parse(localStorage.getItem(key)!).state.projects;
      return projects[0]?.messages[1]?.generation?.state;
    }, key)).toBe('success');
    const before = await first.evaluate(key => localStorage.getItem(key), key);
    const expected = await titles(first);
    expect(Object.values(expected)).toContain(prompt);
    await second.getByTestId('top-notch-trigger').click();
    await expect(second.getByTestId('top-notch-panel')).toBeVisible();
    expect(await second.evaluate(key => localStorage.getItem(key), key)).toBe(before);
    await expectReloaded([first, second], expected);
    expect(errors).toEqual([]);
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
  await seed(first, true);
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
  const hasLegacyAttachment = await second.evaluate(async ({ key, id, blobId }) => {
    const draft = JSON.parse(localStorage.getItem(key)!).state.draftsByProjectId[id];
    if (draft.text !== 'Старый черновик' || draft.attachments[0].id !== blobId) return false;
    return new Promise<boolean>((resolve, reject) => {
      const request = indexedDB.open('aihub_media_v2', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const get = db.transaction('blobs').objectStore('blobs').get(blobId);
        get.onerror = () => { db.close(); reject(get.error); };
        get.onsuccess = () => { db.close(); resolve(get.result instanceof Blob && get.result.size > 0); };
      };
    });
  }, { key, id: aId, blobId });
  expect(hasLegacyAttachment).toBe(true);
});

for (const fault of ['QuotaExceededError', 'SecurityError']) {
  test(`NOVA-016-101 remains stable with asynchronous saving on ${fault}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await seed(page);
    await open(page, aId);
    const before = await page.evaluate(key => localStorage.getItem(key), key);
    await page.evaluate(({ key, fault }) => {
      const original = Storage.prototype.setItem;
      const failure = { attempts: 0, restore: () => { Storage.prototype.setItem = original; } };
      Reflect.set(window, 'nova102WriteFault', failure);
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) {
          failure.attempts++;
          throw new DOMException('Synthetic storage failure', fault);
        }
        original.call(this, name, value);
      };
    }, { key, fault });
    const attempts = () => page.evaluate(() => Reflect.get(window, 'nova102WriteFault').attempts as number);

    await rename(page, 'Правка при отказе');
    const warning = page.getByRole('alert');
    await expect(warning).toContainText(fault === 'QuotaExceededError' ? 'Превышен лимит' : 'доступ к хранилищу ограничен');
    expect(await attempts()).toBe(1);
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(before);
    await expect(title(page)).toHaveText('Правка при отказе');

    await warning.getByRole('button', { name: 'Скрыть предупреждение' }).click();
    await expect(warning).toHaveCount(0);
    await page.getByTestId('top-notch-trigger').click();
    await expect(page.getByTestId('top-notch-panel')).toBeVisible();
    expect(await attempts()).toBe(1);
    await page.getByTestId('notch-close').click();
    await expect(page.getByTestId('top-notch-panel')).toHaveCount(0);

    await page.evaluate(() => Reflect.get(window, 'nova102WriteFault').restore());
    await rename(page, 'Правка после восстановления');
    const expected = { [aId]: 'Правка после восстановления', [bId]: 'Проект B' };
    await expect.poll(() => titles(page)).toEqual(expected);
    await expectReloaded([page], expected);
    expect(errors).toEqual([]);
  });
}
