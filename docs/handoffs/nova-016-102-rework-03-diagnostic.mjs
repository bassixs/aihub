import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const [url, revision, mode, countArg = '1', lanesArg = '1'] = process.argv.slice(2);
const count = Number(countArg);
const lanes = Number(lanesArg);
assert.match(revision, /^[a-f0-9]{40}$/);
assert.ok(['native', 'trace', 'stale-control'].includes(mode));
assert.ok(Number.isInteger(count) && count > 0 && Number.isInteger(lanes) && lanes > 0);
const address = new URL(url);
assert.equal(address.hostname, '127.0.0.1');
assert.equal(address.pathname, '/aihub/');

const key = 'aihub_v2_state';
const first = 'diag-a';
const second = 'diag-b';
const titles = { [first]: 'Независимая правка A', [second]: 'Независимая правка B' };
const fixture = { version: 0, state: { reducedMotion: true, draftsByProjectId: {},
  projects: Object.keys(titles).map((id, index) => ({
    id, title: index ? 'Проект B' : 'Проект A', initialPrompt: id,
    modelId: 'nova-core-1', tier: 'lite', createdAt: 1, updatedAt: 1, messages: [],
  })),
} };
const legacy = JSON.stringify(fixture);

async function run(browser, lane, iteration) {
  const started = Date.now();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  context.setDefaultTimeout(5000);
  const trace = [];
  const order = iteration % 2 === 0 ? ['B', 'A'] : ['A', 'B'];
  if (mode === 'stale-control') order.splice(0, 2, 'A', 'B');
  try {
    await context.route('https://fonts.googleapis.com/**', route =>
      route.fulfill({ contentType: 'text/css', body: '' }));
    const observer = await context.newPage();
    await observer.goto(url);
    await observer.evaluate(({ key, legacy }) => localStorage.setItem(key, legacy), { key, legacy });
    const pages = { A: await context.newPage(), B: await context.newPage() };
    if (mode !== 'native') {
      for (const [tab, page] of Object.entries(pages)) {
        await page.exposeBinding('traceNovaWrite', (_, item) => trace.push({ tab, ...item }));
        await page.addInitScript(({ key, legacy, simulate, started }) => {
          const report = (event, details = {}) => {
            void window.traceNovaWrite({ event, ms: performance.timeOrigin + performance.now() - started, ...details });
          };
          const manager = navigator.locks;
          const request = manager.request.bind(manager);
          const read = Storage.prototype.getItem;
          const write = Storage.prototype.setItem;
          let inside = false;
          let useLegacy = simulate;
          const summary = raw => {
            const snapshot = raw === null ? null : JSON.parse(raw);
            return {
              revision: snapshot?.revision ?? 0,
              titles: snapshot?.state.projects.map(project => project.title) ?? [],
            };
          };
          manager.request = function (name, options, callback) {
            if (name !== key || typeof options !== 'function') {
              return typeof options === 'function' ? request(name, options) : request(name, options, callback);
            }
            report('request');
            return request(name, async lock => {
              inside = true;
              report('acquired');
              try { return await options(lock); }
              finally { inside = false; report('callback-settled'); }
            }).then(result => { report('released'); return result; });
          };
          Storage.prototype.getItem = function (name) {
            const native = read.call(this, name);
            if (name !== key || this !== localStorage || !inside) return native;
            const actual = useLegacy ? legacy : native;
            report('read', { native: summary(native), returned: summary(actual), simulated: useLegacy });
            useLegacy = false;
            return actual;
          };
          Storage.prototype.setItem = function (name, value) {
            if (name !== key || this !== localStorage || !inside) return write.call(this, name, value);
            report('write', summary(value));
            const result = write.call(this, name, value);
            report('write-returned', summary(value));
            return result;
          };
        }, { key, legacy, started, simulate: mode === 'stale-control' && tab === 'B' });
      }
    }

    const historicalRead = () => observer.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
    const idle = () => expect.poll(() => observer.evaluate(async key => {
      const locks = await navigator.locks.query();
      return [...locks.held, ...locks.pending].filter(lock => lock.name === key).length;
    }, key), { timeout: 5000 }).toBe(0);
    const prepare = async (page, id) => {
      await page.goto(url);
      await page.getByTestId(`project-card-${id}`).getByTestId('project-open-btn').press('Enter');
      await page.getByTestId('overlay-title-btn').click();
      await page.getByTestId('overlay-title-input').fill(titles[id]);
    };
    await Promise.all([prepare(pages.A, first), prepare(pages.B, second)]);
    const submit = tab => pages[tab].getByTestId('overlay-title-input').press('Enter');
    if (mode === 'stale-control') {
      await submit('A');
      await idle();
      const committed = await historicalRead();
      assert.equal(committed.revision, 1);
      assert.equal(committed.state.projects.find(project => project.id === first).title, titles[first]);
      await submit('B');
    } else {
      let start;
      const barrier = new Promise(resolve => { start = resolve; });
      const submissions = order.map(tab => barrier.then(() => submit(tab)));
      start();
      await Promise.all(submissions);
    }
    await idle();
    const disk = await historicalRead();
    const visible = await Promise.all(Object.values(pages).map(async page => {
      await page.goto(url);
      await expect(page.getByTestId('project-card-title')).toHaveCount(2);
      return (await page.getByTestId('project-card-title').allTextContents()).sort();
    }));
    const diskTitles = Object.fromEntries(disk.state.projects.map(project => [project.id, project.title]));
    const expected = Object.values(titles).sort();
    const both = Object.entries(titles).every(([id, title]) => diskTitles[id] === title) &&
      visible.every(names => JSON.stringify(names) === JSON.stringify(expected));
    return { lane, iteration, order, revision: disk.revision, diskTitles, visible, both, errors,
      trace: trace.sort((left, right) => left.ms - right.ms) };
  } catch (error) {
    return { lane, iteration, order, error: error.message, errors, trace };
  } finally { await context.close(); }
}

const results = (await Promise.all(Array.from({ length: lanes }, async (_, lane) => {
  const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
  try {
    const results = [];
    for (let iteration = 1; iteration <= count; iteration++) results.push(await run(browser, lane + 1, iteration));
    return { browser: browser.version(), results };
  } finally { await browser.close(); }
}))).flatMap(lane => lane.results.map(result => ({ browser: lane.browser, ...result })));

const completed = results.filter(result => !result.error);
const lost = completed.filter(result => !result.both);
const wrongRevision = completed.filter(result => result.revision !== 2);
console.log(JSON.stringify({ revision, mode, node: process.version, lanes, count,
  started: results.length, completed: completed.length, aborted: results.length - completed.length,
  lost: lost.length, wrongRevision: wrongRevision.length, results }, null, 2));
process.exitCode = results.some(result => result.error || result.errors.length) ||
  (mode === 'stale-control' ? !lost.length : lost.length > 0 || wrongRevision.length > 0) ? 1 : 0;
