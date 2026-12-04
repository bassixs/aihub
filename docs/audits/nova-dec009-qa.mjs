import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [target, revision, selection = 'all'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.match(revision, /^[a-f0-9]{40}$/);
const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
const key = 'aihub_v2_state', dbName = 'aihub_media_v2';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=';
const link = { id: 'qa-png', name: 'qa.png', size: 68, mimeType: 'image/png', kind: 'image', hasBlob: true };
const ids = ['qa-A', 'qa-B'];
const fixture = (media = true) => ({
  version: 0, revision: 7, projectRevisions: { 'qa-A': 5, 'qa-B': 7 },
  state: { projects: ids.map(id => ({ id, title: id, initialPrompt: id, tier: 'lite', modelId: 'nova-core-1', createdAt: 1,
    updatedAt: 1, messages: [{ id: id + '-history', role: 'user', text: 'QA история ' + id, createdAt: 1,
      ...(media ? { attachments: [link] } : {}) }] })),
    draftsByProjectId: Object.fromEntries(ids.map(id => [id, { text: 'QA черновик ' + id, attachments: media ? [link] : [] }])),
    reducedMotion: true },
});
const card = (p, id) => p.getByTestId('project-card-' + id);
const title = p => p.getByTestId('overlay-title-btn');
const field = p => p.getByTestId('overlay-title-input');
const draft = p => p.getByTestId('overlay-prompt-input');
const alert = p => p.getByRole('alert');
const raw = p => p.evaluate(key => localStorage.getItem(key), key);
const retry = p => p.getByRole('button', { name: 'Повторить загрузку проектов' }).click();
async function load(p) { await p.goto(url.href); await expect(p.getByTestId('top-notch-trigger')).toBeVisible(); }
async function open(p, id) { await card(p, id).getByTestId('project-open-btn').press('Enter'); await expect(title(p)).toBeVisible(); }
async function prepare(p, value) { await title(p).click(); await field(p).fill(value); }
async function rename(p, value) { await prepare(p, value); await field(p).press('Enter'); }
async function remove(p) {
  await p.getByTestId('overlay-delete-btn').click();
  await p.getByTestId('confirm-dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
}

async function setup(context, source, options = {}) {
  const page = await context.newPage();
  await page.route('**/dec009-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(new URL('/dec009-fixture', url).href);
  await page.evaluate(async ({ key, dbName, value, options, png, link }) => {
    localStorage.setItem(key, value);
    await new Promise((ok, bad) => {
      const open = indexedDB.open(dbName, options.authoritative ? 2 : 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore('blobs');
        if (options.authoritative) open.result.createObjectStore('projectSnapshots');
      };
      open.onerror = () => bad(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction([...db.objectStoreNames], 'readwrite');
        if (options.authoritative) tx.objectStore('projectSnapshots').put(options.authoritative, key);
        if (options.media) tx.objectStore('blobs').put(new Blob(
          [Uint8Array.from(atob(png), ch => ch.charCodeAt(0))], { type: 'image/png' }), link.id);
        tx.oncomplete = () => { if (options.block) window.qaOldDatabase = db; else db.close(); ok(); };
        tx.onabort = () => { db.close(); bad(tx.error); };
      };
    });
  }, { key, dbName, value: typeof source === 'string' ? source : JSON.stringify(source), options, png, link });
  return page;
}

async function get(p, name = 'projectSnapshots', id = key) {
  return p.evaluate(({ dbName, name, id }) => new Promise((ok, bad) => {
    const open = indexedDB.open(dbName);
    open.onerror = () => bad(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(name)) { db.close(); ok(null); return; }
      const tx = db.transaction(name);
      const q = tx.objectStore(name).get(id);
      tx.oncomplete = async () => {
        db.close();
        const value = q.result;
        ok(value instanceof Blob ? btoa(String.fromCharCode(...new Uint8Array(await value.arrayBuffer()))) : value ?? null);
      };
      tx.onabort = () => { db.close(); bad(tx.error); };
    };
  }), { dbName, name, id });
}

async function proveUI(p, id, expectedTitle, expectedDraft, withMedia = false) {
  await open(p, id);
  await expect(title(p)).toHaveText(expectedTitle);
  await expect(draft(p)).toHaveValue(expectedDraft);
  await expect(p.getByText('QA история ' + id, { exact: true })).toBeVisible();
  if (withMedia) {
    const img = p.getByTestId('overlay-attachments').getByRole('img', { name: link.name });
    await expect.poll(() => img.evaluate(el => el.naturalWidth)).toBe(1);
    assert.equal(await img.evaluate(async el =>
      btoa(String.fromCharCode(...new Uint8Array(await (await fetch(el.src)).arrayBuffer())))), png);
  }
  await p.getByTestId('overlay-close-btn').click();
  await expect(title(p)).toHaveCount(0);
}

async function migration(context, noLocks) {
  const source = fixture();
  const observer = await setup(context, source, { media: true });
  const a = await context.newPage(), b = await context.newPage();
  if (noLocks) for (const p of [a, b]) await p.addInitScript(() =>
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }));
  await Promise.all([load(a), load(b)]);
  const imported = await get(observer);
  assert.deepEqual(imported, source);
  assert.equal(await raw(observer), JSON.stringify(source));
  assert.equal(await get(observer, 'blobs', link.id), png);
  await Promise.all([proveUI(a, ids[0], ids[0], 'QA черновик ' + ids[0], true),
    proveUI(b, ids[1], ids[1], 'QA черновик ' + ids[1], true)]);
  const writer = await context.newPage();
  await load(writer);
  await writer.evaluate(key => {
    const set = Storage.prototype.setItem;
    window.qaLegacyWrites = 0;
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key) window.qaLegacyWrites++;
      return set.call(this, name, value);
    };
  }, key);
  await open(writer, ids[1]);
  await rename(writer, 'QA правка после импорта');
  await expect.poll(async () => (await get(observer))?.revision).toBe(8);
  assert.equal(await raw(observer), JSON.stringify(source));
  const newer = structuredClone(source);
  newer.revision = 700;
  await observer.evaluate(({ key, newer }) => localStorage.setItem(key, JSON.stringify(newer)), { key, newer });
  await Promise.all([load(a), load(b)]);
  await expect(card(a, ids[1])).toContainText('QA правка после импорта');
  await expect(card(b, ids[1])).toContainText('QA правка после импорта');
  await remove(writer);
  await expect.poll(async () => (await get(observer))?.state.projects.length).toBe(1);
  await open(writer, ids[0]);
  await remove(writer);
  await expect.poll(async () => (await get(observer))?.state.projects.length).toBe(0);
  const legacyWrites = await writer.evaluate(() => window.qaLegacyWrites);
  assert.equal(legacyWrites, 0);
  await Promise.all([load(a), load(b)]);
  for (const p of [a, b]) await expect(p.getByTestId('project-card-title')).toHaveCount(0);
  const empty = await get(observer);
  assert.equal(empty.revision, 10);
  assert.deepEqual(empty.projectRevisions, { 'qa-A': -10, 'qa-B': -9 });
  assert.equal(await raw(observer), JSON.stringify(newer));
  return { noLocks, imported, bytes: 68, preview: '1×1 both', empty, legacyWrites, unchangedLegacyRevision: newer.revision };
}

async function authority(context, empty) {
  const legacy = fixture(false);
  legacy.revision = 201;
  const authoritative = fixture();
  if (empty) {
    authoritative.state.projects = [];
    authoritative.state.draftsByProjectId = {};
    authoritative.projectRevisions = { 'qa-A': -9, 'qa-B': -10 };
  } else authoritative.state.projects[0].title = 'QA только IndexedDB';
  authoritative.revision = 10;
  const observer = await setup(context, legacy, { authoritative, media: true });
  const a = await context.newPage();
  await a.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      IDBFactory.prototype.open = open;
      throw new DOMException('QA open denied', 'SecurityError');
    };
  });
  await a.goto(url.href);
  const error = await alert(a).innerText();
  assert.match(error, /IndexedDB/);
  await expect(a.getByTestId('project-card-title')).toHaveCount(0);
  await expect(a.getByTestId('home-prompt-input')).toHaveCount(0);
  await retry(a);
  await expect(a.getByTestId('top-notch-trigger')).toBeVisible();
  if (empty) await expect(a.getByTestId('project-card-title')).toHaveCount(0);
  else await proveUI(a, ids[0], 'QA только IndexedDB', 'QA черновик qa-A', true);
  assert.deepEqual(await get(observer), authoritative);
  assert.equal(await raw(observer), JSON.stringify(legacy));
  return { empty, error, idbRevision: authoritative.revision, legacyRevision: legacy.revision, restored: true };
}

async function interruptedImport(context, type) {
  const source = fixture();
  const observer = await setup(context, source, { media: true, block: type === 'blocked' });
  const a = await context.newPage();
  if (type !== 'blocked') await a.addInitScript(type => {
    window.qaImport = { success: 0, abort: 0, complete: 0, sourceReads: 0 };
    if (type === 'read-denied') {
      const getter = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (key !== 'aihub_v2_state') return getter.call(this, key);
        window.qaImport.sourceReads++;
        Storage.prototype.getItem = getter;
        throw new DOMException('QA source denied', 'SecurityError');
      };
    } else {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.name !== 'projectSnapshots') return request;
        IDBObjectStore.prototype.add = add;
        this.transaction.addEventListener('complete', () => window.qaImport.complete++);
        this.transaction.addEventListener('abort', () => window.qaImport.abort++);
        request.addEventListener('success', () => { window.qaImport.success++; this.transaction.abort(); });
        return request;
      };
    }
  }, type);
  await a.goto(url.href);
  const warning = await alert(a).innerText();
  await expect(a.getByTestId('home-prompt-input')).toHaveCount(0);
  const counters = await a.evaluate(() => window.qaImport ?? null);
  if (type === 'blocked') await observer.evaluate(() => window.qaOldDatabase.close());
  assert.equal(await get(observer), null);
  assert.equal(await raw(observer), JSON.stringify(source));
  if (type === 'abort') assert.deepEqual(counters, { success: 1, abort: 1, complete: 0, sourceReads: 0 });
  if (type === 'read-denied') assert.equal(counters.sourceReads, 1);
  await retry(a);
  await expect(a.getByTestId('top-notch-trigger')).toBeVisible();
  assert.deepEqual(await get(observer), source);
  assert.equal(await get(observer, 'blobs', link.id), png);
  await proveUI(a, ids[0], ids[0], 'QA черновик qa-A', true);
  return { type, warning, counters, beforeMarker: null, importedRevision: source.revision, originalPreserved: true };
}

async function observeTransactions(p, tab, trace) {
  await p.exposeBinding('qaTrace', (_, e) => trace.push({ tab, ...e }));
  await p.evaluate(() => {
    let count = 0;
    const ids = new WeakMap();
    const txOpen = IDBDatabase.prototype.transaction;
    const log = (tx, event, details) => void window.qaTrace({
      tx: ids.get(tx), event, ms: performance.timeOrigin + performance.now(), ...details,
    });
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = txOpen.apply(this, args);
      if (tx.mode !== 'readwrite' || !tx.objectStoreNames.contains('projectSnapshots')) return tx;
      ids.set(tx, ++count);
      log(tx, 'transaction', { scope: [...tx.objectStoreNames], mode: tx.mode });
      for (const event of ['complete', 'abort']) tx.addEventListener(event, () => log(tx, event));
      return tx;
    };
    for (const name of ['get', 'put']) {
      const op = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (...args) {
        const tx = this.transaction;
        const active = ids.has(tx);
        const info = { store: this.name, revision: name === 'put' ? args[0]?.revision : undefined };
        if (active) log(tx, name, info);
        const request = op.apply(this, args);
        if (active) request.addEventListener('success', () => log(tx, name + '-success',
          { ...info, revision: name === 'get' ? request.result?.revision : info.revision }));
        return request;
      };
    }
  });
}

async function transactionOrder(context, reversed) {
  const original = fixture();
  const observer = await setup(context, original, { media: true });
  const a = await context.newPage(), b = await context.newPage();
  await load(a);
  await load(b);
  await Promise.all([open(a, ids[0]), open(b, ids[1])]);
  await Promise.all([prepare(a, 'QA A записано'), prepare(b, 'QA B записано')]);
  const trace = [];
  await Promise.all([observeTransactions(a, 'A', trace), observeTransactions(b, 'B', trace)]);
  await observer.evaluate(key => new Promise(ready => {
    void navigator.locks.request(key, () => new Promise(release => { window.qaRelease = release; ready(); }));
  }), key);
  const order = reversed ? [b, a] : [a, b];
  const pending = () => observer.evaluate(async key =>
    (await navigator.locks.query()).pending.filter(lock => lock.name === key).length, key);
  await field(order[0]).press('Enter');
  await expect.poll(pending).toBe(1);
  await field(order[1]).press('Enter');
  await expect.poll(pending).toBe(2);
  assert.deepEqual(await get(observer), original);
  await observer.evaluate(() => window.qaRelease());
  await expect.poll(async () => (await get(observer))?.revision).toBe(9);
  await expect.poll(() => trace.filter(e => e.event === 'complete').length).toBe(2);
  const events = trace.sort((x, y) => x.ms - y.ms);
  const origin = events[0].ms;
  for (const e of events) e.ms = Math.round((e.ms - origin) * 1000) / 1000;
  const orderNames = reversed ? ['B', 'A'] : ['A', 'B'];
  assert.deepEqual(events.filter(e => e.event === 'complete').map(e => e.tab), orderNames);
  for (const [index, tab] of orderNames.entries()) {
    const steps = events.filter(e => e.tab === tab);
    assert.deepEqual(steps.map(e => e.event), ['transaction', 'get', 'get-success', 'get', 'get-success', 'put', 'put-success', 'complete']);
    assert.ok(steps.every(e => e.tx === steps[0].tx));
    assert.deepEqual(steps[0].scope, ['blobs', 'projectSnapshots']);
    assert.equal(steps[2].revision, 7 + index);
    assert.equal(steps[6].revision, 8 + index);
  }
  const saved = await get(observer);
  await Promise.all([load(a), load(b)]);
  for (const page of [a, b]) {
    await expect(card(page, ids[0])).toContainText('QA A записано');
    await expect(card(page, ids[1])).toContainText('QA B записано');
  }
  assert.equal(await get(observer, 'blobs', link.id), png);
  return { order: orderNames, twoPending: true, events, diskRevision: saved.revision, versions: saved.projectRevisions, blobBytes: 68 };
}

async function mediaConflict(context, reverse, choice) {
  const source = fixture();
  source.state.projects[1].messages[0].attachments = [];
  source.state.draftsByProjectId[ids[0]].attachments = [];
  const observer = await setup(context, source, { media: true });
  const a = await context.newPage(), b = await context.newPage();
  await load(a);
  await load(b);
  await open(a, ids[1]);
  await open(b, ids[1]);
  await a.getByRole('button', { name: 'Удалить ' + link.name }).click();
  await expect.poll(async () => (await get(observer))?.state.draftsByProjectId[ids[1]].attachments.length).toBe(0);
  await a.getByTestId('overlay-close-btn').click();
  await expect(title(a)).toHaveCount(0);
  await open(a, ids[0]);
  await observer.evaluate(key => new Promise(ready => {
    void navigator.locks.request(key, () => new Promise(release => { window.qaRelease = release; ready(); }));
  }), key);
  const deleteA = () => remove(a);
  const editB = () => draft(b).fill('QA конфликтный черновик с PNG');
  const pending = () => observer.evaluate(async key =>
    (await navigator.locks.query()).pending.filter(lock => lock.name === key).length, key);
  await (reverse ? editB() : deleteA());
  await expect.poll(pending).toBe(1);
  await (reverse ? deleteA() : editB());
  await expect.poll(pending).toBe(2);
  const cancel = b.waitForEvent('dialog').then(async d => { const m = d.message(); await d.dismiss(); return m; });
  await observer.evaluate(() => window.qaRelease());
  const prompt = await cancel;
  assert.match(prompt, /Конфликт сохранения/);
  await expect(alert(b)).toContainText('Правка в памяти');
  await expect(draft(b)).toHaveValue('QA конфликтный черновик с PNG');
  await expect.poll(async () => (await get(observer))?.state.projects.length).toBe(1);
  const beforeChoice = await get(observer);
  assert.equal(await get(observer, 'blobs', link.id), png);
  await a.bringToFront();
  let observed = false;
  const decide = b.waitForEvent('dialog').then(async d => { observed = true; await d.accept(choice); });
  await b.bringToFront();
  if (!observed) await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  await decide;
  const expected = choice === '1' ? 'QA конфликтный черновик с PNG' : 'QA черновик qa-B';
  await expect(draft(b)).toHaveValue(expected);
  await expect.poll(async () => (await get(observer))?.state.draftsByProjectId[ids[1]].text).toBe(expected);
  await expect.poll(pending).toBe(0);
  let cleanupMs = null;
  if (choice === '1') {
    await load(b);
    await proveUI(b, ids[1], ids[1], expected, true);
    assert.equal(await get(observer, 'blobs', link.id), png);
    await open(b, ids[1]);
    await b.getByRole('button', { name: 'Удалить ' + link.name }).click();
    await expect.poll(async () => (await get(observer))?.state.draftsByProjectId[ids[1]].attachments.length).toBe(0);
  }
  const begin = Date.now();
  await expect.poll(() => get(observer, 'blobs', link.id), { timeout: 24000 }).toBeNull();
  cleanupMs = Date.now() - begin;
  const final = await get(observer);
  assert.equal(final.state.draftsByProjectId[ids[1]].attachments.length, 0);
  const unexpectedDialogs = [];
  b.on('dialog', async d => { unexpectedDialogs.push(d.type()); await d.accept(); });
  await Promise.all([load(a), load(b)]);
  assert.deepEqual(unexpectedDialogs, []);
  await proveUI(b, ids[1], ids[1], expected);
  for (const p of [a, b]) await expect(card(p, ids[0])).toHaveCount(0);
  return { order: reverse ? 'B,A' : 'A,B', choice, pending: 2, bytesAfterCancel: 68,
    beforeChoiceRevision: beforeChoice.revision, finalRevision: final.revision, cleanupMs, bytesAfterCleanup: 0,
    cleanReload: true };
}

async function failWrite(p, mode) {
  await p.evaluate(mode => {
    const put = IDBObjectStore.prototype.put;
    window.qaFailures = { attempts: 0, success: 0, abort: 0, complete: 0 };
    window.qaRestore = () => { window.qaMode = 'normal'; };
    window.qaMode = mode;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name !== 'projectSnapshots') return put.apply(this, args);
      const tx = this.transaction;
      window.qaFailures.attempts++;
      tx.addEventListener('abort', () => window.qaFailures.abort++);
      tx.addEventListener('complete', () => window.qaFailures.complete++);
      if (window.qaMode !== 'normal' && window.qaMode !== 'after-success') throw new DOMException('QA write failed', window.qaMode);
      const request = put.apply(this, args);
      request.addEventListener('success', () => {
        window.qaFailures.success++;
        if (window.qaMode === 'after-success') tx.abort();
      });
      return request;
    };
  }, mode);
}
const counts = p => p.evaluate(() => window.qaFailures);

async function faultMatrix(context, mode, size) {
  const source = fixture(false);
  const damaged = mode === 'damaged';
  const observer = await setup(context, damaged ? '{"state":' : source);
  const a = await context.newPage();
  await a.setViewportSize(size);
  if (damaged) {
    await a.addInitScript(() => {
      window.qaAdds = 0;
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name === 'projectSnapshots') window.qaAdds++;
        return add.apply(this, args);
      };
    });
    await a.goto(url.href);
    const warning = await alert(a).innerText();
    assert.match(warning, /прежние проекты/);
    await a.getByRole('button', { name: 'Скрыть предупреждение' }).click();
    await expect(alert(a)).toHaveCount(0);
    assert.equal(await a.evaluate(() => window.qaAdds), 0);
    assert.equal(await get(observer), null);
    assert.equal(await raw(observer), '{"state":');
    await observer.evaluate(({ key, source }) => localStorage.setItem(key, JSON.stringify(source)), { key, source });
    await retry(a);
    await proveUI(a, ids[0], ids[0], 'QA черновик qa-A');
    assert.deepEqual(await get(observer), source);
    return { mode, size, warning, writes: 0, originalPreserved: true, retryLoaded: true };
  }

  await load(a);
  await open(a, ids[0]);
  await failWrite(a, mode);
  await rename(a, 'QA сохранённый ввод после отказа');
  const expectedWarning = mode === 'QuotaExceededError' ? /лимит/ : /ограничен|прервана/;
  await expect(alert(a)).toContainText(expectedWarning);
  const first = await counts(a);
  assert.deepEqual(first, { attempts: 1, success: mode === 'after-success' ? 1 : 0, abort: 1, complete: 0 });
  assert.deepEqual(await get(observer), source);
  await expect(title(a)).toHaveText('QA сохранённый ввод после отказа');
  let unload = null;
  if (mode === 'after-success') {
    const dialog = a.waitForEvent('dialog').then(async d => { unload = d.type(); await d.dismiss(); });
    await a.close({ runBeforeUnload: true });
    await dialog;
    assert.equal(unload, 'beforeunload');
    await expect(title(a)).toHaveText('QA сохранённый ввод после отказа');
  }
  await a.getByRole('button', { name: 'Скрыть предупреждение' }).click();
  await expect(alert(a)).toHaveCount(0);
  assert.deepEqual(await counts(a), first);
  // Preserve the removed unit test's second failing attempt and original draft.
  await draft(a).fill('QA черновик при повторном отказе');
  await expect(alert(a)).toContainText(expectedWarning);
  const second = await counts(a);
  assert.deepEqual(second, { attempts: 2, success: mode === 'after-success' ? 2 : 0, abort: 2, complete: 0 });
  assert.deepEqual(await get(observer), source);
  await expect(draft(a)).toHaveValue('QA черновик при повторном отказе');
  await a.evaluate(() => window.qaRestore());
  await rename(a, 'QA подтверждённая правка');
  await expect.poll(() => counts(a)).toEqual({ attempts: 3, success: second.success + 1, abort: 2, complete: 1 });
  const final = await get(observer);
  assert.equal(final.revision, 8);
  assert.equal(final.state.draftsByProjectId[ids[0]].text, 'QA черновик при повторном отказе');
  assert.equal(await raw(observer), JSON.stringify(source));
  assert.ok(!Object.hasOwn(final.state, 'storageWarning'));
  const check = await context.newPage();
  await load(check);
  await proveUI(check, ids[0], 'QA подтверждённая правка', 'QA черновик при повторном отказе');
  await expect(alert(check)).toHaveCount(0);
  const unexpectedDialogs = [];
  a.on('dialog', async d => { unexpectedDialogs.push(d.type()); await d.accept(); });
  await load(a);
  assert.deepEqual(unexpectedDialogs, []);
  return { mode, size, first, second, finalCounts: { attempts: 3, complete: 1, abort: 2 },
    unload, cleanReload: true, previousSnapshotPreserved: true, finalRevision: final.revision };
}

const jobs = [
  ['authority', 'separated-nonempty', c => authority(c, false)],
  ['authority', 'separated-empty', c => authority(c, true)],
  ['migration', 'dual-import-locks', c => migration(c, false)],
  ['migration', 'dual-import-no-locks', c => migration(c, true)],
  ...['abort', 'read-denied', 'blocked'].map(type => ['migration', 'migration-' + type, c => interruptedImport(c, type)]),
  ['atomic', 'A-then-B', c => transactionOrder(c, false)],
  ['atomic', 'B-then-A', c => transactionOrder(c, true)],
  ['atomic', 'put-success-abort', c => faultMatrix(c, 'after-success', { width: 1440, height: 900 })],
  ...[false, true].flatMap(reverse => ['1', '2'].map(choice =>
    ['media', 'media-' + (reverse ? 'BA' : 'AB') + '-' + choice, c => mediaConflict(c, reverse, choice)])),
  ...[{ width: 1440, height: 900 }, { width: 390, height: 844 }].flatMap(size =>
    ['QuotaExceededError', 'SecurityError', 'damaged'].map(mode =>
      ['101', size.width + '-' + mode, c => faultMatrix(c, mode, size)])),
];

try {
  const results = [];
  for (const [group, scenario, run] of jobs) {
    if (!['all', group, scenario].includes(selection)) continue;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    context.setDefaultTimeout(7500);
    await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
    const errors = [];
    context.on('page', p => {
      p.on('pageerror', e => errors.push(e.message));
      p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    });
    try { results.push({ group, scenario, ...await run(context), pass: errors.length === 0, errors }); }
    catch (e) { results.push({ group, scenario, pass: false, error: e.message, errors }); }
    finally { await context.close(); }
  }
  assert.ok(results.length);
  console.log(JSON.stringify({ revision, url: url.href, chromium: browser.version(), results }, null, 2));
  process.exitCode = results.some(result => !result.pass) ? 1 : 0;
} finally { await browser.close(); }
