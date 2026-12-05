import { expect, test, type Page } from '@playwright/test';
import { savedSnapshot } from './storageFixtures';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=';
const mib = 1024 * 1024;
const home = (page: Page) => page.getByTestId('home-file-input');
const overlay = (page: Page) => page.getByTestId('overlay-file-input');
const chip = (page: Page, name: string) => page.getByTestId(/^attachment-chip-/).filter({ hasText: name });

async function readBlobKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const open = indexedDB.open('aihub_media_v2');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('blobs');
      const get = tx.objectStore('blobs').getAllKeys();
      tx.oncomplete = () => { db.close(); resolve(get.result.map(String).sort()); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

async function startProject(page: Page) {
  await page.getByTestId('home-prompt-input').fill('Проект для проверки вложений');
  await page.getByTestId('home-submit-btn').click();
  await expect(page.getByTestId('generation-frame-success')).toBeVisible();
  await expect.poll(async () => (await savedSnapshot(page))?.state.projects[0]?.messages[1].generation?.state).toBe('success');
}

async function load(page: Page) {
  await page.goto('./');
  await expect(page.getByTestId('top-notch-trigger')).toBeVisible();
}

const file = (name: string) => ({ name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });

test.beforeEach(async ({ context }) => {
  await context.route('https://fonts.googleapis.com/**', route =>
    route.fulfill({ contentType: 'text/css', body: '' }));
});

test('NOVA-016-104 removes home attachments and releases Object URLs on repeated cycles', async ({ page }) => {
  await load(page);
  await page.evaluate(() => {
    const revoke = URL.revokeObjectURL;
    const revoked: string[] = [];
    Reflect.set(window, 'attachmentRevocations', revoked);
    URL.revokeObjectURL = url => { revoked.push(url); revoke.call(URL, url); };
  });
  for (let cycle = 0; cycle < 3; cycle++) {
    await home(page).setInputFiles(file('home.png'));
    const attachment = chip(page, 'home.png');
    await expect(attachment).toHaveAttribute('data-media-status', 'stored');
    const url = await attachment.getByRole('img').getAttribute('src');
    expect(url).toMatch(/^blob:/);
    await expect.poll(() => readBlobKeys(page)).toHaveLength(1);
    await attachment.getByRole('button', { name: 'Удалить home.png' }).click();
    await expect(attachment).toHaveCount(0);
    await expect.poll(() => readBlobKeys(page)).toEqual([]);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'attachmentRevocations') as string[])).toContain(url);
  }
});

test('NOVA-016-104 validates MIME, empty files, per-file size and aggregate limits before writing', async ({ page }) => {
  await load(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    Reflect.set(window, 'attachmentPuts', 0);
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') Reflect.set(window, 'attachmentPuts', Reflect.get(window, 'attachmentPuts') + 1);
      return put.apply(this, args);
    };
  });
  const putCount = () => page.evaluate(() => Reflect.get(window, 'attachmentPuts') as number);
  const batch = async (input: string, files: { name: string; type: string; size: number }[]) => {
    await page.getByTestId(input).evaluate((element, files) => {
      const transfer = new DataTransfer();
      for (const { name, type, size } of files) transfer.items.add(new File([new Uint8Array(size)], name, { type }));
      (element as HTMLInputElement).files = transfer.files;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }, files);
  };
  await batch('home-file-input', [
    { name: 'wrong.svg', type: 'image/svg+xml', size: 12 },
    { name: 'empty.png', type: 'image/png', size: 0 },
    { name: 'oversize.mp4', type: 'video/mp4', size: 16 * mib + 1 },
  ]);
  const notice = page.getByTestId('home-attachment-notice');
  await expect(notice).toContainText('тип файла не поддерживается');
  await expect(notice).toContainText('Пустой файл');
  await expect(notice).toContainText('16 МиБ');
  expect(await putCount()).toBe(0);
  expect(await readBlobKeys(page)).toEqual([]);

  await batch('home-file-input', [
    { name: 'a.mp4', type: 'video/mp4', size: 16 * mib },
    { name: 'b.mp4', type: 'video/mp4', size: 16 * mib },
  ]);
  await expect(chip(page, 'b.mp4')).toHaveAttribute('data-media-status', 'stored');
  await batch('home-file-input', [{ name: 'c.mp4', type: 'video/mp4', size: 1 }]);
  await expect(notice).toContainText('32 МиБ');
  expect(await putCount()).toBe(2);

  await chip(page, 'a.mp4').getByRole('button').click();
  await chip(page, 'b.mp4').getByRole('button').click();
  await expect.poll(() => readBlobKeys(page), { timeout: 22_000 }).toEqual([]);
  await startProject(page);
  await overlay(page).setInputFiles(Array.from({ length: 7 }, (_, index) => file(`draft-${index}.png`)));
  await expect(chip(page, 'draft-6.png')).toHaveAttribute('data-media-status', 'stored');
  await overlay(page).setInputFiles([file('eighth.png'), file('ninth.png')]);
  await expect(page.getByTestId('overlay-attachment-notice')).toContainText('не более 8');
  await expect(chip(page, 'eighth.png')).toHaveAttribute('data-media-status', 'stored');
  await expect(chip(page, 'ninth.png')).toHaveCount(0);
  expect(await putCount()).toBe(10);
  expect(await readBlobKeys(page)).toHaveLength(8);
});

test('NOVA-016-104 preserves history and retries across draft removal, reload and project deletion', async ({ page }) => {
  await load(page);
  await startProject(page);
  const id = (await savedSnapshot(page))!.state.projects[0].id;
  await overlay(page).setInputFiles(file('discard.png'));
  await expect.poll(async () => (await savedSnapshot(page))?.state.draftsByProjectId[id]?.attachments).toHaveLength(1);
  await chip(page, 'discard.png').getByRole('button').click();
  await expect.poll(() => readBlobKeys(page)).toEqual([]);

  await page.getByTestId('toggle-adapter-outcome-btn').click();
  await overlay(page).setInputFiles(file('retained.png'));
  await expect(chip(page, 'retained.png')).toHaveAttribute('data-media-status', 'stored');
  await page.getByTestId('overlay-prompt-input').fill('Исходное описание вложения');
  await page.getByTestId('overlay-send-btn').click();
  await expect(page.getByTestId('generation-frame-error')).toBeVisible();
  await expect.poll(async () => (await savedSnapshot(page))?.state.projects[0]?.messages.at(-1)?.generation?.state).toBe('error');
  const [blobId] = await readBlobKeys(page);
  expect(blobId).toBeTruthy();
  await page.reload();
  await page.getByTestId(`project-card-${id}`).getByTestId('project-open-btn').press('Enter');
  await expect(chip(page, 'retained.png')).toHaveAttribute('data-media-status', 'stored');
  await page.getByTestId('toggle-adapter-outcome-btn').click();
  const beforeRetry = (await savedSnapshot(page))!.state.projects[0].messages.at(-1)!.generation!;
  await page.getByTestId('retry-generation-btn').click();
  await expect.poll(async () => {
    const retry = (await savedSnapshot(page))?.state.projects[0]?.messages.at(-1)?.generation;
    if (retry && retry.id !== beforeRetry.id) return retry;
  }).toMatchObject({ prompt: 'Исходное описание вложения', sourceAttachments: [{ id: blobId }] });
  expect(await readBlobKeys(page)).toEqual([blobId]);
  await page.getByTestId('overlay-delete-btn').click();
  await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(() => readBlobKeys(page)).toEqual([]);
});

test('NOVA-016-104 distinguishes temporary previews from durable files and marks a missing saved Blob', async ({ page }) => {
  await load(page);
  await startProject(page);
  const id = (await savedSnapshot(page))!.state.projects[0].id;
  await overlay(page).setInputFiles(file('persisted.png'));
  await expect.poll(async () => (await savedSnapshot(page))?.state.draftsByProjectId[id]?.attachments).toHaveLength(1);
  const before = await savedSnapshot(page);
  const [durable] = await readBlobKeys(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    Reflect.set(window, 'restoreAttachmentPut', () => { IDBObjectStore.prototype.put = put; });
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') throw new DOMException('Denied', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await overlay(page).setInputFiles(file('temporary.png'));
  await expect(page.getByTestId('overlay-attachment-notice')).toContainText('Не удалось записать');
  const temp = chip(page, 'temporary.png');
  await expect(temp).toHaveAttribute('data-media-status', 'temporary');
  await expect(temp).toContainText('Только в этой вкладке');
  await expect(page.getByTestId('storage-warning-banner')).toBeVisible();
  expect(await readBlobKeys(page)).toEqual([durable]);
  expect(await savedSnapshot(page)).toEqual(before);
  await temp.getByRole('button').click();
  await expect(temp).toHaveCount(0);
  await page.evaluate(() => Reflect.get(window, 'restoreAttachmentPut')());
  await expect.poll(async () => (await savedSnapshot(page))?.revision).not.toBe(before?.revision);

  await page.evaluate(id => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('aihub_media_v2');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').delete(id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), durable);
  await page.reload();
  await page.getByTestId(`project-card-${id}`).getByTestId('project-open-btn').press('Enter');
  await expect(chip(page, 'temporary.png')).toHaveCount(0);
  await expect(chip(page, 'persisted.png')).toHaveAttribute('data-media-status', 'missing');
  await expect(chip(page, 'persisted.png')).toContainText('Файл отсутствует');
});
