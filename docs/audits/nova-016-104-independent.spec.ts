import { expect, test, type Page } from '@playwright/test';
import { savedSnapshot } from './storageFixtures';

const mib = 1024 * 1024;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=', 'base64');
const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: png });
const chip = (page: Page, name: string) => page.getByTestId(/^attachment-chip-/).filter({ hasText: name });
const input = (page: Page, scope: string) => page.getByTestId(scope + '-file-input');
const last = async (page: Page) => (await savedSnapshot(page))?.state.projects[0]?.messages.at(-1)?.generation;

async function blobs(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('aihub_media_v2');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise<{ id: string; size: number }[]>((resolve, reject) => {
      const tx = db.transaction('blobs');
      const cursor = tx.objectStore('blobs').openCursor();
      const result: { id: string; size: number }[] = [];
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (row) {
          result.push({ id: String(row.key), size: (row.value as Blob).size });
          row.continue();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
    }).finally(() => db.close());
    return rows;
  });
}

async function load(page: Page) {
  await page.goto('./');
  await expect(page.getByTestId('top-notch-trigger')).toBeVisible();
}

async function create(page: Page) {
  await page.getByTestId('home-prompt-input').fill('Независимый синтетический проект QA');
  await page.getByTestId('home-submit-btn').click();
  await expect.poll(async () => (await last(page))?.state, { timeout: 12_000 }).toBe('success');
  return (await savedSnapshot(page))!.state.projects[0].id;
}

async function open(page: Page, id: string) {
  await page.getByTestId('project-card-' + id).getByTestId('project-open-btn').press('Enter');
  await expect(page.getByTestId('overlay-prompt-input')).toBeVisible();
}

async function batch(page: Page, scope: string, files: { name: string; type: string; size: number }[]) {
  await input(page, scope).evaluate((element, payload) => {
    const transfer = new DataTransfer();
    for (const { name, type, size } of payload) {
      transfer.items.add(new File([new Uint8Array(size)], name, { type }));
    }
    (element as HTMLInputElement).files = transfer.files;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, files);
}

test.beforeEach(async ({ context }) => {
  await context.route('https://fonts.googleapis.com/**', route =>
    route.fulfill({ contentType: 'text/css', body: '' }));
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`retry terminal state with original Blob at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const events: string[] = [];
    page.on('pageerror', error => events.push(error.name));
    await load(page);
    const id = await create(page);
    await page.getByTestId('toggle-adapter-outcome-btn').click();
    await input(page, 'overlay').setInputFiles(picture('original.png'));
    await expect.poll(() => blobs(page)).toHaveLength(1);
    const [original] = await blobs(page);
    await expect(chip(page, 'original.png').getByRole('img')).toBeVisible();
    const prompt = 'Исходный запрос QA с вложением';
    await page.getByTestId('overlay-prompt-input').fill(prompt);
    await page.getByTestId('overlay-send-btn').click();
    await expect.poll(async () => (await last(page))?.state, { timeout: 12_000 }).toBe('error');
    const failed = (await last(page))!;
    expect(failed.sourceAttachments?.[0].id).toBe(original.id);
    await page.reload();
    await open(page, id);
    const bytes = await chip(page, 'original.png').getByRole('img').evaluate(async image =>
      Array.from(new Uint8Array(await (await fetch((image as HTMLImageElement).src)).arrayBuffer())));
    expect(bytes).toEqual([...png]);
    await page.getByTestId('toggle-adapter-outcome-btn').click();
    const started = Date.now();
    await page.getByTestId('retry-generation-btn').click();
    const states: Record<string, number> = {};
    let terminalWithin12s = false;
    try {
      await expect.poll(async () => {
        const retry = await last(page);
        if (!retry || retry.id === failed.id) return;
        const state = retry.state + ': ' + retry.stageLabel;
        states[state] ??= Date.now() - started;
        return retry.state;
      }, { timeout: 12_000, intervals: [100, 150, 200] }).toBe('success');
      terminalWithin12s = true;
      const done = (await last(page))!;
      expect(done).toMatchObject({ state: 'success', modelId: failed.modelId, prompt, sourceAttachments: failed.sourceAttachments });
      expect(done.id).not.toBe(failed.id);
      expect(done.imageUrl).toContain('.webp');
      await expect(page.getByTestId('generation-frame-success')).toHaveCount(2);
      await expect(page.getByText('Учтено вложений: 1.', { exact: false })).toBeVisible();
      expect(await blobs(page)).toEqual([original]);
      await page.reload();
      await open(page, id);
      expect(await last(page)).toMatchObject({ id: done.id, state: 'success' });
      expect(events).toEqual([]);
    } finally {
      console.log(JSON.stringify({ kind: 'retry', viewport: viewport.width, terminalWithin12s, states, events }));
    }
  });
}

test('mixed limits and overlapping selections do not issue rejected Blob puts', async ({ context, page }) => {
  await load(page);
  const holder = await context.newPage();
  await load(holder);
  await holder.evaluate(() => {
    void navigator.locks.request('qa-upload-gate', () => new Promise<void>(resolve => {
      Reflect.set(window, 'releaseUpload', resolve);
    }));
  });
  await expect.poll(() => holder.evaluate(() => typeof Reflect.get(window, 'releaseUpload'))).toBe('function');
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks);
    const put = IDBObjectStore.prototype.put;
    const names: string[] = [];
    let held = false;
    Reflect.set(window, 'qaPuts', names);
    navigator.locks.request = ((...args: unknown[]) => {
      if (!held && String(args[0]).startsWith('aihub-media:att_')) {
        held = true;
        Reflect.set(window, 'qaWaiting', true);
        return request('qa-upload-gate', () => undefined).then(() => Reflect.apply(request, navigator.locks, args));
      }
      return Reflect.apply(request, navigator.locks, args);
    }) as typeof navigator.locks.request;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') names.push((args[0] as File).name);
      return put.apply(this, args);
    };
  });
  const listed = (name: string, size: number, type = 'video/mp4') => ({ name, type, size });
  await batch(page, 'home', [listed('type.svg', 1, 'image/svg+xml'), listed('zero.mp4', 0),
    listed('first.mp4', 16 * mib), listed('oversize.mp4', 16 * mib + 1), listed('small.mp4', 1)]);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'qaWaiting'))).toBe(true);
  await batch(page, 'home', [listed('busy.mp4', 1)]);
  const notice = page.getByTestId('home-attachment-notice');
  await expect(notice).toContainText('Дождитесь загрузки');
  expect(await blobs(page)).toEqual([]);
  await holder.evaluate(() => Reflect.get(window, 'releaseUpload')());
  await expect(notice).toContainText('тип файла не поддерживается');
  await expect(notice).toContainText('Пустой файл');
  await expect(notice).toContainText('16 МиБ');
  await expect(chip(page, 'small.mp4')).toHaveAttribute('data-media-status', 'stored');
  await batch(page, 'home', [listed('exact.mp4', 16 * mib - 1), listed('over-total.mp4', 1)]);
  await expect(notice).toContainText('32 МиБ');
  await expect(chip(page, 'exact.mp4')).toHaveAttribute('data-media-status', 'stored');
  expect((await blobs(page)).reduce((sum, item) => sum + item.size, 0)).toBe(32 * mib);
  expect(await page.evaluate(() => Reflect.get(window, 'qaPuts'))).toEqual(['first.mp4', 'small.mp4', 'exact.mp4']);
});

test('a committed upload interrupted by tab close is collected by another real tab', async ({ context, page }) => {
  await load(page);
  const id = await create(page);
  const before = await savedSnapshot(page);
  const upload = await context.newPage();
  await load(upload);
  await open(upload, id);
  await upload.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    const request = navigator.locks.request.bind(navigator.locks);
    let count = 0;
    navigator.locks.request = ((...args: unknown[]) => {
      if (String(args[0]).startsWith('aihub-media:att_') && ++count === 2) {
        Reflect.set(window, 'qaSecondUploadBlocked', true);
        return new Promise(() => {});
      }
      return Reflect.apply(request, navigator.locks, args);
    }) as typeof navigator.locks.request;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') this.transaction.addEventListener('complete', () => {
        Reflect.set(window, 'qaFirstUploadCommitted', true);
      });
      return put.apply(this, args);
    };
  });
  await input(upload, 'overlay').setInputFiles([picture('first.png'), picture('second.png')]);
  await expect.poll(() => upload.evaluate(() => [Reflect.get(window, 'qaFirstUploadCommitted'),
    Reflect.get(window, 'qaSecondUploadBlocked')])).toEqual([true, true]);
  const [record] = await blobs(page);
  expect(record.size).toBe(png.length);
  const held = await page.evaluate(() => navigator.locks.query());
  expect(held.held?.some(lock => lock.name === 'aihub-media:' + record.id)).toBe(true);
  expect(await savedSnapshot(page)).toEqual(before);
  await upload.close();
  await expect.poll(() => blobs(page), { timeout: 22_000 }).toEqual([]);
  expect(await savedSnapshot(page)).toEqual(before);
});

test('Blob transaction abort after request success preserves the durable draft and releases the temporary preview', async ({ context, page }) => {
  await load(page);
  const id = await create(page);
  await input(page, 'overlay').setInputFiles(picture('durable.png'));
  await expect.poll(async () => (await savedSnapshot(page))?.state.draftsByProjectId[id]?.attachments).toHaveLength(1);
  const before = await savedSnapshot(page);
  const [record] = await blobs(page);

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    const revoke = URL.revokeObjectURL.bind(URL);
    const trace = { succeeded: 0, aborted: 0, committed: 0, revoked: [] as string[] };
    Reflect.set(window, 'qaAbortEvidence', trace);
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'blobs') {
        const tx = this.transaction;
        tx.addEventListener('abort', () => trace.aborted++);
        tx.addEventListener('complete', () => trace.committed++);
        request.addEventListener('success', () => {
          trace.succeeded++;
          tx.abort();
        });
      }
      return request;
    };
    URL.revokeObjectURL = url => {
      trace.revoked.push(url);
      revoke(url);
    };
  });
  await input(page, 'overlay').setInputFiles(picture('aborted.png'));
  const temporary = chip(page, 'aborted.png');
  await expect(temporary).toHaveAttribute('data-media-status', 'temporary');
  await expect(temporary).toContainText('Только в этой вкладке');
  await expect(page.getByTestId('storage-warning-banner')).toBeVisible();
  const url = await temporary.getByRole('img').getAttribute('src');
  expect(url).toMatch(/^blob:/);
  expect(await page.evaluate(() => Reflect.get(window, 'qaAbortEvidence'))).toMatchObject({
    succeeded: 1, aborted: 1, committed: 0,
  });
  expect(await savedSnapshot(page)).toEqual(before);
  expect(await blobs(page)).toEqual([record]);

  const fresh = await context.newPage();
  await load(fresh);
  await open(fresh, id);
  await expect(chip(fresh, 'durable.png')).toHaveAttribute('data-media-status', 'stored');
  await expect(chip(fresh, 'aborted.png')).toHaveCount(0);
  await temporary.getByRole('button').click();
  await expect(temporary).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'qaAbortEvidence').revoked)).toContain(url);
  expect(await blobs(fresh)).toEqual([record]);
});

test('temporary budget is shared by the draft and home and is restored after removal', async ({ page }) => {
  await load(page);
  await create(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'blobs') throw new DOMException('Synthetic quota denial', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  const video = (name: string, size = 16 * mib) => ({ name, type: 'video/mp4', size });
  await batch(page, 'overlay', [video('draft-one.mp4'), video('draft-two.mp4')]);
  await expect(chip(page, 'draft-two.mp4')).toHaveAttribute('data-media-status', 'temporary');
  await page.getByTestId('overlay-close-btn').click();
  await batch(page, 'home', [video('tiny.mp4', 1)]);
  await expect(page.getByTestId('home-attachment-notice')).toContainText('Временная память заполнена');
  await expect(chip(page, 'tiny.mp4')).toHaveCount(0);
  const id = (await savedSnapshot(page))!.state.projects[0].id;
  await open(page, id);
  await chip(page, 'draft-one.mp4').getByRole('button').click();
  await expect(chip(page, 'draft-one.mp4')).toHaveCount(0);
  await page.getByTestId('overlay-close-btn').click();
  await batch(page, 'home', [video('reused.mp4')]);
  await expect(chip(page, 'reused.mp4')).toHaveAttribute('data-media-status', 'temporary');
  expect(await blobs(page)).toEqual([]);
  expect((await savedSnapshot(page))?.state.draftsByProjectId[id]?.attachments ?? []).toEqual([]);
});
