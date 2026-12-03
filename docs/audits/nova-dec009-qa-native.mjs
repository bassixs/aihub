import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [target, revision, countArg = '36', lanesArg = '3'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/aihub/');
assert.match(revision, /^[a-f0-9]{40}$/);
const perLane = Number(countArg), lanes = Number(lanesArg);
assert.ok(Number.isInteger(perLane) && perLane > 0 && Number.isInteger(lanes) && lanes > 0);
const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const key = 'aihub_v2_state';
const ids = ['qa-dec009-a', 'qa-dec009-b'];
const seed = { version: 0, revision: 0, projectRevisions: Object.fromEntries(ids.map(id => [id, 0])), state: {
  projects: ids.map(id => ({ id, title: id, initialPrompt: 'QA fixture', modelId: 'nova-core-1', tier: 'lite',
    messages: [{ id: id + '-history', role: 'user', text: 'QA history', createdAt: 1 }],
    createdAt: 1, updatedAt: 1 })),
  draftsByProjectId: Object.fromEntries(ids.map(id => [id, { text: 'QA draft ' + id, attachments: [] }])),
  reducedMotion: true,
} };

async function savedSnapshot(page) {
  return page.evaluate(key => new Promise((done, reject) => {
    const open = indexedDB.open('aihub_media_v2');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('projectSnapshots', 'readonly');
      const read = tx.objectStore('projectSnapshots').get(key);
      tx.oncomplete = () => { db.close(); done(read.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), key);
}

async function iteration(browser, lane, index) {
  const started = Date.now();
  const order = (index + lane) % 2 ? [0, 1] : [1, 0];
  const wanted = ids.map((_, i) => 'QA L' + lane + ' R' + index + ' ' + ['A', 'B'][i]);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(7500);
  const errors = [];
  context.on('page', p => p.on('pageerror', error => errors.push(error.message)));
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  const result = { lane, index, order: order.map(i => ['A', 'B'][i]), errors };
  try {
    const observer = await context.newPage();
    await observer.route('**/qa-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await observer.goto(new URL('/qa-fixture', url).href);
    await observer.evaluate(({ key, seed }) => localStorage.setItem(key, JSON.stringify(seed)), { key, seed });
    const pages = await Promise.all(ids.map(() => context.newPage()));
    await Promise.all(pages.map(async (page, i) => {
      assert.equal((await page.goto(url.href)).status(), 200);
      await page.getByTestId('project-card-' + ids[i]).getByTestId('project-open-btn').press('Enter');
      await page.getByTestId('overlay-title-btn').click();
      await page.getByTestId('overlay-title-input').fill(wanted[i]);
    }));
    assert.equal((await savedSnapshot(observer)).revision, 0);
    let release;
    const barrier = new Promise(ready => { release = ready; });
    const edits = order.map(i => barrier.then(() => pages[i].getByTestId('overlay-title-input').press('Enter')));
    release();
    await Promise.all(edits);
    // Observe completion via the UI and a non-acquiring query. Open an IDB
    // observer transaction only after the application's write queue is idle.
    await Promise.all(pages.map((page, i) =>
      expect(page.getByTestId('overlay-title-btn')).toHaveText(wanted[i])));
    await expect.poll(() => observer.evaluate(async key => {
      const state = await navigator.locks.query();
      return [...state.held, ...state.pending].filter(lock => lock.name === key).length;
    }, key), { timeout: 7500 }).toBe(0);
    const disk = await savedSnapshot(observer);
    const ui = await Promise.all(pages.map(async page => {
      await page.reload();
      await expect(page.getByTestId('project-card-title')).toHaveCount(2);
      return (await page.getByTestId('project-card-title').allTextContents()).sort();
    }));
    const diskTitles = Object.fromEntries(disk.state.projects.map(p => [p.id, p.title]));
    const retained = disk.state.projects.every(p => p.messages[0]?.id === p.id + '-history' &&
      disk.state.draftsByProjectId[p.id]?.text === 'QA draft ' + p.id);
    return { ...result, wanted, diskTitles, ui, retained, revision: disk.revision, projectRevisions: disk.projectRevisions,
      complete: true, pass: disk.revision === 2 && retained &&
        ids.every((id, i) => diskTitles[id] === wanted[i]) &&
        ui.every(titles => JSON.stringify(titles) === JSON.stringify([...wanted].sort())), durationMs: Date.now() - started };
  } catch (error) {
    return { ...result, complete: false, pass: false, error: error.message, durationMs: Date.now() - started };
  } finally { await context.close(); }
}

const parts = await Promise.all(Array.from({ length: lanes }, async (_, lane) => {
  const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
  try {
    const results = [];
    for (let i = 1; i <= perLane; i++) results.push(await iteration(browser, lane + 1, i));
    return { chromium: browser.version(), results };
  } finally { await browser.close(); }
}));
const results = parts.flatMap(part => part.results);
const completed = results.filter(r => r.complete);
const lost = completed.filter(r => !r.pass).length;
const aborted = results.length - completed.length;
console.log(JSON.stringify({ revision, url: url.href, environment: { chromium: parts[0].chromium, headless: true,
  node: process.version, playwright: require('@playwright/test/package.json').version, lanes, perLane },
  started: results.length, completed: completed.length, aborted, lost,
  errors: results.filter(r => r.errors.length).length, results }, null, 2));
process.exitCode = results.some(r => !r.pass || r.errors.length) ? 1 : 0;
