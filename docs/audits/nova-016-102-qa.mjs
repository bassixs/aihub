import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [target, revision, selection = 'all'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/aihub/');
assert.match(revision, /^[a-f0-9]{40}$/);
const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
const key = 'aihub_v2_state';
const first = 'qa-a', second = 'qa-b', time = 1700000000000;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=', 'base64');
const attachment = { id: 'qa-shared', name: 'qa-shared.png', size: png.length, mimeType: 'image/png', kind: 'image', hasBlob: true };
const legacy = { state: { projects: [first, second].map((id, i) => ({
  id, title: i ? 'QA B' : 'QA A', initialPrompt: 'QA исходный запрос', modelId: 'nova-core-1', tier: 'lite',
  messages: [{ id: 'qa-history-' + id, role: 'user', text: 'QA исходная история', createdAt: time }],
  createdAt: time, updatedAt: time,
})), draftsByProjectId: {}, reducedMotion: true }, version: 0 };

const card = (p, id) => p.getByTestId('project-card-' + id);
const title = p => p.getByTestId('overlay-title-btn');
const input = p => p.getByTestId('overlay-title-input');
const draft = p => p.getByTestId('overlay-prompt-input');
const alert = p => p.getByRole('alert');
const read = p => p.evaluate(key => localStorage.getItem(key), key);
const snapshot = async p => JSON.parse(await read(p));
const titles = s => Object.fromEntries(s.state.projects.map(p => [p.id, p.title]));
const summary = s => ({
  revision: s.revision ?? null, titles: titles(s), versions: s.projectRevisions ?? {},
  drafts: s.state.draftsByProjectId, history: Object.fromEntries(s.state.projects.map(p => [p.id, p.messages.map(m => m.text)])),
});
const poll = async (probe, expected) => {
  try {
    await expect.poll(probe, { timeout: 5000 }).toEqual(expected);
    return true;
  } catch (error) {
    if (error.name !== 'Error') throw error;
    return false;
  }
};
const must = async (probe, expected) => assert.equal(await poll(probe, expected), true, 'Missing scenario precondition');

async function load(p) {
  assert.equal((await p.goto(url.href)).status(), 200);
  await expect(p.getByTestId('top-notch-trigger')).toBeVisible();
}

async function setup(context, fixture = legacy, options = {}) {
  const a = await context.newPage(), b = await context.newPage(), gate = await context.newPage();
  await load(gate);
  await gate.evaluate(async ({ key, fixture, bytes, blobId }) => {
    localStorage.setItem(key, JSON.stringify(fixture));
    await new Promise((done, reject) => {
      const req = indexedDB.open('aihub_media_v2', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('blobs');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('blobs', 'readwrite');
        tx.objectStore('blobs').put(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }), blobId);
        tx.oncomplete = () => { db.close(); done(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, { key, fixture, bytes: [...png], blobId: attachment.id });
  if (options.noLocks) await b.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
  if (options.noStorageEvents) await b.addInitScript(() =>
    window.addEventListener('storage', event => event.stopImmediatePropagation(), true));
  for (const [page, tab] of [[a, 'A'], [b, 'B']]) {
    const log = [];
    options.logs?.set(tab, log);
    await page.exposeBinding('qaLog', (_, data) => log.push({ tab, ...data }));
    await page.addInitScript(key => {
      const report = (event, detail = {}) => { void window.qaLog({ event, ms: performance.timeOrigin + performance.now(), ...detail }); };
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) {
          report('write-attempt');
          if (window.qaWriteFault) throw new DOMException('QA synthetic failure', window.qaWriteFault);
          write.call(this, name, value);
          report('write-complete', { revision: JSON.parse(value).revision ?? null });
        } else write.call(this, name, value);
      };
      if (!navigator.locks) return;
      const manager = navigator.locks;
      const request = manager.request.bind(manager);
      manager.request = (name, callback) => {
        report('request');
        if (window.qaRejectLock) { report('rejected'); return Promise.reject(new Error('QA lock rejected')); }
        return request(name, lock => {
          report('acquired');
          return callback(lock);
        });
      };
    }, key);
  }
  await Promise.all([load(a), load(b)]);
  return { a, b, gate };
}

async function open(page, id) {
  await card(page, id).getByTestId('project-open-btn').press('Enter');
  await expect(title(page)).toBeVisible();
}
async function close(page) {
  await page.getByTestId('overlay-close-btn').click();
  await expect(title(page)).toHaveCount(0);
}
async function prepare(page, text) {
  await title(page).click();
  await input(page).fill(text);
}
const submit = p => input(p).press('Enter');
async function rename(p, text) { await prepare(p, text); await submit(p); }
async function remove(p) {
  await p.getByTestId('overlay-delete-btn').click();
  await p.getByTestId('confirm-dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
}

async function hold(gate) {
  return gate.evaluate(key => new Promise(ready => {
    void navigator.locks.request(key, () => new Promise(release => {
      window.qaRelease = release;
      ready();
    }));
  }), key);
}
const release = gate => gate.evaluate(() => window.qaRelease());
const lockState = gate => gate.evaluate(async key => {
  const { held, pending } = await navigator.locks.query();
  return { held: held.filter(lock => lock.name === key).length, pending: pending.filter(lock => lock.name === key).length };
}, key);
const quiet = gate => must(() => lockState(gate), { held: 0, pending: 0 });

async function reload(pages) {
  return Promise.all(pages.map(async p => {
    await load(p);
    const entries = await p.getByTestId('project-card-title').allTextContents();
    return entries.slice().sort();
  }));
}
const matches = (ui, expected) => ui.every(t => JSON.stringify(t) === JSON.stringify(Object.values(expected).sort()));

async function concurrent(context, reverse, gated) {
  const logs = new Map();
  const { a, b, gate } = await setup(context, legacy, { logs });
  await Promise.all([open(a, first), open(b, second)]);
  await Promise.all([prepare(a, 'QA новая A'), prepare(b, 'QA новая B')]);
  const before = summary(await snapshot(gate));
  if (gated) await hold(gate);
  const started = Date.now();
  // Both actions share this driver-side barrier. In the gated runs the tiny
  // offset selects queue order while the head lock remains held.
  let start;
  const barrier = new Promise(done => { start = done; });
  const sequence = reverse ? [b, a] : [a, b];
  const action = (p, index) => barrier.then(async () => {
    if (gated && index === 1) {
      if (!(await poll(async () => (await lockState(gate)).pending, 1))) {
        // The baseline has no lock requests.
        assert.equal((await lockState(gate)).pending, 0);
      }
    }
    await submit(p);
  });
  const actions = sequence.map(action);
  start();
  await Promise.all(actions);
  const overlap = gated ? await poll(() => lockState(gate), { held: 1, pending: 2 }) : null;
  const waiting = await lockState(gate);
  const whileWaiting = summary(await snapshot(gate));
  if (gated) await release(gate);
  await quiet(gate);
  const disk = summary(await snapshot(gate));
  const trace = [...logs.values()].flat().filter(event => event.ms >= started).sort((x, y) => x.ms - y.ms)
    .map(event => ({ ...event, ms: Math.round((event.ms - started) * 1000) / 1000 }));
  const n = trace.filter(event => event.event === 'request');
  const grants = trace.filter(event => event.event === 'acquired');
  const writes = trace.filter(event => event.event === 'write-complete');
  const expected = { [first]: 'QA новая A', [second]: 'QA новая B' };
  const ui = await reload([a, b]);
  return { before, waiting, whileWaiting, overlap, trace, disk, ui, checks: {
    bothEdits: matches([Object.values(disk.titles).sort(), ...ui], expected),
    ...(gated ? { actualOverlap: overlap && n.length === 2 && grants.length === 2 && writes.length === 2 &&
      n[1].ms < grants[0].ms && grants[0].tab === (reverse ? 'B' : 'A') &&
      grants[0].ms <= writes[0].ms && writes[0].ms < grants[1].ms && grants[1].ms <= writes[1].ms &&
      JSON.stringify(whileWaiting) === JSON.stringify(before) } : {}),
  } };
}

async function staleDelete(context) {
  const { a, b, gate } = await setup(context, legacy, { noStorageEvents: true });
  await open(a, first);
  await rename(a, 'QA актуальная A');
  await must(async () => titles(await snapshot(gate))[first], 'QA актуальная A');
  await close(a);
  await open(a, second);
  await remove(a);
  await must(async () => Object.hasOwn(titles(await snapshot(gate)), second), false);
  await open(b, first);
  // A stale tab performs a real persisted action on a separate project.
  await close(b);
  await b.getByTestId('home-prompt-input').fill('QA отдельный проект B');
  await b.getByTestId('home-submit-btn').click();
  await must(async () => (await snapshot(gate)).state.projects.find(p => p.initialPrompt === 'QA отдельный проект B')
    ?.messages.find(msg => msg.generation)?.generation.state, 'success');
  await close(b);
  await open(b, second);
  await rename(b, 'QA запоздалая B');
  await quiet(gate);
  const warnings = await alert(b).allTextContents();
  const disk = summary(await snapshot(gate));
  const ui = await reload([a, b]);
  return { disk, ui, warnings, checks: {
    staleSnapshotCannotUndoEditOrDeletion: disk.titles[first] === 'QA актуальная A' &&
      !Object.hasOwn(disk.titles, second) && Object.values(disk.titles).includes('QA отдельный проект B') && matches(ui, disk.titles),
  } };
}

function answer(page, choice) {
  return page.waitForEvent('dialog', { timeout: 6000 }).then(async dialog => {
    const message = dialog.message();
    if (choice === null) await dialog.dismiss();
    else await dialog.accept(choice);
    return message;
  });
}
async function retryChoice(a, b, choice) {
  await a.bringToFront();
  let observed = false;
  const prompt = answer(b, choice).then(message => { observed = true; return message; });
  await b.bringToFront();
  if (!observed) await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  return prompt;
}

async function conflict(context, choice, fresh) {
  const { a, b, gate } = await setup(context);
  await open(a, first);
  await open(b, first);
  await draft(a).fill('QA история версии A');
  await a.getByTestId('overlay-send-btn').click();
  await must(async () => (await snapshot(gate)).state.projects[0].messages.find(m => m.generation)?.generation.state, 'success');
  await rename(a, 'QA версия A');
  await draft(a).fill('QA черновик A');
  await must(async () => (await snapshot(gate)).state.draftsByProjectId[first]?.text, 'QA черновик A');
  const diskBefore = summary(await snapshot(gate));
  await hold(gate);
  await rename(b, 'QA версия B');
  await draft(b).fill('QA черновик B');
  await must(async () => (await lockState(gate)).pending, 1);
  const dismissed = answer(b, null);
  await release(gate);
  const firstPrompt = await dismissed;
  const localAfterCancel = {
    title: await title(b).textContent(), draft: await draft(b).inputValue(),
    originalHistory: await b.getByText('QA исходная история', { exact: true }).isVisible(),
    foreignHistory: await b.getByText('QA история версии A', { exact: true }).isVisible(),
    warning: await alert(b).allTextContents(),
  };
  const diskAfterCancel = summary(await snapshot(gate));
  if (fresh) {
    await rename(a, 'QA версия A2');
    await draft(a).fill('QA черновик A2');
    await must(async () => (await snapshot(gate)).state.draftsByProjectId[first]?.text, 'QA черновик A2');
    const prompts = [];
    const resolve = async dialog => {
      prompts.push(dialog.message());
      if (prompts.length === 1) await dialog.accept('1');
      else await dialog.dismiss();
    };
    b.on('dialog', resolve);
    await a.bringToFront();
    await b.bringToFront();
    if (!prompts.length) await b.evaluate(() => window.dispatchEvent(new Event('focus')));
    await must(async () => prompts.length, 2);
    b.off('dialog', resolve);
    const disk = summary(await snapshot(gate));
    const local = { title: await title(b).textContent(), draft: await draft(b).inputValue() };
    const ui = await reload([a, b]);
    return { firstPrompt, localAfterCancel, diskBefore, diskAfterCancel, dialogs: prompts, disk, local, ui, checks: {
      cancelKeptBothVersions: JSON.stringify(diskBefore) === JSON.stringify(diskAfterCancel) &&
        localAfterCancel.title === 'QA версия B' && localAfterCancel.draft === 'QA черновик B' &&
        localAfterCancel.originalHistory && !localAfterCancel.foreignHistory,
      freshVersionCausesNewConflict: prompts[1].includes('QA версия A2') && disk.titles[first] === 'QA версия A2' &&
        disk.drafts[first].text === 'QA черновик A2' && disk.history[first].includes('QA история версии A') &&
        local.title === 'QA версия B' && local.draft === 'QA черновик B' && matches(ui, disk.titles),
    } };
  }
  const repeatedPrompt = await retryChoice(a, b, choice);
  const chosen = choice === '1' ? 'B' : 'A';
  await must(async () => (await title(b).textContent())?.trim(), 'QA версия ' + chosen);
  const disk = summary(await snapshot(gate));
  const chosenDraft = await draft(b).inputValue();
  const ui = await reload([a, b]);
  return { firstPrompt, localAfterCancel, diskBefore, diskAfterCancel, repeatedPrompt, disk, chosenDraft, ui, checks: {
    cancelKeptBothVersions: JSON.stringify(diskBefore) === JSON.stringify(diskAfterCancel) &&
      localAfterCancel.title === 'QA версия B' && localAfterCancel.draft === 'QA черновик B' &&
      localAfterCancel.originalHistory && !localAfterCancel.foreignHistory,
    wholeVersionApplied: disk.titles[first] === 'QA версия ' + chosen &&
      chosenDraft === 'QA черновик ' + chosen && disk.drafts[first].text === chosenDraft &&
      disk.history[first].includes('QA исходная история') &&
      disk.history[first].includes('QA история версии A') === (choice === '2') && matches(ui, disk.titles),
  } };
}

async function lifecycle(context, operation, confirmed) {
  const { a, b, gate } = await setup(context);
  await open(a, first);
  await open(b, second);
  await rename(a, 'QA уже записанная A');
  await must(async () => titles(await snapshot(gate))[first], 'QA уже записанная A');
  if (!confirmed) await hold(a);
  await rename(b, 'QA ожидающая B');
  if (!confirmed) await must(async () => (await lockState(gate)).pending, 1);
  else await must(async () => titles(await snapshot(gate))[second], 'QA ожидающая B');
  const before = summary(await snapshot(gate));
  const lockBefore = await lockState(gate);
  const local = await title(b).textContent();
  const warnings = await alert(b).allTextContents();
  let unloadDialogs = 0;
  b.on('dialog', dialog => { unloadDialogs++; void dialog.accept(); });
  let reopened = b;
  if (operation === 'close') {
    const closed = b.waitForEvent('close');
    await b.close({ runBeforeUnload: true });
    await closed;
    reopened = await context.newPage();
    await load(reopened);
  } else await load(b);
  const lockAfterNavigation = await lockState(gate);
  if (!confirmed) await release(a);
  await quiet(gate);
  const disk = summary(await snapshot(gate));
  const ui = await reload([a, reopened]);
  const expectedB = confirmed ? 'QA ожидающая B' : 'QA B';
  return { operation, confirmed, before, local, warnings, unloadDialogs, lockBefore, lockAfterNavigation, disk, ui, checks: {
    previouslyWrittenDataSurvives: disk.titles[first] === 'QA уже записанная A' && matches(ui, disk.titles),
    observedExpectedDurability: disk.titles[second] === expectedB,
  } };
}

async function blob(p, id) {
  return p.evaluate(id => new Promise((done, reject) => {
    const req = indexedDB.open('aihub_media_v2', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, get = db.transaction('blobs').objectStore('blobs').get(id);
      get.onerror = () => { db.close(); reject(get.error); };
      get.onsuccess = async () => {
        db.close();
        done(get.result instanceof Blob ? Array.from(new Uint8Array(await get.result.arrayBuffer())) : null);
      };
    };
  }), id);
}

const fixtureWithBlobs = shared => {
  const data = structuredClone(legacy);
  data.state.projects[0].messages[0].attachments = [attachment];
  if (shared) data.state.draftsByProjectId[second] = { text: 'QA старый черновик', attachments: [attachment] };
  return data;
};

async function mediaConcurrent(context) {
  const { a, b, gate } = await setup(context, fixtureWithBlobs(true));
  await open(a, first);
  await open(b, second);
  await expect(draft(b)).toHaveValue('QA старый черновик');
  await hold(gate);
  await remove(a);
  await must(async () => (await lockState(gate)).pending, 1);
  await b.getByTestId('overlay-file-input').setInputFiles({ name: 'qa-new.png', mimeType: 'image/png', buffer: png });
  await expect(b.getByText('qa-new.png', { exact: true })).toBeVisible();
  await must(async () => (await lockState(gate)).pending, 2);
  await release(gate);
  await quiet(gate);
  const disk = summary(await snapshot(gate));
  const ids = disk.drafts[second].attachments.map(item => item.id);
  const available = await Promise.all(ids.map(async id => assertBytes(await blob(gate, id))));
  const ui = await reload([a, b]);
  await open(b, second);
  const images = b.getByTestId('overlay-attachments').getByRole('img');
  await poll(() => images.evaluateAll(imgs => imgs.filter(img => img.naturalWidth === 1).length), 2);
  const previews = await images.evaluateAll(imgs => imgs.map(img => ({
    name: img.alt, width: img.naturalWidth,
  })));
  return { disk, ids, available, ui, previews, checks: {
    savedReferencesResolve: !Object.hasOwn(disk.titles, first) && ids.length === 2 && ids.includes(attachment.id) &&
      available.every(Boolean) && previews.length === 2 && previews.every(item => item.width === 1) && matches(ui, disk.titles),
  } };
}
const assertBytes = bytes => bytes !== null && png.equals(Buffer.from(bytes));

async function mediaDeniedDelete(context, fault) {
  const { a, b, gate } = await setup(context, fixtureWithBlobs(false));
  await open(a, first);
  await hold(gate);
  if (fault) await a.evaluate(() => { window.qaWriteFault = 'QuotaExceededError'; });
  await remove(a);
  await must(async () => (await lockState(gate)).pending, 1);
  const waiting = { disk: summary(await snapshot(gate)), bytesIntact: assertBytes(await blob(gate, attachment.id)) };
  await release(gate);
  await quiet(gate);
  const warning = await alert(a).allTextContents();
  const disk = summary(await snapshot(gate));
  if (!fault) await must(() => blob(gate, attachment.id), null);
  const bytesAfter = await blob(gate, attachment.id);
  const ui = await reload([a, b]);
  return { fault, waiting, disk, warning, bytesAfterIntact: assertBytes(bytesAfter), ui, checks: {
    blobAvailableWhileSaved: waiting.bytesIntact && Object.hasOwn(waiting.disk.titles, first) &&
      (fault ? Object.hasOwn(disk.titles, first) && assertBytes(bytesAfter) && warning.length > 0
        : !Object.hasOwn(disk.titles, first) && bytesAfter === null) && matches(ui, disk.titles),
  } };
}

async function mediaPendingReference(context) {
  const { a, b, gate } = await setup(context, fixtureWithBlobs(true));
  await open(a, second);
  await open(b, second);
  await a.getByTestId('overlay-attachments').getByRole('button').click();
  await must(async () => (await snapshot(gate)).state.draftsByProjectId[second]?.attachments.length, 0);
  await close(a);
  await open(a, first);
  await hold(gate);
  await remove(a);
  await must(async () => (await lockState(gate)).pending, 1);
  await draft(b).fill('QA новая правка со старой ссылкой');
  await must(async () => (await lockState(gate)).pending, 2);
  const awaiting = await lockState(gate);
  const before = { disk: summary(await snapshot(gate)), bytesIntact: assertBytes(await blob(gate, attachment.id)) };
  const dismissed = answer(b, null);
  await release(gate);
  const conflict = await dismissed;
  await must(() => blob(gate, attachment.id), null);
  const afterDelete = summary(await snapshot(gate));
  const warning = await alert(b).allTextContents();
  const chosen = await retryChoice(a, b, '1');
  await must(async () => (await snapshot(gate)).state.draftsByProjectId[second]?.text, 'QA новая правка со старой ссылкой');
  const disk = summary(await snapshot(gate));
  const bytes = await blob(gate, attachment.id);
  const ui = await reload([a, b]);
  await open(b, second);
  const image = b.getByTestId('overlay-attachments').getByRole('img', { name: attachment.name });
  const previewRestored = await poll(async () => await image.count() > 0 && await image.evaluate(img => img.naturalWidth) === 1, true);
  return { awaiting, before, conflict, warning, afterDelete, chosen, disk, bytesPresent: bytes !== null, ui, previewRestored, checks: {
    confirmedReferenceStillUsable: disk.drafts[second].attachments.some(item => item.id === attachment.id) &&
      assertBytes(bytes) && previewRestored && matches(ui, disk.titles),
  } };
}

async function unavailable(context, mode) {
  const logs = new Map();
  const { a, b, gate } = await setup(context, legacy, { logs, noLocks: mode === 'absent' });
  await open(b, second);
  if (mode === 'reject') await b.evaluate(() => { window.qaRejectLock = true; });
  const secure = await b.evaluate(() => ({ secure: isSecureContext, api: Boolean(navigator.locks) }));
  const before = await read(gate);
  await rename(b, 'QA правка только в памяти');
  const warningSeen = await poll(async () => (await alert(b).count()) > 0, true);
  const warnings = await alert(b).allTextContents();
  const local = await title(b).textContent();
  const exactDisk = await read(gate) === before;
  const symptoms = logs.get('B').map(event => event.event);
  if (mode === 'reject') await b.evaluate(() => { window.qaRejectLock = false; });
  if (mode === 'reject') {
    await draft(b).fill('QA запись после восстановления');
    await must(async () => (await snapshot(gate)).state.draftsByProjectId[second]?.text, 'QA запись после восстановления');
  }
  const disk = summary(await snapshot(gate));
  const ui = await reload([a, b]);
  return { mode, secure, warnings, local, exactDisk, symptoms, disk, ui, checks: {
    memoryAndSafeFailure: warningSeen && exactDisk && local === 'QA правка только в памяти' &&
      !symptoms.includes('write-attempt'),
    reloadMatchesDisk: matches(ui, disk.titles) && disk.titles[second] ===
      (mode === 'reject' ? 'QA правка только в памяти' : 'QA B'),
  } };
}

const jobs = [
  ['1', 'stale-delete-no-storage-events', staleDelete],
  ['2', 'shared-start', c => concurrent(c, false, false)],
  ['2', 'gated-A-then-B', c => concurrent(c, false, true)],
  ['2', 'gated-B-then-A', c => concurrent(c, true, true)],
  ['3', 'cancel-then-local', c => conflict(c, '1', false)],
  ['3', 'cancel-then-saved', c => conflict(c, '2', false)],
  ['3', 'cancel-newer-write-recheck', c => conflict(c, '1', true)],
  ...['close', 'reload'].flatMap(op => [false, true].map(confirmed =>
    ['4', op + (confirmed ? '-after-write' : '-while-waiting'), c => lifecycle(c, op, confirmed)])),
  ['5', 'legacy-shared-and-new-media', mediaConcurrent],
  ['5', 'delete-delayed', c => mediaDeniedDelete(c, false)],
  ['5', 'delete-denied', c => mediaDeniedDelete(c, true)],
  ['5', 'pending-reference-conflict', mediaPendingReference],
  ['6', 'API-absent', c => unavailable(c, 'absent')],
  ['6', 'request-rejected', c => unavailable(c, 'reject')],
];

try {
  const results = [];
  for (const [group, scenario, run] of jobs) {
    if (selection !== 'all' && selection !== group && selection !== scenario) continue;
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    context.setDefaultTimeout(6000);
    await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
    const errors = [];
    context.on('page', p => {
      p.on('pageerror', error => errors.push(error.message));
      p.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    });
    try {
      const result = await run(context);
      results.push({ group, scenario, ...result, errors });
    } catch (error) {
      results.push({ group, scenario, harnessError: error.message, errors });
    } finally { await context.close(); }
  }
  assert.ok(results.length, 'Unknown selection');
  console.log(JSON.stringify({ revision, url: url.href, environment: { node: process.version,
    playwright: require('@playwright/test/package.json').version, chromium: browser.version(), headless: true }, results }, null, 2));
  process.exitCode = results.some(x => x.harnessError) ? 2 :
    results.some(x => Object.values(x.checks).includes(false) || x.errors.length > 0) ? 1 : 0;
} finally { await browser.close(); }
