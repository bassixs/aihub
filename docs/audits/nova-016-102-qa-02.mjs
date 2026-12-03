import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [target, revision, selection = 'all'] = process.argv.slice(2);
const rejected = revision === '99b5c2a342214b877dd5b9b9346fe004107cfba6';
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
const orphan = 'qa-orphan';
const control = { ...attachment, id: 'qa-control', name: 'qa-control.png' };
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
  await gate.evaluate(async ({ key, fixture, bytes, ids }) => {
    localStorage.setItem(key, JSON.stringify(fixture));
    await new Promise((done, reject) => {
      const req = indexedDB.open('aihub_media_v2', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('blobs');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('blobs', 'readwrite');
        for (const id of ids) tx.objectStore('blobs').put(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }), id);
        tx.oncomplete = () => { db.close(); done(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, { key, fixture, bytes: [...png], ids: options.ids ?? [attachment.id] });
  if (options.noLocks) await b.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
  if (options.noStorageEvents) await b.addInitScript(() =>
    window.addEventListener('storage', event => event.stopImmediatePropagation(), true));
  for (const [page, tab] of [[a, 'A'], [b, 'B']]) {
    if (options.noHooks) continue;
    const log = [];
    options.logs?.set(tab, log);
    await page.exposeBinding('qaLog', (_, data) => log.push({ tab, ...data }));
    await page.addInitScript(({ key, nativeLocks }) => {
      const report = (event, detail = {}) => { void window.qaLog({ event, ms: performance.timeOrigin + performance.now(), ...detail }); };
      const interval = window.setInterval;
      window.setInterval = function (callback, delay, ...args) {
        if (delay === 15000 && typeof callback === 'function') window.qaMaintenance = callback;
        return interval.call(this, callback, delay, ...args);
      };
      const write = Storage.prototype.setItem;
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name) {
        const value = read.call(this, name);
        if (this === localStorage && name === key)
          report('read-snapshot', { revision: value === null ? null : value.match(/"revision":(\d+)/)?.[1] ?? null });
        return value;
      };
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key) {
          report('write-attempt');
          if (window.qaWriteFault) throw new DOMException('QA synthetic failure', window.qaWriteFault);
          write.call(this, name, value);
          report('write-complete', { revision: JSON.parse(value).revision ?? null });
        } else write.call(this, name, value);
      };
      if (nativeLocks || !navigator.locks) return;
      const manager = navigator.locks;
      const request = manager.request.bind(manager);
      manager.request = (name, options, callback) => {
        const parameters = typeof options === 'function' ? {} : options;
        const run = typeof options === 'function' ? options : callback;
        const details = { name, mode: parameters.mode ?? 'exclusive', ifAvailable: Boolean(parameters.ifAvailable) };
        report('request', details);
        if (window.qaRejectLock) { report('rejected', details); return Promise.reject(new Error('QA lock rejected')); }
        return request(name, parameters, async lock => {
          report(lock ? 'acquired' : 'unavailable', details);
          try { return await run(lock); }
          finally { if (lock) report('released', details); }
        });
      };
    }, { key, nativeLocks: Boolean(options.nativeLocks) });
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

async function concurrent(context, reverse, gated, instrumentation = 'full') {
  const logs = new Map();
  const { a, b, gate } = await setup(context, legacy, {
    logs, nativeLocks: instrumentation === 'native-locks', noHooks: instrumentation === 'none',
  });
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
  const n = trace.filter(event => event.event === 'request' && event.name === key && !event.ifAvailable);
  const grants = trace.filter(event => event.event === 'acquired' && event.name === key && !event.ifAvailable);
  const writes = trace.filter(event => event.event === 'write-complete');
  const expected = { [first]: 'QA новая A', [second]: 'QA новая B' };
  const ui = await reload([a, b]);
  return { instrumentation, before, waiting, whileWaiting, overlap, trace, disk, ui, checks: {
    bothEdits: matches([Object.values(disk.titles).sort(), ...ui], expected),
    ...(gated ? { actualOverlap: overlap && n.length === 2 && grants.length === 2 && writes.length === 2 &&
      n[1].ms <= grants[0].ms && grants[0].tab === (reverse ? 'B' : 'A') &&
      grants[0].ms <= writes[0].ms && writes[0].ms <= grants[1].ms && grants[1].ms <= writes[1].ms &&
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

async function createThenEphemeral(context) {
  const { a, b, gate } = await setup(context);
  const value = 'QA новый проект из вкладки A';
  await a.getByTestId('home-prompt-input').fill(value);
  await a.getByTestId('home-submit-btn').click();
  await must(async () => (await snapshot(gate)).state.projects.find(p => p.initialPrompt === value)
    ?.messages.find(msg => msg.generation)?.generation.state, 'success');
  await quiet(gate);
  const before = await read(gate);
  const beforeTitles = titles(JSON.parse(before));
  await b.getByTestId('top-notch-trigger').click();
  await expect(b.getByTestId('top-notch-panel')).toBeVisible();
  const after = await read(gate);
  const afterTitles = titles(JSON.parse(after));
  const ui = await reload([a, b]);
  return { beforeTitles, afterTitles, ui, bytesUnchanged: before === after, checks: {
    preservedOriginalSnapshot: before === after && matches(ui, beforeTitles),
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
  const unloadDialogs = [];
  b.on('dialog', dialog => { unloadDialogs.push(dialog.type()); void dialog.accept(); });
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
    guardedIfUnsaved: JSON.stringify(unloadDialogs) === JSON.stringify(confirmed ? [] : ['beforeunload']),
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
  // B still references the old project on the rejected revision. On the new
  // revision the tombstone eventually releases that tab's pin.
  if (!fault) await expect.poll(() => blob(gate, attachment.id), { timeout: 24000 }).toBeNull();
  const bytesAfter = await blob(gate, attachment.id);
  const ui = await reload([a, b]);
  return { fault, waiting, disk, warning, bytesAfterIntact: assertBytes(bytesAfter), ui, checks: {
    blobAvailableWhileSaved: waiting.bytesIntact && Object.hasOwn(waiting.disk.titles, first) &&
      (fault ? Object.hasOwn(disk.titles, first) && assertBytes(bytesAfter) && warning.length > 0
        : !Object.hasOwn(disk.titles, first) && bytesAfter === null) && matches(ui, disk.titles),
  } };
}

async function mediaPendingReference(context, reverse = false, finish = 'local') {
  const fixture = fixtureWithBlobs(true);
  fixture.state.projects[1].messages.push({ ...fixture.state.projects[1].messages[0],
    id: 'qa-control-history', attachments: [control] });
  const logs = new Map();
  const { a, b, gate } = await setup(context, fixture, { logs, ids: [attachment.id, control.id] });
  await open(a, second);
  await open(b, second);
  await a.getByTestId('overlay-attachments').getByRole('button').click();
  await must(async () => (await snapshot(gate)).state.draftsByProjectId[second]?.attachments.length, 0);
  await close(a);
  await open(a, first);
  await hold(gate);
  const queueStart = Date.now();
  const edit = () => draft(b).fill('QA новая правка со старой ссылкой');
  if (reverse) await edit();
  else await remove(a);
  await must(async () => (await lockState(gate)).pending, 1);
  if (reverse) await remove(a);
  else await edit();
  await must(async () => (await lockState(gate)).pending, 2);
  const awaiting = await lockState(gate);
  const before = { disk: summary(await snapshot(gate)), bytesIntact: assertBytes(await blob(gate, attachment.id)) };
  const dismissed = answer(b, null);
  await release(gate);
  const conflict = await dismissed;
  await quiet(gate);
  if (rejected) await must(() => blob(gate, attachment.id), null);
  const afterDelete = summary(await snapshot(gate));
  const bytesDuringConflict = assertBytes(await blob(gate, attachment.id));
  const warning = await alert(b).allTextContents();
  if (finish !== 'local') {
    let dialogs = [];
    if (finish === 'saved') {
      await retryChoice(a, b, '2');
      await expect(draft(b)).toHaveValue('QA старый черновик');
      b.on('dialog', dialog => { dialogs.push(dialog.type()); void dialog.accept(); });
      await load(b);
    } else {
      b.on('dialog', dialog => { dialogs.push(dialog.type()); void dialog.accept(); });
      const closed = b.waitForEvent('close');
      await b.close({ runBeforeUnload: true });
      await closed;
      if (finish === 'restart') {
        await a.close();
        await gate.close();
      }
    }
    const observer = finish === 'restart' ? await context.newPage() : gate;
    if (finish === 'restart') await load(observer);
    const begin = Date.now();
    let absent = true;
    try { await expect.poll(() => blob(observer, attachment.id), { timeout: 24000 }).toBeNull(); }
    catch { absent = false; }
    const elapsedMs = Date.now() - begin;
    const controlIntact = assertBytes(await blob(observer, control.id));
    const disk = summary(await snapshot(observer));
    return { reverse, finish, awaiting, before, conflict, warning, bytesDuringConflict, afterDelete, disk,
      dialogs, elapsedMs, absent, controlIntact, checks: {
        pendingReferenceWasRetained: bytesDuringConflict,
        removedOnlyAfterLastHolder: absent && controlIntact && disk.drafts[second].attachments.length === 0,
        correctUnloadState: JSON.stringify(dialogs) === JSON.stringify(finish === 'saved' ? [] : ['beforeunload']),
      } };
  }
  const chosen = await retryChoice(a, b, '1');
  await must(async () => (await snapshot(gate)).state.draftsByProjectId[second]?.text, 'QA новая правка со старой ссылкой');
  const disk = summary(await snapshot(gate));
  const bytes = await blob(gate, attachment.id);
  const ui = await reload([a, b]);
  await open(b, second);
  const image = b.getByTestId('overlay-attachments').getByRole('img', { name: attachment.name });
  const previewRestored = await poll(async () => await image.count() > 0 && await image.evaluate(img => img.naturalWidth) === 1, true);
  const sequence = orderedTrace(logs, queueStart).filter(event => event.name === key && !event.ifAvailable &&
    event.event === 'acquired').map(event => event.tab);
  const cleanup = {};
  if (!rejected) {
    await b.getByRole('button', { name: 'Удалить ' + attachment.name }).click();
    await must(async () => (await snapshot(gate)).state.draftsByProjectId[second].attachments.length, 0);
    // A reloaded the chosen version above, so its stale draft is another
    // recoverable reference until A refreshes from the new snapshot.
    cleanup.heldByStaleTab = assertBytes(await blob(gate, attachment.id));
    await load(a);
    const begin = Date.now();
    await expect.poll(() => blob(gate, attachment.id), { timeout: 24000 }).toBeNull();
    cleanup.elapsedMs = Date.now() - begin;
    cleanup.absent = await blob(gate, attachment.id) === null;
    cleanup.controlIntact = assertBytes(await blob(gate, control.id));
  }
  return { reverse, awaiting, before, conflict, warning, afterDelete, bytesDuringConflict, chosen, disk, bytesPresent: bytes !== null,
    ui, previewRestored, cleanup, sequence, checks: {
      confirmedReferenceStillUsable: disk.drafts[second].attachments.some(item => item.id === attachment.id) &&
        bytesDuringConflict && assertBytes(bytes) && previewRestored && matches(ui, disk.titles),
      bothOperationsWereQueuedInRequestedOrder: awaiting.held === 1 && awaiting.pending === 2 &&
        sequence.slice(0, 2).join('') === (reverse ? 'BA' : 'AB'),
      ...(rejected ? {} : { explicitLastLinkRemoved: cleanup.heldByStaleTab && cleanup.absent && cleanup.controlIntact }),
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

async function guard(page, operation) {
  const dialogs = [];
  const handle = async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); };
  page.on('dialog', handle);
  try {
    if (operation === 'close') await page.close({ runBeforeUnload: true });
    else {
      try { await page.reload({ timeout: 1800 }); }
      catch (error) {
        if (error.name !== 'TimeoutError' && !error.message.includes('ERR_ABORTED')) throw error;
      }
    }
    await must(async () => dialogs.length, 1);
    return { operation, dialogs, stillOpen: !page.isClosed(), title: await title(page).textContent(),
      draft: await draft(page).inputValue() };
  } finally { page.off('dialog', handle); }
}

async function guardedStay(context, state) {
  const { a, b, gate } = await setup(context);
  const proposed = 'QA несохранённый заголовок';
  const proposedDraft = 'QA незаписанный черновик';
  await open(b, second);
  if (state === 'wait') await hold(gate);
  else if (state === 'denied') await b.evaluate(() => { window.qaWriteFault = 'SecurityError'; });
  else {
    await open(a, second);
    await rename(a, 'QA сохранённая версия A');
    await must(async () => titles(await snapshot(gate))[second], 'QA сохранённая версия A');
    await hold(gate);
  }
  const stable = await read(gate);
  await b.getByTestId('overlay-prompt-input').click();
  await draft(b).fill(proposedDraft);
  await rename(b, proposed);
  if (state === 'conflict') {
    const prompt = answer(b, null);
    await release(gate);
    await prompt;
  } else if (state === 'wait') await must(async () => (await lockState(gate)).pending, 1);
  else await expect(alert(b)).toBeVisible();
  const observations = [await guard(b, 'close'), await guard(b, 'reload')];
  const unchanged = await read(gate) === stable;
  if (state === 'wait') await release(gate);
  else if (state === 'denied') {
    await b.evaluate(() => { window.qaWriteFault = null; });
    await draft(b).fill('QA повтор сохранения');
  } else await retryChoice(a, b, '2');
  const expected = state === 'conflict' ? 'QA сохранённая версия A' : proposed;
  await must(async () => titles(await snapshot(gate))[second], expected);
  await quiet(gate);
  const cleanDialogs = [];
  b.on('dialog', dialog => { cleanDialogs.push(dialog.type()); void dialog.accept(); });
  await load(b);
  await open(b, second);
  const restored = { title: await title(b).textContent(), draft: await draft(b).inputValue() };
  return { state, unchanged, observations, cleanDialogs, restored, checks: {
    declinePreservesInput: unchanged && observations.every(item => item.stillOpen && item.title === proposed &&
      item.draft === proposedDraft && item.dialogs[0] === 'beforeunload'),
    protectionResets: cleanDialogs.length === 0 && restored.title === expected &&
      restored.draft === (state === 'conflict' ? '' : state === 'denied' ? 'QA повтор сохранения' : proposedDraft),
  } };
}

async function observeIDB(page) {
  await page.evaluate(() => {
    const methods = Object.fromEntries(['get', 'getAllKeys', 'put', 'delete'].map(name =>
      [name, IDBObjectStore.prototype[name]]));
    for (const [name, native] of Object.entries(methods)) {
      IDBObjectStore.prototype[name] = function (...args) {
        const request = native.apply(this, args);
        if (this.name !== 'blobs' || this.transaction.db.name !== 'aihub_media_v2') return request;
        const tx = this.transaction;
        const report = (event, detail = {}) => { void window.qaLog({ event, method: name,
          id: name === 'put' ? args[1] : args[0], ms: performance.timeOrigin + performance.now(), ...detail }); };
        report('idb-request');
        tx.addEventListener('complete', () => report('idb-complete'), { once: true });
        tx.addEventListener('abort', () => report('idb-abort'), { once: true });
        if (window.qaIdbMode === 'abort-' + name) {
          window.qaIdbMode = null;
          queueMicrotask(() => tx.abort());
        } else if (window.qaIdbMode === 'hold-' + name) {
          window.qaIdbMode = null;
          window.qaIdbHolding = true;
          const keepAlive = () => {
            if (window.qaAbortHolding) {
              window.qaAbortHolding = false;
              tx.abort();
              return;
            }
            if (!window.qaIdbHolding) return;
            methods.get.call(this, 'qa-keep-transaction').addEventListener('success', keepAlive, { once: true });
          };
          request.addEventListener('success', keepAlive, { once: true });
        }
        return request;
      };
    }
  });
}
const setIdbMode = (p, mode) => p.evaluate(mode => { window.qaIdbMode = mode; }, mode);
const endIdbHold = p => p.evaluate(() => { window.qaIdbHolding = false; });
const maintenance = p => p.evaluate(() => { void window.qaMaintenance(); });

function orderedTrace(logs, start) {
  return [...logs.values()].flat().filter(event => event.ms >= start).sort((a, b) => a.ms - b.ms)
    .map(event => ({ ...event, ms: Math.round((event.ms - start) * 1000) / 1000 }));
}

async function brokenMedia(context, fault) {
  const data = structuredClone(legacy);
  data.state.draftsByProjectId[second] = { text: 'QA пригодный черновик',
    attachments: fault === 'put' ? [] : [attachment] };
  const logs = new Map();
  const { a, b, gate } = await setup(context, data, { logs, ids: fault === 'missing' ? [] : [attachment.id] });
  await open(b, second);
  if (fault === 'get') await expect(b.getByRole('img', { name: attachment.name })).toBeVisible();
  await observeIDB(b);
  const start = Date.now();
  const before = await read(gate);
  if (fault !== 'missing') await setIdbMode(b, 'abort-' + fault);
  if (fault === 'put') await b.getByTestId('overlay-file-input').setInputFiles({ name: 'qa-aborted.png', mimeType: 'image/png', buffer: png });
  else await draft(b).fill('QA отклонённая правка');
  await expect(alert(b)).toContainText('вложение отсутствует или IndexedDB недоступна');
  const warnings = await alert(b).allTextContents();
  const same = before === await read(gate);
  const traceFailure = orderedTrace(logs, start);
  await b.getByTestId('overlay-attachments').getByRole('button').click();
  await b.getByTestId('overlay-file-input').setInputFiles({ name: 'qa-recovered.png', mimeType: 'image/png', buffer: png });
  const getAttachment = async () => (await snapshot(gate)).state.draftsByProjectId[second].attachments[0];
  await must(async () => (await getAttachment())?.name, 'qa-recovered.png');
  const replacement = await getAttachment();
  const beforeReload = assertBytes(await blob(gate, replacement.id));
  const ui = await reload([a, b]);
  await open(b, second);
  const recovered = b.getByRole('img', { name: replacement.name });
  await expect.poll(async () => recovered.evaluate(img => img.naturalWidth)).toBe(1);
  return { fault, warnings, same, traceFailure, ui, replacement, beforeReload, checks: {
    noIncorrectStorageWrite: same && !traceFailure.some(event => event.event === 'write-attempt') &&
      (fault === 'missing' || traceFailure.some(event => event.event === 'idb-abort' && event.method === fault)),
    replacementPersisted: beforeReload && assertBytes(await blob(gate, replacement.id)) && matches(ui, titles(await snapshot(gate))),
  } };
}

async function cleanupRace(context, mode) {
  const data = structuredClone(legacy);
  data.state.draftsByProjectId[second] = { text: 'QA пригодный черновик', attachments: [attachment] };
  const logs = new Map();
  const { a, b, gate } = await setup(context, data, { logs, ids: [attachment.id, orphan] });
  await open(b, second);
  await expect(b.getByRole('img', { name: attachment.name })).toBeVisible();
  await observeIDB(a);
  await observeIDB(b);
  const start = Date.now();
  const before = await read(gate);
  const proposed = 'QA запись при конкурирующей очистке';
  const busyFirst = mode === 'cleanup-first';
  let whileBusy;
  let whileBusyUnchanged;
  if (busyFirst) {
    await setIdbMode(a, 'hold-getAllKeys');
    await maintenance(a);
    await must(() => a.evaluate(() => Boolean(window.qaIdbHolding)), true);
    await draft(b).fill(proposed);
    await must(async () => (await lockState(gate)).pending, 1);
    whileBusy = await lockState(gate);
    whileBusyUnchanged = await read(gate) === before;
    await endIdbHold(a);
  } else if (mode === 'waiting-save') {
    await hold(gate);
    await draft(b).fill(proposed);
    await must(async () => (await lockState(gate)).pending, 1);
    await maintenance(a);
    await must(async () => logs.get('A').some(e => e.event === 'unavailable' && e.name === key), true);
    whileBusy = await lockState(gate);
    whileBusyUnchanged = await read(gate) === before;
    await release(gate);
  } else {
    await setIdbMode(b, 'hold-get');
    await draft(b).fill(proposed);
    await must(() => b.evaluate(() => Boolean(window.qaIdbHolding)), true);
    await maintenance(a);
    await must(async () => logs.get('A').some(e => e.event === 'unavailable' && e.name === key), true);
    whileBusy = await lockState(gate);
    whileBusyUnchanged = await read(gate) === before;
    if (mode === 'close') {
      b.on('dialog', dialog => { void dialog.accept(); });
      const closed = b.waitForEvent('close');
      await b.close({ runBeforeUnload: true });
      await closed;
    } else await b.evaluate(mode => {
      if (mode === 'abort') window.qaAbortHolding = true;
      window.qaIdbHolding = false;
    }, mode);
  }
  await quiet(gate);
  if (mode === 'abort') await expect(alert(b)).toBeVisible();
  const unchangedAfterInterruption = await read(gate) === before;
  if (mode === 'abort') await draft(b).fill(proposed + ' после отказа');
  await quiet(gate);
  if (!busyFirst) await maintenance(a);
  await must(() => blob(gate, orphan), null);
  await quiet(gate);
  const finalLocks = await lockState(gate);
  const allLocks = await gate.evaluate(() => navigator.locks.query());
  const disk = summary(await snapshot(gate));
  const trace = orderedTrace(logs, start);
  const bytesBeforeReload = assertBytes(await blob(gate, attachment.id));
  const observer = b.isClosed() ? await context.newPage() : b;
  await reload([a, observer]);
  await open(observer, second);
  const image = observer.getByRole('img', { name: attachment.name });
  const previewRestored = await poll(async () => await image.count() > 0 && await image.evaluate(img => img.naturalWidth) === 1, true);
  const find = (tab, event, predicate) => trace.findIndex(item =>
    item.tab === tab && item.event === event && predicate(item));
  const cleanupGrant = find('A', 'acquired', item => item.name === key && item.ifAvailable);
  const orphanDelete = find('A', 'idb-complete', item => item.method === 'delete' && item.id === orphan);
  const saveGrant = find('B', 'acquired', item => item.name === key);
  const saveRead = find('B', 'idb-request', item => item.method === 'get' && item.id === attachment.id);
  const saveWrite = find('B', 'write-complete', () => true);
  return { mode, whileBusy, whileBusyUnchanged, finalLocks, pendingAfter: allLocks.pending.map(l => l.name), disk,
    unchangedAfterInterruption, bytesBeforeReload, previewRestored, trace, checks: {
      noDeadlock: finalLocks.held === 0 && finalLocks.pending === 0 && allLocks.pending.length === 0,
      orderedNativeOperations: whileBusyUnchanged && whileBusy.held === 1 && cleanupGrant >= 0 &&
        orphanDelete > cleanupGrant && saveRead > saveGrant && saveGrant >= 0 &&
        (busyFirst ? orphanDelete < saveGrant && saveRead < saveWrite :
          mode === 'close' ? saveWrite === -1 && saveRead < cleanupGrant :
            saveRead < saveWrite && saveWrite < cleanupGrant) &&
        (mode !== 'abort' || trace.some(e => e.event === 'idb-abort' && e.method === 'get')),
      realCleanup: trace.some(e => e.event === 'acquired' && e.name === 'aihub-media:' + orphan) &&
        trace.some(e => e.event === 'idb-complete' && e.method === 'delete' && e.id === orphan),
      durableOrPreviousBytes: bytesBeforeReload && previewRestored && assertBytes(await blob(gate, attachment.id)) &&
        disk.drafts[second].text === (mode === 'close' ? 'QA пригодный черновик' : mode === 'abort' ? proposed + ' после отказа' : proposed) &&
        (!['close', 'abort'].includes(mode) || unchangedAfterInterruption),
    } };
}

const jobs = [
  ['1', 'create-then-ephemeral', createThenEphemeral],
  ['1', 'stale-delete-no-storage-events', staleDelete],
  ['2', 'shared-start', c => concurrent(c, false, false)],
  ...Array.from({ length: 10 }, (_, index) =>
    ['stress', 'shared-start-native-' + (index + 1), c => concurrent(c, false, false, 'native-locks')]),
  ...Array.from({ length: 10 }, (_, index) =>
    ['bare', 'shared-start-bare-' + (index + 1), c => concurrent(c, false, false, 'none')]),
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
  ['5', 'pending-reference-conflict', c => mediaPendingReference(c)],
  ['5', 'pending-reference-conflict-reversed', c => mediaPendingReference(c, true)],
  ...['saved', 'close', 'restart'].map(mode =>
    ['media', 'release-' + mode, c => mediaPendingReference(c, false, mode)]),
  ...['missing', 'get', 'put'].map(fault => ['fault', 'media-' + fault, c => brokenMedia(c, fault)]),
  ...['waiting-save', 'validation-first', 'cleanup-first', 'abort', 'close'].map(mode =>
    ['race', 'race-' + mode, c => cleanupRace(c, mode)]),
  ...['wait', 'conflict', 'denied'].map(state => ['guard', 'guard-' + state, c => guardedStay(c, state)]),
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
