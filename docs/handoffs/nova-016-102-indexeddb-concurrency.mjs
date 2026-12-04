import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const [target, revision, countArg = '40', lanesArg = '3'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/aihub/');
assert.match(revision, /^[a-f0-9]{40}$/);
const count = Number(countArg);
const lanes = Number(lanesArg);
assert.ok(Number.isInteger(count) && count > 0 && Number.isInteger(lanes) && lanes > 0);

const key = 'aihub_v2_state';
const fixture = { version: 0, state: { reducedMotion: true, draftsByProjectId: {},
  projects: ['A', 'B'].map(tab => ({
    id: 'native-' + tab, title: 'Исходный ' + tab, initialPrompt: tab,
    modelId: 'nova-core-1', tier: 'lite', createdAt: 1, updatedAt: 1, messages: [],
  })),
} };
const expected = ['Новая правка A', 'Новая правка B'];
const fixtureUrl = new URL('native-fixture', url).href;

async function read(page) {
  return page.evaluate(key => new Promise((resolve, reject) => {
    const open = indexedDB.open('aihub_media_v2');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('projectSnapshots', 'readonly');
      const request = tx.objectStore('projectSnapshots').get(key);
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), key);
}

async function run(browser, lane, iteration) {
  const started = Date.now();
  const order = iteration % 2 ? ['A', 'B'] : ['B', 'A'];
  let context;
  const errors = [];
  let phase = 'context';
  try {
    context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    context.setDefaultTimeout(10000);
    context.on('page', page => {
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    });
    await context.route(fixtureUrl, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await context.route('https://fonts.googleapis.com/**', route =>
      route.fulfill({ contentType: 'text/css', body: '' }));
    phase = 'fixture';
    const observer = await context.newPage();
    await observer.goto(fixtureUrl);
    const raw = JSON.stringify(fixture);
    await observer.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key, raw });
    const pages = { A: await context.newPage(), B: await context.newPage() };
    phase = 'prepare';
    await Promise.all(Object.entries(pages).map(async ([tab, page]) => {
      await page.goto(url.href);
      await page.getByTestId('project-card-native-' + tab).getByTestId('project-open-btn').press('Enter');
      await page.getByTestId('overlay-title-btn').click();
      await page.getByTestId('overlay-title-input').fill('Новая правка ' + tab);
    }));

    phase = 'submit';
    let start;
    const barrier = new Promise(resolve => { start = resolve; });
    const actions = order.map(tab => barrier.then(() => pages[tab].getByTestId('overlay-title-input').press('Enter')));
    start();
    await Promise.all(actions);

    phase = 'settled';
    // Observation outside the application. Neither holds nor wraps the write lock.
    await expect.poll(() => observer.evaluate(async key => {
      const locks = await navigator.locks.query();
      return [...locks.held, ...locks.pending].filter(lock => lock.name === key).length;
    }, key), { timeout: 10000 }).toBe(0);
    const disk = await read(observer);
    const diskTitles = Object.fromEntries(disk.state.projects.map(project => [project.id, project.title]));
    const legacyIntact = (await observer.evaluate(key => localStorage.getItem(key), key)) === raw;

    phase = 'reload';
    const visible = await Promise.all(Object.values(pages).map(async page => {
      await page.reload();
      await expect(page.getByTestId('project-card-title')).toHaveCount(2);
      return (await page.getByTestId('project-card-title').allTextContents()).sort();
    }));
    const both = diskTitles['native-A'] === expected[0] && diskTitles['native-B'] === expected[1] &&
      visible.every(names => JSON.stringify(names) === JSON.stringify(expected));
    return { lane, iteration, order, ms: Date.now() - started, revision: disk.revision, versions: disk.projectRevisions,
      diskTitles, visible, both, legacyIntact, errors };
  } catch (error) {
    return { lane, iteration, order, ms: Date.now() - started, phase, error: error.message, errors };
  } finally { await context?.close(); }
}

const workers = await Promise.all(Array.from({ length: lanes }, async (_, lane) => {
  const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
  try {
    const results = [];
    for (let iteration = 1; iteration <= count; iteration++) results.push(await run(browser, lane + 1, iteration));
    return { version: browser.version(), results };
  } finally { await browser.close(); }
}));
const results = workers.flatMap(worker => worker.results);
const completed = results.filter(result => !result.error);
const lost = completed.filter(result => !result.both);
const invalidRevision = completed.filter(result =>
  result.revision !== 2 || Object.values(result.versions ?? {}).sort().join(',') !== '1,2');
const report = { revision, url: url.href, configuration: {
  node: process.version, browsers: workers.map(worker => worker.version), lanes, count, headless: true,
  viewport: [1440, 900], barrier: 'Two UI Enter actions released in the driver; dispatch order alternates per lane',
  storage: 'Native IndexedDB and Web Locks, no holds or instrumentation during edits',
}, started: results.length, completed: completed.length, aborted: results.length - completed.length,
lost: lost.length, invalidRevision: invalidRevision.length, results };
console.log(JSON.stringify(report, null, 2));
process.exitCode = results.some(result => result.error || result.errors.length || !result.legacyIntact) ||
  lost.length || invalidRevision.length ? 1 : 0;
