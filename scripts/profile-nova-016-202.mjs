import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { cpus, release } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { SourceMapConsumer } from 'source-map-js';

const mode = process.argv[2] ?? 'production';
assert(['production', 'react', 'trace', 'governor'].includes(mode));
const output = resolve(process.argv[3] ?? 'test-results/nova-016-202');
const high = process.env.NOVA_HIGH === '1';
const port = Number(process.env.NOVA_PROFILE_PORT ?? 5622);
const repeats = Number(process.env.NOVA_PROFILE_REPEATS ?? (mode === 'governor' ? 3 : mode === 'trace' ? 1 : 5));
assert(Number.isInteger(repeats) && repeats > 0);
const baseURL = `http://127.0.0.1:${port}/aihub/`;
const viewport = process.env.NOVA_MOBILE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const phaseMs = { grid: 1800, history: 1800, parallel: 5500, recovery: 2400 };
const focusId = 'bench-001';
const neighbourId = 'bench-002';
const prompt = index => `NOVA-202 параллельный запрос ${index}`;
const epoch = 1700000000000;
const cover = '/aihub/assets/gallery/fuji-pagoda.webp';
const fixture = { version: 0, state: {
  activeMode: 'one', reducedMotion: false, glowVariant: 'plumar', adapterOutcomeMode: 'success',
  projects: Array.from({ length: 100 }, (_, index) => {
    const id = `bench-${String(index + 1).padStart(3, '0')}`;
    return {
      id, title: `Синтетический проект ${index + 1}`, initialPrompt: `Проект ${index + 1}`,
      modelId: 'nova-core-1', tier: 'lite', createdAt: epoch, updatedAt: epoch - index,
      coverUrl: cover,
      messages: index ? [] : Array.from({ length: 240 }, (_, n) => ({
        id: `msg-${n}`, role: n % 2 ? 'assistant' : 'user', createdAt: epoch + n,
        text: `Запись ${n + 1}. План сцены, цветовая композиция и контекст предыдущего запроса.`,
        ...(n % 4 === 1 ? { generation: {
          id: `asset-${n}`, prompt: `История ${n}`, modelId: 'nova-core-1', modelName: 'Nova Core 1.0',
          state: 'success', imageUrl: cover, stageLabel: 'Готово', createdAt: epoch + n, isDemoAdapter: true,
        } } : {}),
      })),
    };
  }),
  draftsByProjectId: {},
} };

// Profiling only. The regular bundle is built with the repository's normal configuration.
function profilingPlugin() {
  const wrap = (source, pattern, replacement) => {
    assert(pattern.test(source), `React profiler boundary changed: ${pattern}`);
    return source.replace(pattern, replacement);
  };
  return {
    name: 'nova-202-react-profilers',
    enforce: 'pre',
    transform(source, id) {
      if (id.endsWith('/src/main.tsx')) {
        return wrap(source, /<App \/>/, '<React.Profiler id="ui" onRender={window.__novaMeasureCommit}><App /></React.Profiler>');
      }
      if (id.endsWith('/src/App.tsx')) {
        return wrap(source, /<ProjectsSection \/>/, '<React.Profiler id="grid" onRender={window.__novaMeasureCommit}><ProjectsSection /></React.Profiler>');
      }
      if (id.endsWith('/src/components/ProjectOverlay/ProjectOverlay.tsx')) {
        if (source.includes('function MessageHistory')) {
          return wrap(source, /\{messages\.map\(msg => \([\s\S]*?^ {6}\)\)\}/m,
            '<React.Profiler id="history" onRender={window.__novaMeasureCommit}>$&</React.Profiler>');
        }
        return wrap(source, /\{project\.messages\.map\(msg => \([\s\S]*?^ {16}\)\)\}/m,
          '<React.Profiler id="history" onRender={window.__novaMeasureCommit}>$&</React.Profiler>');
      }
    },
  };
}

function installObservers({ snapshot, recordStates }) {
  localStorage.setItem('aihub_v2_state', JSON.stringify(snapshot));
  const data = { phases: {}, tiers: [], writes: [], commits: [], parallelPeak: 0 };
  let phase;
  let previousFrame;
  let tier;
  const longTasks = new PerformanceObserver(list => {
    for (const { startTime, duration } of list.getEntries()) {
      for (const sample of Object.values(data.phases)) {
        if (startTime >= sample.start && (!sample.end || startTime < sample.end)) {
          sample.longTasks.push([startTime, duration]);
          break;
        }
      }
    }
  });
  longTasks.observe({ type: 'longtask', buffered: true });

  const updates = new MutationObserver(() => {
    const currentTier = document.querySelector('.app-shell')?.dataset.perfTier;
    if (currentTier && tier !== currentTier) {
      tier = currentTier;
      data.tiers.push({ phase, at: performance.now(), tier });
    }
    if (phase === 'parallel') {
      data.parallelPeak = Math.max(data.parallelPeak, document.querySelectorAll('[data-testid="generation-frame-processing"]').length);
    }
  });
  updates.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-perf-tier', 'data-testid'] });

  for (const method of ['put', 'add']) {
    const original = IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method] = function (...args) {
      if (this.name !== 'projectSnapshots') return original.apply(this, args);
      const event = { phase, method, at: performance.now(), revision: args[0]?.revision ?? null };
      // Only the three new exchanges, never scan the existing history.
      if (phase === 'parallel' && recordStates) {
        // Diagnostic pass only. UTF-8 JSON length estimates payload, not physical disk usage.
        event.snapshotBytes = new TextEncoder().encode(JSON.stringify(args[0])).length;
        const state = args[0].state;
        const project = state.projects[0];
        event.messages = project.messages.length;
        event.draft = state.draftsByProjectId[project.id]?.text;
        event.changes = project.messages.slice(240).map(m => m.generation
          ? [m.generation.prompt, m.generation.state, m.generation.stageLabel] : m.text);
      }
      data.writes.push(event);
      const request = original.apply(this, args);
      request.addEventListener('success', () => { event.requestSuccess = performance.now(); });
      this.transaction.addEventListener('complete', () => { event.complete = performance.now(); });
      this.transaction.addEventListener('abort', () => { event.abort = performance.now(); });
      return request;
    };
  }
  window.__novaMeasureCommit = (id, kind, actualDuration, baseDuration, startTime, commitTime) => {
    if (phase) data.commits.push({ phase, id, kind, actualDuration, baseDuration, startTime, commitTime });
  };
  window.__novaMeasure = {
    start(name) {
      assertNoPhase();
      phase = name;
      previousFrame = undefined;
      data.phases[name] = { start: performance.now(), startTier: tier, frames: [], longTasks: [] };
      performance.mark('nova-202:' + name + ':start');
    },
    end() {
      const sample = data.phases[phase];
      sample.end = performance.now();
      sample.endTier = tier;
      performance.mark('nova-202:' + phase + ':end');
      phase = undefined;
    },
    data,
  };
  function assertNoPhase() {
    if (phase) throw new Error('Previous measurement phase is still open');
  }
  function sampleFrame(time) {
    if (phase && previousFrame !== undefined) data.phases[phase].frames.push(time - previousFrame);
    if (phase) previousFrame = time;
    requestAnimationFrame(sampleFrame);
  }
  requestAnimationFrame(sampleFrame);
}

async function waitForPhase(page, name, duration, work) {
  await page.evaluate(name => window.__novaMeasure.start(name), name);
  await work();
  await page.waitForFunction(({ name, duration }) =>
    performance.now() - window.__novaMeasure.data.phases[name].start >= duration, { name, duration });
  await page.evaluate(() => window.__novaMeasure.end());
}

const testId = (page, id) => page.getByTestId(id);
const activeWindow = page => page.locator('.project-overlay-motion');
async function open(page, id) {
  await testId(page, 'project-card-' + id).getByTestId('project-open-btn').click();
  await activeWindow(page).and(page.locator(`[data-project-id="${id}"]`)).waitFor();
}

async function close(page) {
  await testId(page, 'overlay-close-btn').click();
  await testId(page, 'project-overlay-backdrop').waitFor({ state: 'detached' });
}

async function scroll(page, target, deltas) {
  if (target) await target.hover();
  else await page.mouse.move(1100, 750);
  for (const delta of deltas) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(70);
  }
}

async function workload(page) {
  await waitForPhase(page, 'grid', phaseMs.grid, async () => {
    await scroll(page, null, [680, 680, 680, -680, -680, -680]);
    await page.evaluate(() => { window.__novaMeasure.data.switchStart = performance.now(); });
    await open(page, neighbourId);
    await close(page);
    await open(page, focusId);
    await page.evaluate(() => { window.__novaMeasure.data.switchEnd = performance.now(); });
  });
  const workspace = testId(page, 'overlay-workspace');
  assert.equal(await workspace.locator('.chat-row').count(), 240);
  await waitForPhase(page, 'history', phaseMs.history, async () => {
    await scroll(page, workspace, [-620, -620, -620, -620, 620, 620, 620, 620]);
  });
  await waitForPhase(page, 'parallel', phaseMs.parallel, async () => {
    const input = testId(page, 'overlay-prompt-input');
    for (let index = 1; index <= 3; index++) {
      await input.fill(prompt(index));
      await input.press('Enter');
    }
    await page.waitForFunction(() => window.__novaMeasure.data.parallelPeak >= 3, null, { timeout: 5000 });
    await page.waitForFunction(() =>
      document.querySelectorAll('[data-testid="generation-frame-success"]').length === 63);
    await page.waitForFunction(() => {
      const latest = window.__novaMeasure.data.writes.at(-1);
      return Boolean(latest?.complete);
    });
  });
  await waitForPhase(page, 'recovery', phaseMs.recovery, async () => {});

  const saved = await readSnapshot(page);
  assert.equal(saved.state.projects.length, 100);
  const messages = saved.state.projects.find(project => project.id === focusId).messages;
  assert.equal(messages.length, 246);
  for (let index = 1; index <= 3; index++) {
    assert(messages.some(({ generation }) => generation?.prompt === prompt(index) && generation.state === 'success'));
  }
  for (let index = 1; index <= 3; index++) assert(messages.some(m => m.role === 'user' && m.text === prompt(index)));
  return { successes: 3, revision: saved.revision, projects: saved.state.projects.length, messages: messages.length };
}

async function readSnapshot(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('aihub_media_v2');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('projectSnapshots');
      const get = tx.objectStore('projectSnapshots').get('aihub_v2_state');
      tx.oncomplete = () => { db.close(); resolve(get.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

async function draftProbe(page) {
  const input = testId(page, 'overlay-prompt-input');
  const workspace = testId(page, 'overlay-workspace');
  const height = () => input.evaluate(el => el.clientHeight);
  const empty = await height();
  // On narrow screens the placeholder wraps to multiple lines.
  const single = await input.evaluate(el => {
    const css = getComputedStyle(el);
    return Math.round(parseFloat(css.lineHeight) + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom));
  });
  await workspace.evaluate(el => { el.scrollTop = 500; });
  const draft = Array(14).fill('Проверка черновика').join('\n');
  await waitForPhase(page, 'draft', 500, async () => {
    await input.fill(draft);
    await page.waitForFunction(() => window.__novaMeasure.data.writes.some(w => w.phase === 'draft' && w.complete));
  });
  const expanded = await height();
  assert(expanded > single && expanded <= 136);
  const saved = await readSnapshot(page);
  assert.equal(saved.state.draftsByProjectId[focusId].text, draft);
  const scrollTop = await workspace.evaluate(el => el.scrollTop);
  assert(Math.abs(scrollTop - 500) < 2);
  await input.fill('');
  await page.waitForFunction(h => document.querySelector('.overlay-composer-textarea').clientHeight === h, empty);
  await input.fill('Снова одна строка');
  await page.waitForFunction(h => document.querySelector('.overlay-composer-textarea').clientHeight === h, single);
  await testId(page, 'overlay-file-input').setInputFiles({
    name: 'probe.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=', 'base64'),
  });
  await page.locator('[data-media-status="stored"]').first().waitFor();
  await page.waitForFunction(() => window.__novaMeasure.data.writes.at(-1)?.complete);
  const final = await readSnapshot(page);
  const latest = final.state.draftsByProjectId[focusId];
  assert.equal(latest.text, 'Снова одна строка');
  assert.equal(latest.attachments[0].name, 'probe.png');
  assert.equal(final.state.projects.find(p => p.id === focusId).messages.length, 246);
  return { empty, single, expanded, scrollTop, stored: latest.attachments[0].name };
}

async function governor(page) {
  await open(page, focusId);
  await activeWindow(page).and(page.locator(':not(.project-overlay-motion--animating)')).waitFor();
  const cycles = process.env.NOVA_CONTINUOUS === '1' ? 3 : 1;
  if (cycles > 1) await page.waitForFunction(() => document.querySelector('.app-shell').dataset.perfTier === 'high');
  for (let cycle = 0; cycle < cycles; cycle++) {
    if (!cycle && cycles === 1) await page.evaluate(() => window.__AIHUB_SET_PERF_TIER__('high'));
    const suffix = cycles === 1 ? '' : String(cycle + 1);
    await waitForPhase(page, 'pressure' + suffix, 2800, () => page.evaluate(() => new Promise(resolve => {
      const until = performance.now() + 2600;
      function load() {
        const start = performance.now();
        while (performance.now() - start < 56) { /* Controlled main-thread pressure. */ }
        if (performance.now() < until) requestAnimationFrame(load);
        else {
          window.__novaMeasure.data.releases ??= [];
          window.__novaMeasure.data.releases.push(performance.now());
          resolve();
        }
      }
      requestAnimationFrame(load);
    })));
    await waitForPhase(page, 'recovery' + suffix, 5000, async () => {});
  }
}

function percentile(samples, ratio) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * ratio) - 1] ?? null;
}

function statistics(data) {
  return Object.fromEntries(Object.entries(data.phases).map(([name, phase]) => {
    const frameMs = phase.frames.reduce((sum, value) => sum + value, 0);
    const writes = data.writes.filter(write => write.phase === name);
    const commits = data.commits.filter(commit => commit.phase === name);
    return [name, {
      ms: phase.end - phase.start,
      fps: frameMs ? phase.frames.length * 1000 / frameMs : null,
      p95FrameMs: percentile(phase.frames, 0.95),
      longTasks: phase.longTasks.length,
      longTaskMs: phase.longTasks.reduce((sum, [, ms]) => sum + ms, 0),
      writes: writes.length,
      puts: writes.filter(event => event.method === 'put').length,
      adds: writes.filter(event => event.method === 'add').length,
      requestsSucceeded: writes.filter(write => write.requestSuccess !== undefined).length,
      transactionsCompleted: writes.filter(write => write.complete !== undefined).length,
      transactionsAborted: writes.filter(write => write.abort !== undefined).length,
      p95SaveMs: percentile(writes.filter(write => write.complete !== undefined).map(write => write.complete - write.at), 0.95),
      react: mode === 'react' ? Object.fromEntries(['ui', 'grid', 'history'].map(id => {
        const selected = commits.filter(commit => commit.id === id);
        return [id, { commits: selected.length, renderMs: selected.reduce((sum, commit) => sum + commit.actualDuration, 0) }];
      })) : null,
    }];
  }));
}

async function startTrace(cdp) {
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,disabled-by-default-v8.cpu_profiler',
    transferMode: 'ReturnAsStream',
  });
  return async () => {
    const completed = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
    await cdp.send('Tracing.end');
    const { stream } = await completed;
    const chunks = [];
    for (;;) {
      const chunk = await cdp.send('IO.read', { handle: stream });
      chunks.push(Buffer.from(chunk.data, chunk.base64Encoded ? 'base64' : 'utf8'));
      if (chunk.eof) break;
    }
    await cdp.send('IO.close', { handle: stream });
    return Buffer.concat(chunks);
  };
}

async function analyzeCpu(profile, data, path) {
  const consumer = new SourceMapConsumer(JSON.parse(await readFile(path, 'utf8')));
  const nodes = new Map(profile.nodes.map(node => [node.id, node]));
  const parents = new Map(profile.nodes.flatMap(node => (node.children ?? []).map(child => [child, node.id])));
  const mapped = new Map(profile.nodes.map(({ id, callFrame }) => {
    const point = /\/assets\/index-.*\.js$/.test(callFrame.url) && callFrame.lineNumber >= 0
      ? consumer.originalPositionFor({ line: callFrame.lineNumber + 1, column: callFrame.columnNumber })
      : null;
    return [id, point?.source ? `${point.source.replaceAll('\\', '/').replace(/^.*?(?=src\/|node_modules\/)/, '')}:${point.line} ${point.name ?? callFrame.functionName}`
      : callFrame.functionName || '(anonymous)'];
  }));
  const self = {};
  const inclusive = {};
  const phaseStart = data.phases.grid.start;
  const durationUs = profile.endTime - profile.startTime;
  const observedDuration = data.phases.recovery.end - phaseStart;
  // The trace retains exact User Timing marks. This extra CPU profile is sampled across that same run.
  for (const [index, id] of profile.samples.entries()) {
    const ms = (profile.timeDeltas?.[index] ?? durationUs / profile.samples.length) / 1000;
    self[mapped.get(id)] = (self[mapped.get(id)] ?? 0) + ms;
    const seen = new Set();
    for (let cursor = id; nodes.has(cursor); cursor = parents.get(cursor)) {
      const location = mapped.get(cursor);
      if (!seen.has(location)) inclusive[location] = (inclusive[location] ?? 0) + ms;
      seen.add(location);
    }
  }
  const rank = counts => Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return { seconds: durationUs / 1e6, measuredTimelineMs: observedDuration,
    self: rank(self).slice(0, 40), inclusive: rank(inclusive).slice(0, 70),
    appInclusive: rank(inclusive).filter(([location]) => location.startsWith('src/')).slice(0, 45) };
}

await mkdir(output, { recursive: true });
const reuseProfile = high && mode === 'react';
const outDir = resolve(output, reuseProfile ? '../react/dist-react' : 'dist-' + mode);
let sourceMap;
if (reuseProfile) {
  const paired = JSON.parse(await readFile(resolve(output, '../react/react.json'), 'utf8'));
  assert.equal(paired.sha, sha);
  assert(!paired.high);
} else if (mode === 'react') {
  await build({
    plugins: [profilingPlugin()],
    resolve: { alias: [{ find: /^react-dom\/client$/, replacement: 'react-dom/profiling' }] },
    build: { outDir, emptyOutDir: true },
  });
} else if (mode === 'trace') {
  await build({ build: { outDir, emptyOutDir: true, sourcemap: 'hidden' } });
  const assets = await readdir(resolve(outDir, 'assets'));
  const entry = assets.find(name => /^index-.*\.js$/.test(name));
  assert(entry);
  assert((await readFile(resolve(outDir, 'assets', entry))).equals(await readFile(resolve('dist/assets', entry))),
    'Trace bundle differs from the ordinary production JavaScript');
  sourceMap = resolve(outDir, 'assets', entry + '.map');
} else {
  // Use the ordinary build output previously generated by npm run build.
  await readFile(resolve('dist/index.html'));
}
const server = await preview({
  preview: { host: '127.0.0.1', port, strictPort: true },
  ...(['react', 'trace'].includes(mode) ? { build: { outDir } } : {}),
});
const browser = await chromium.launch();
const browserCdp = await browser.newBrowserCDPSession();
const gpu = await browserCdp.send('SystemInfo.getInfo');
const report = {
  sha, mode, high, node: process.version, osRelease: release(), cpu: cpus()[0]?.model, logicalCpus: cpus().length,
  chromium: browser.version(), headless: true, gpu: gpu.gpu, viewport,
  profile: 'fresh headless Chromium process; new isolated BrowserContext per pass',
  phaseMs, fixtureSha256: createHash('sha256').update(JSON.stringify(fixture)).digest('hex'),
  fixtures: { projects: 100, messages: 240, completedCards: 60, concurrentGenerations: 3 },
  runs: [], rejected: [],
};
try {
  for (const cpu of mode === 'trace' ? [4] : mode === 'governor' ? [1] : [1, 4]) {
    for (let repeat = 0; repeat <= repeats; repeat++) {
      if (mode === 'governor' && repeat === 0) continue;
      const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', deviceScaleFactor: 1 });
      const errors = [];
      try {
        await context.addInitScript(installObservers, { snapshot: fixture, recordStates: mode === 'trace' || process.env.NOVA_STATES === '1' });
        if (high) await context.addInitScript(() => {
          // Reset the existing diagnostic override before each frame in both revisions.
          requestAnimationFrame(function pin() {
            window.__AIHUB_SET_PERF_TIER__?.('high');
            requestAnimationFrame(pin);
          });
        });
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        page.on('requestfailed', request => errors.push(request.url() + ': ' + request.failure()?.errorText));
        page.on('response', response => { if (response.status() >= 400) errors.push(response.url() + ': ' + response.status()); });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
        await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => document.fonts.ready);
        await testId(page, 'project-card-bench-100').waitFor();
        await page.waitForTimeout(1200);
        const finishTrace = mode === 'trace' && repeat ? await startTrace(cdp) : null;
        if (finishTrace) {
          await cdp.send('Profiler.enable');
          await cdp.send('Profiler.start');
        }
        const saved = mode === 'governor' ? await governor(page) : await workload(page);
        if (mode !== 'governor' && process.env.NOVA_STATES === '1') {
          const geometry = await page.evaluate(() => {
            const workspace = document.querySelector('.overlay-workspace');
            return {
              bottomGap: workspace.scrollHeight - workspace.clientHeight - workspace.scrollTop,
              overflow: workspace.scrollWidth - workspace.clientWidth,
              pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            };
          });
          assert(Math.abs(geometry.bottomGap) < 2);
          assert.equal(geometry.overflow, 0);
          assert.equal(geometry.pageOverflow, 0);
          saved.geometry = geometry;
          if (repeat === 1 && cpu === 1) await page.screenshot({ path: resolve(output, 'workspace.png') });
        }
        if (mode === 'react' && process.env.NOVA_DRAFT === '1') saved.probe = await draftProbe(page);
        const data = await page.evaluate(() => window.__novaMeasure.data);
        if (finishTrace) {
          const { profile } = await cdp.send('Profiler.stop');
          await writeFile(resolve(output, 'trace-cpu4.json'), await finishTrace());
          await writeFile(resolve(output, 'cpu-cpu4.json'), JSON.stringify(await analyzeCpu(profile, data, sourceMap), null, 2));
        }
        assert.deepEqual(errors, []);
        if (high) assert(data.tiers.length && data.tiers.every(event => event.tier === 'high'));
        if (mode === 'react') assert(data.commits.length > 0, 'Production React Profiler did not report commits');
        const metrics = statistics(data);
        if (metrics.draft) assert.equal(metrics.draft.react.history.commits, 0);
        report.runs.push({ cpu, repeat, warmup: repeat === 0, saved, metrics, data });
        console.log(mode, cpu, repeat, data.parallelPeak, JSON.stringify(metrics));
        await writeFile(resolve(output, mode + '.json'), JSON.stringify(report));
      } catch (error) {
        assert.deepEqual(errors, []);
        if (process.env.NOVA_BASELINE !== '1' || error.name !== 'TimeoutError' || report.rejected.length >= 5) throw error;
        const data = await context.pages()[0].evaluate(() => window.__novaMeasure?.data);
        if (!data || data.parallelPeak !== 2 || data.phases.parallel?.end) throw error;
        report.rejected.push({ cpu, repeat, reason: error.message, data });
        console.warn('Invalid overlap', cpu, repeat);
        repeat--;
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
