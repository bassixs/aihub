import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { release, platform } from 'node:os';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const [target, revision, selection = 'all'] = process.argv.slice(2);
const url = new URL(target);
if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/aihub/' ||
    !url.port || url.port === '5173' || !/^[a-f0-9]{40}$/.test(revision) ||
    !['all', '101', '102', '103'].includes(selection)) {
  throw new Error('Usage: node nova-016-401-p1.mjs http://127.0.0.1:<isolated-port>/aihub/ <full-SHA> [all|101|102|103]');
}

const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({
  executablePath: process.env.NOVA_QA_CHROMIUM || undefined,
});
const KEY = 'aihub_v2_state';
const VIEWPORT = { width: 1440, height: 900 };
const TIME = 1700000000000;
const IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=';
const attachment = {
  id: 'qa-p1-blob', name: 'qa-p1.png', size: Buffer.from(IMAGE, 'base64').length,
  kind: 'image', mimeType: 'image/png', hasBlob: true,
};

const check = (name, pass) => ({ name, pass: Boolean(pass) });

function project(id, title, modelId = 'nova-core-1', messages = []) {
  return { id, title, modelId, messages, tier: 'lite', initialPrompt: title, createdAt: TIME, updatedAt: TIME };
}

function historicalProject(id, modelId) {
  return project(id, 'QA ' + id, modelId, [
    { id: 'user-' + id, role: 'user', text: 'QA исходный запрос', attachments: [attachment], createdAt: TIME },
    {
      id: 'assistant-' + id, role: 'assistant', text: 'QA исторический результат', createdAt: TIME + 1,
      generation: {
        id: 'history-' + id, prompt: 'QA исходный запрос', modelId, modelName: 'QA сохранённое имя',
        state: 'error', stageLabel: 'QA историческая ошибка', sourceAttachments: [attachment],
        isDemoAdapter: true, createdAt: TIME + 1,
      },
    },
  ]);
}

async function go(page) {
  const response = await page.goto(url.href);
  assert.equal(response?.status(), 200);
  assert.equal(page.url(), url.href);
  await expect(page.getByTestId('top-notch-trigger')).toBeVisible();
}

async function seed(page, projects, drafts = {}) {
  await go(page);
  await page.evaluate(async ({ key, projects, drafts, image, attachment }) => {
    localStorage.setItem(key, JSON.stringify({
      state: { projects, draftsByProjectId: drafts, reducedMotion: true }, version: 0,
    }));
    if (!Object.keys(drafts).length) return;
    await new Promise((done, reject) => {
      const open = indexedDB.open('aihub_media_v2', 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.result.createObjectStore('blobs');
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('blobs', 'readwrite');
        const binary = Uint8Array.from(atob(image), char => char.charCodeAt(0));
        tx.objectStore('blobs').put(new Blob([binary], { type: attachment.mimeType }), attachment.id);
        tx.oncomplete = () => { db.close(); done(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, { key: KEY, projects, drafts, image: IMAGE, attachment });
  await go(page);
}

async function saved(page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.projects, KEY);
}

const card = (page, id) => page.getByTestId('project-card-' + id);
const title = page => page.getByTestId('overlay-title-btn');
const sampleTitles = list => Object.fromEntries(list.map(p => [p.id, p.title]));
const visibleWarnings = page => page.getByRole('alert').or(page.getByRole('status')).filter({ visible: true }).allTextContents();
const modelRejection = text => /qa-unknown-model-401|неизвестн\S*\s+модел|модел.{0,50}(?:неизвест|недоступ|не найд|не поддерж)|(?:unknown|unsupported|unavailable).{0,30}model/i.test(text);

async function open(page, id) {
  await card(page, id).getByTestId('project-open-btn').click();
  await expect(page.getByTestId('project-overlay')).toBeVisible();
}

async function rename(page, value) {
  await title(page).click();
  const input = page.getByTestId('overlay-title-input');
  await input.fill(value);
  await input.press('Enter');
}

async function waitForSaved(page, predicate) {
  try {
    await expect.poll(async () => predicate(await saved(page)), { timeout: 2500 }).toBe(true);
  } catch (error) {
    if (await page.isClosed()) throw error;
  }
}

async function storageFault(context, errors, faultName) {
  const page = await context.newPage();
  const original = 'QA сохранённый проект';
  const after = 'QA правка при отказе';
  const recovered = 'QA правка после восстановления';
  await seed(page, [project('storage', original)]);
  await open(page, 'storage');
  await expect(title(page)).toHaveText(original);
  await page.evaluate(({ key, faultName }) => {
    const native = Storage.prototype.setItem;
    window.qaStorageFault = { attempts: 0, active: true };
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key && window.qaStorageFault.active) {
        window.qaStorageFault.attempts++;
        throw new DOMException('NOVA-016-401 synthetic write failure', faultName);
      }
      return native.call(this, name, value);
    };
  }, { key: KEY, faultName });

  await rename(page, after);
  const renameAttemptCount = await page.evaluate(() => window.qaStorageFault.attempts);
  const savedWhileBlocked = (await saved(page)).find(p => p.id === 'storage')?.title;
  const renameCommittedInUi = (await title(page).allTextContents()).includes(after);
  await page.getByTestId('top-notch-trigger').click();
  const panelResponds = await page.getByTestId('top-notch-panel').isVisible();
  const attempts = await page.evaluate(() => {
    window.qaStorageFault.active = false;
    return window.qaStorageFault.attempts;
  });
  const warnings = await visibleWarnings(page);
  const stackErrors = errors.filter(message => /stack size|recursion|RangeError/i.test(message));
  if (panelResponds) await page.keyboard.press('Escape');
  const titleInput = page.getByTestId('overlay-title-input');
  if (await titleInput.isVisible()) {
    await titleInput.fill(recovered);
    await titleInput.press('Enter');
  } else {
    await rename(page, recovered);
  }
  await waitForSaved(page, list => list.some(p => p.id === 'storage' && p.title === recovered));
  await go(page);
  const savedAfterReload = (await saved(page)).find(p => p.id === 'storage')?.title;
  return {
    observation: { faultName, renameAttemptCount, attempts, stackErrors: [...new Set(stackErrors)],
      warnings, renameCommittedInUi, panelResponds, savedWhileBlocked, savedAfterReload },
    checks: [
      check('failed write attempted and last saved snapshot intact', renameAttemptCount > 0 && savedWhileBlocked === original),
      check('no recursion and at most one failed attempt per action', stackErrors.length === 0 && renameAttemptCount === 1 && attempts <= 2),
      check('accessible storage warning', warnings.some(text => /хранилищ|localstorage|storage/i.test(text))),
      check('blocked edit is reflected in the UI and navigation responds', renameCommittedInUi && panelResponds),
      check('next successful write persists across reload', savedAfterReload === recovered),
    ],
  };
}

async function staleTab(context) {
  const a = await context.newPage();
  const b = await context.newPage();
  const original = project('tabs-base', 'QA исходный проект');
  await seed(a, [original]);
  await go(b);
  await expect(card(b, original.id)).toBeVisible();
  const baseline = sampleTitles(await saved(b));
  const prompt = 'QA проект из вкладки A';
  await a.getByTestId('home-prompt-input').fill(prompt);
  await a.getByTestId('home-submit-btn').click();
  await expect(a.getByTestId('project-overlay')).toBeVisible();
  const created = (await saved(a)).find(p => p.initialPrompt === prompt);
  assert.ok(created, 'Precondition: A created a project through the UI');

  // Wait for A's generation to finish so it cannot overwrite B's result afterward.
  await expect.poll(async () => (await saved(a)).find(p => p.id === created.id)
    ?.messages.find(msg => msg.generation)?.generation.state, { timeout: 7000 }).toBe('success');
  const beforeProjects = await saved(b);
  const beforeClick = sampleTitles(beforeProjects);
  assert.ok(Object.hasOwn(beforeClick, created.id));
  await b.getByTestId('top-notch-trigger').click();
  await expect(b.getByTestId('top-notch-panel')).toBeVisible();
  const afterProjects = await saved(b);
  const afterClick = sampleTitles(afterProjects);
  await Promise.all([go(a), go(b)]);
  const afterReload = {
    a: await card(a, created.id).isVisible(), b: await card(b, created.id).isVisible(),
  };
  return {
    observation: { baseline, beforeClick, afterClick, afterReload, createdId: created.id },
    checks: [
      check('ephemeral UI preserves both project records',
        beforeProjects.length === afterProjects.length &&
        beforeProjects.every(project => isDeepStrictEqual(project, afterProjects.find(p => p.id === project.id)))),
      check('new project visible in both reloaded tabs', afterReload.a && afterReload.b),
    ],
  };
}

async function concurrentEdits(context) {
  const a = await context.newPage();
  const b = await context.newPage();
  const left = project('tabs-left', 'QA проект A');
  const right = project('tabs-right', 'QA проект B');
  await seed(a, [left, right]);
  await go(b);
  await open(a, left.id);
  await open(b, right.id);
  await rename(a, 'QA правка A');
  await waitForSaved(a, list => sampleTitles(list)[left.id] === 'QA правка A');
  assert.equal(sampleTitles(await saved(a))[left.id], 'QA правка A');
  await rename(b, 'QA правка B');
  await waitForSaved(b, list => sampleTitles(list)[right.id] === 'QA правка B');
  const afterEdits = sampleTitles(await saved(b));
  assert.equal(afterEdits[right.id], 'QA правка B');

  await a.getByTestId('overlay-delete-btn').click();
  await a.getByTestId('confirm-dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await waitForSaved(a, list => !list.some(p => p.id === left.id));
  const afterDelete = sampleTitles(await saved(a));
  assert.ok(!Object.hasOwn(afterDelete, left.id), 'Precondition: A deleted its project');
  await rename(b, 'QA повторная правка B');
  await waitForSaved(b, list => sampleTitles(list)[right.id] === 'QA повторная правка B');
  const afterNextWrite = sampleTitles(await saved(b));
  await Promise.all([go(a), go(b)]);
  const deletedVisible = {
    a: await card(a, left.id).isVisible(), b: await card(b, left.id).isVisible(),
  };
  return {
    observation: { afterEdits, afterDelete, afterNextWrite, deletedVisible },
    checks: [
      check('both edits to different projects survive', afterEdits[left.id] === 'QA правка A'),
      check('delete preserves the other project edit', afterDelete[right.id] === 'QA правка B'),
      check('subsequent edit persists and does not resurrect deleted project',
        afterNextWrite[right.id] === 'QA повторная правка B' && !Object.hasOwn(afterNextWrite, left.id) &&
        !deletedVisible.a && !deletedVisible.b),
    ],
  };
}

async function modelRoute(context, errors, traffic, modelId, action) {
  const page = await context.newPage();
  const id = 'model-fixture';
  const fixture = historicalProject(id, modelId);
  if (action === 'retry' && modelId === 'qa-unknown-model-401') fixture.modelId = 'nova-core-1';
  const draft = 'QA сохранённый черновик';
  await seed(page, [fixture], { [id]: { text: draft, attachments: [attachment] } });
  await open(page, id);
  const input = page.getByTestId('overlay-prompt-input');
  await expect(input).toHaveValue(draft);
  const thumbnail = page.getByTestId('overlay-attachments').getByRole('img', { name: attachment.name });
  await expect(thumbnail).toBeVisible();
  await expect.poll(() => thumbnail.evaluate(img => img.naturalWidth)).toBe(1);
  const before = (await saved(page))[0];
  assert.equal(before.messages[1].generation.id, 'history-' + id);
  const historyIds = new Set(before.messages.flatMap(msg => msg.generation ? [msg.generation.id] : []));
  const oldCard = page.getByTestId('generation-card-history-' + id);
  const historicalName = await oldCard.innerText();
  const trafficStart = traffic.submissions.length;

  if (action === 'send') await page.getByTestId('overlay-send-btn').click();
  else await oldCard.getByTestId('retry-generation-btn').click();

  const addedAssets = list => list.find(p => p.id === id).messages.flatMap(msg =>
    msg.generation && !historyIds.has(msg.generation.id) ? [msg.generation] : []);
  if (modelId === 'aihub-core-1') {
    await waitForSaved(page, list => addedAssets(list).some(asset => asset.state === 'success'));
  } else {
    // Observe either an explicit rejection or an unexpected dispatch. If rejected,
    // also observe a full second to catch a deferred adapter start.
    const rejected = async () => (await visibleWarnings(page)).some(modelRejection);
    await expect.poll(async () => await rejected() || addedAssets(await saved(page)).length > 0,
      { timeout: 2500 }).toBe(true).catch(error => {
      if (page.isClosed()) throw error;
    });
    if (await rejected()) await new Promise(done => setTimeout(done, 1000));
  }
  const projects = await saved(page);
  const generated = addedAssets(projects).map(asset => ({
    modelId: asset.modelId, prompt: asset.prompt, attachments: asset.sourceAttachments?.map(item => item.id) ?? [],
    isDemoAdapter: asset.isDemoAdapter, state: asset.state,
  }));
  const projectIdAfter = projects.find(p => p.id === id)?.modelId;
  const warnings = await visibleWarnings(page);
  const submissions = traffic.submissions.slice(trafficStart);
  const originalAfter = projects.find(p => p.id === id)?.messages.find(msg => msg.generation?.id === 'history-' + id);
  await go(page);
  const restored = (await saved(page)).find(p => p.id === id);
  await expect(card(page, id)).toBeVisible();
  const restoredIds = new Set(restored.messages.map(msg => msg.id));
  const expectedPrompt = action === 'send' ? draft : fixture.messages[1].generation.prompt;
  return {
    observation: { modelIdUnderTest: modelId, action, originalProjectModelId: before.modelId,
      originalHistoryModelId: before.messages[1].generation.modelId, projectIdAfter, restoredModelId: restored.modelId,
      historicalNameVisible: historicalName.includes('QA сохранённое имя'), generated, warnings, submissions },
    checks: [
      check('historical project and messages survive reload',
        Boolean(originalAfter) && before.messages.every(msg => restoredIds.has(msg.id))),
      modelId === 'aihub-core-1'
        ? check('legacy action routes to Nova Core with the original prompt and Blob reference',
          generated.length === 1 && generated[0].modelId === 'nova-core-1' &&
          generated[0].state === 'success' && generated[0].isDemoAdapter &&
          generated[0].prompt === expectedPrompt && generated[0].attachments.includes(attachment.id))
        : check('unknown ID is rejected explicitly without generation or request',
          generated.length === 0 && submissions.length === 0 && warnings.some(modelRejection)),
      check('no browser exceptions', errors.length === 0),
    ],
  };
}

const jobs = [
  ['101', 'QuotaExceededError', (context, errors) => storageFault(context, errors, 'QuotaExceededError')],
  ['101', 'SecurityError', (context, errors) => storageFault(context, errors, 'SecurityError')],
  ['102', 'stale-tab', staleTab],
  ['102', 'concurrent-edits-and-delete', concurrentEdits],
  ...['aihub-core-1', 'qa-unknown-model-401'].flatMap(modelId =>
    ['send', 'retry'].map(action => ['103', modelId + '/' + action, (context, errors, traffic) =>
      modelRoute(context, errors, traffic, modelId, action)])),
];

async function run([task, scenario, exercise]) {
  const context = await browser.newContext({ viewport: VIEWPORT, reducedMotion: 'reduce', serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  const errors = [];
  const traffic = { blocked: new Set(), submissions: [] };
  context.on('page', page => {
    page.on('pageerror', error => errors.push(error.name + ': ' + error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text());
    });
  });
  context.on('request', request => {
    if (['fetch', 'xhr'].includes(request.resourceType())) {
      traffic.submissions.push(request.method() + ' ' + request.url());
    }
  });
  await context.route('**/*', route => {
    const requestUrl = new URL(route.request().url());
    if (requestUrl.origin === url.origin) return route.continue();
    traffic.blocked.add(requestUrl.origin);
    return route.abort();
  });
  try {
    const result = await exercise(context, errors, traffic);
    return { task, scenario, ...result, errors: [...new Set(errors)], blockedOrigins: [...traffic.blocked] };
  } catch (error) {
    return { task, scenario, harnessError: error.message, errors: [...new Set(errors)], blockedOrigins: [...traffic.blocked] };
  } finally {
    await context.close();
  }
}

try {
  const results = [];
  for (const job of jobs.filter(([task]) => selection === 'all' || task === selection)) {
    results.push(await run(job));
  }
  console.log(JSON.stringify({
    revision, url: url.href, environment: {
      os: platform() + ' ' + release(), node: process.version, playwright: require('@playwright/test/package.json').version,
      chromium: browser.version(), headless: true, viewport: VIEWPORT,
    }, results,
  }, null, 2));
  process.exitCode = results.some(result => result.harnessError) ? 2 :
    results.some(result => result.checks.some(item => !item.pass)) ? 1 : 0;
} finally {
  await browser.close();
}
