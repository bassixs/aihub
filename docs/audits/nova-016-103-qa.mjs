import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [target, revision, selection = 'candidate'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/aihub/');
assert.match(revision, /^[a-f0-9]{40}$/);
const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
const key = 'aihub_v2_state', dbName = 'aihub_media_v2', id = 'qa-103-project';
const alias = 'aihub-core-1', canonical = 'nova-core-1', chosen = 'flux-2';
const unknownProject = 'qa-obsolete-project', unknownHistory = 'qa-obsolete-history';
const originalPrompt = '  QA повтор: исходный промт с пробелами  \n';
const draftText = 'QA черновик для нового запроса';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=';
const attachment = suffix => ({
  id: 'qa-103-' + suffix, name: suffix + '.png', size: 68, mimeType: 'image/png', kind: 'image', hasBlob: true,
});
const historyMedia = attachment('original-qa'), draftMedia = attachment('draft-qa');
const model = p => p.getByTestId('model-selector-btn');
const menu = p => p.getByTestId('capabilities-popover');
const input = p => p.getByTestId('overlay-prompt-input');
const historyCard = p => p.getByTestId('generation-card-qa-history-failed');
const errorsText = p => p.getByRole('alert').allTextContents();
const raw = p => p.evaluate(key => localStorage.getItem(key), key);
const fixture = (projectModel, historyModel) => ({
  state: {
    projects: [{
      id, title: 'QA совместимость моделей', initialPrompt: 'QA история до обновления', modelId: projectModel,
      tier: 'lite', createdAt: 1, updatedAt: 1, messages: [
        { id: 'qa-user', role: 'user', text: 'QA исходное сообщение', createdAt: 1, attachments: [historyMedia] },
        { id: 'qa-assistant', role: 'assistant', text: 'QA исторический текст результата', createdAt: 2,
          generation: { id: 'qa-history-failed', prompt: originalPrompt, modelId: historyModel,
            modelName: 'QA архивное имя модели', state: 'error', stageLabel: 'QA прежняя ошибка',
            sourceAttachments: [historyMedia], isDemoAdapter: true, createdAt: 2 } },
      ],
    }],
    draftsByProjectId: { [id]: { text: draftText, attachments: [draftMedia] } },
    reducedMotion: true,
  },
  version: 0, revision: 12, projectRevisions: { [id]: 12 },
});

async function load(p) {
  const response = await p.goto(url.href, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  await expect(p.getByTestId('home-prompt-input')).toBeVisible();
}

async function setup(context, source) {
  const observer = await context.newPage();
  await observer.route('**/qa103-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await observer.goto(new URL('/qa103-fixture', url).href);
  await observer.evaluate(({ key, dbName, source, png, ids }) => new Promise((ok, bad) => {
    localStorage.setItem(key, JSON.stringify(source));
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('blobs');
    req.onerror = () => bad(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('blobs', 'readwrite');
      const bytes = Uint8Array.from(atob(png), char => char.charCodeAt(0));
      for (const id of ids) tx.objectStore('blobs').put(new Blob([bytes], { type: 'image/png' }), id);
      tx.oncomplete = () => { db.close(); ok(); };
      tx.onabort = () => { db.close(); bad(tx.error); };
    };
  }), { key, dbName, source, png, ids: source.state.projects.length ? [historyMedia.id, draftMedia.id] : [] });
  const page = await context.newPage();
  await load(page);
  return { page, observer };
}

async function read(p, store, id) {
  return p.evaluate(({ dbName, store, id }) => new Promise((ok, bad) => {
    const req = indexedDB.open(dbName);
    req.onerror = () => bad(req.error);
    req.onsuccess = () => {
      const db = req.result, tx = db.transaction(store), get = tx.objectStore(store).get(id);
      tx.oncomplete = async () => {
        db.close();
        const value = get.result;
        if (value instanceof Blob) ok(btoa(String.fromCharCode(...new Uint8Array(await value.arrayBuffer()))));
        else ok(value ?? null);
      };
      tx.onabort = () => { db.close(); bad(tx.error); };
    };
  }), { dbName, store, id });
}
const snapshot = p => read(p, 'projectSnapshots', key);
const blob = (p, id) => read(p, 'blobs', id);
async function open(p) {
  await p.getByTestId('project-card-' + id).getByTestId('project-open-btn').press('Enter');
  await expect(p.getByTestId('project-overlay')).toBeVisible();
}
async function proveImage(locator) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.evaluate(img => img.naturalWidth)).toBe(1);
  assert.equal(await locator.evaluate(async img =>
    btoa(String.fromCharCode(...new Uint8Array(await (await fetch(img.src)).arrayBuffer())))), png);
}
async function proveHistory(p) {
  await expect(p.getByText('QA исторический текст результата', { exact: true })).toBeVisible();
  await expect(historyCard(p)).toContainText('QA архивное имя модели');
}
async function selectModel(p, selection) {
  if (!(await menu(p).isVisible())) await model(p).click();
  await menu(p).getByTestId('select-model-' + selection).click();
  await expect(menu(p)).toHaveCount(0);
}
const generations = s => s.state.projects[0].messages.slice(2).flatMap(message => message.generation ? [message.generation] : []);
const generationEvidence = a => ({
  modelId: a.modelId, modelName: a.modelName, prompt: a.prompt, state: a.state,
  attachments: a.sourceAttachments?.map(attachment => attachment.id),
});
async function waitGeneration(observer, count) {
  await expect.poll(async () => generations(await snapshot(observer)).map(asset => asset.state), { timeout: 8000 })
    .toEqual(Array(count).fill('success'));
  return generations(await snapshot(observer)).at(-1);
}

async function legacy(context) {
  const initial = fixture(alias, alias);
  const { page, observer } = await setup(context, initial);
  await open(page);
  await expect(model(page)).toHaveText('Nova Core 1.0');
  await model(page).click();
  await expect(menu(page).getByTestId('select-model-' + canonical)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await proveHistory(page);
  await expect(input(page)).toHaveValue(draftText);
  await proveImage(page.getByTestId('overlay-attachments').getByRole('img', { name: draftMedia.name }));
  assert.deepEqual(await snapshot(observer), initial);
  await page.getByTestId('overlay-send-btn').click();
  const first = await waitGeneration(observer, 1);
  assert.equal(first.modelId, canonical);
  assert.equal(first.prompt, draftText);
  assert.deepEqual(first.sourceAttachments, [draftMedia]);
  assert.equal((await snapshot(observer)).state.projects[0].modelId, alias);

  await load(page);
  await open(page);
  await selectModel(page, chosen);
  await expect.poll(async () => (await snapshot(observer)).state.projects[0].modelId).toBe(chosen);
  await historyCard(page).getByTestId('retry-generation-btn').click();
  const retry = await waitGeneration(observer, 2);
  assert.deepEqual(generationEvidence(retry), {
    modelId: canonical, modelName: 'Nova Core 1.0', prompt: originalPrompt, state: 'success', attachments: [historyMedia.id],
  });
  const saved = await snapshot(observer);
  assert.deepEqual(saved.state.projects[0].messages.slice(0, 2), initial.state.projects[0].messages);
  assert.equal(saved.state.projects[0].modelId, chosen);
  assert.equal(await raw(observer), JSON.stringify(initial));
  await load(page);
  await open(page);
  await expect(model(page)).toHaveText('FLUX.2');
  await proveHistory(page);
  assert.equal(await blob(observer, historyMedia.id), png);
  assert.equal(await blob(observer, draftMedia.id), png);
  await expect(page.getByTestId('generation-card-' + retry.id)).toBeVisible();
  return { initial, sent: generationEvidence(first), replayed: generationEvidence(retry),
    persistedSelection: chosen, historicBytes: 68, draftBytes: 68, originalHistoryEqual: true, legacyKeyUnchanged: true };
}

async function unknown(context) {
  const initial = fixture(unknownProject, unknownHistory);
  const { page, observer } = await setup(context, initial);
  await open(page);
  await proveHistory(page);
  await expect(model(page)).toHaveText('Модель недоступна');
  await expect(page.getByRole('status').filter({ hasText: unknownProject })).toBeVisible();
  await expect(input(page)).toHaveValue(draftText);
  const preview = page.getByTestId('overlay-attachments').getByRole('img', { name: draftMedia.name });
  await proveImage(preview);
  await page.getByTestId('overlay-send-btn').click();
  await expect(page.getByRole('alert').filter({ hasText: unknownProject })).toBeVisible();
  const rejectedProject = await errorsText(page);
  await expect(input(page)).toHaveValue(draftText);
  await proveImage(preview);
  assert.deepEqual(await snapshot(observer), initial);
  await model(page).click();
  await expect(menu(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
  await selectModel(page, chosen);
  await expect.poll(async () => (await snapshot(observer)).state.projects[0].modelId).toBe(chosen);
  const beforeRetry = await snapshot(observer);
  await historyCard(page).getByTestId('retry-generation-btn').click();
  await expect(page.getByRole('alert').filter({ hasText: unknownHistory })).toBeVisible();
  const rejectedHistory = await errorsText(page);
  await expect(input(page)).toHaveValue(draftText);
  await proveImage(preview);
  assert.deepEqual(await snapshot(observer), beforeRetry);
  await page.getByTestId('overlay-send-btn').click();
  const accepted = await waitGeneration(observer, 1);
  assert.equal(accepted.modelId, chosen);
  assert.equal(accepted.prompt, draftText);
  assert.deepEqual(accepted.sourceAttachments, [draftMedia]);
  await load(page);
  await open(page);
  await proveHistory(page);
  assert.deepEqual((await snapshot(observer)).state.projects[0].messages.slice(0, 2), initial.state.projects[0].messages);
  assert.equal(await blob(observer, historyMedia.id), png);
  assert.equal(await blob(observer, draftMedia.id), png);
  return { rejectedProject, rejectedHistory, rejectedActionsKeptSnapshots: true, accepted: generationEvidence(accepted),
    historyAndBytesAfterReload: true };
}

async function rejectedControl(context) {
  const original = fixture(unknownProject, unknownHistory);
  const { page, observer } = await setup(context, original);
  await open(page);
  const shown = await model(page).textContent();
  await page.getByTestId('overlay-send-btn').click();
  const first = await waitGeneration(observer, 1);
  await selectModel(page, chosen);
  await historyCard(page).getByTestId('retry-generation-btn').click();
  const attemptedRetry = await waitGeneration(observer, 2);
  const alerts = await errorsText(page);
  assert.equal(first.modelId, canonical);
  assert.equal(attemptedRetry.modelId, canonical);
  assert.deepEqual(alerts, []);
  return { shown, sentDespiteUnknown: generationEvidence(first), retriedDespiteUnknown: generationEvidence(attemptedRetry),
    alerts, defectConfirmed: true };
}

async function composer(context, quick, negative) {
  const original = { state: { projects: [], draftsByProjectId: {}, reducedMotion: true }, version: 0 };
  const { page, observer } = await setup(context, original);
  const modelId = quick ? 'seedance-2' : canonical;
  const action = page.getByTestId(quick ? 'quick-action-video' : 'home-submit-btn');
  const prompt = page.getByTestId('home-prompt-input');
  const value = 'QA Тихая гавань';
  const label = quick ? 'Создать видео: ' + value : value;
  const filename = 'qa-composer.png';
  await prompt.fill(value);
  await page.getByTestId('home-file-input').setInputFiles({ name: filename, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const preview = page.getByTestId('home-attachments').getByRole('img', { name: filename });
  await proveImage(preview);
  const saved = await snapshot(observer);
  const stateBefore = await page.evaluate(async () => {
    const { useAppStore } = await import('/aihub/src/store/useAppStore.ts');
    return useAppStore.getState().composerAttachments;
  });
  assert.equal(stateBefore.length, 1);
  const mediaId = stateBefore[0].id;
  assert.equal(await blob(observer, mediaId), png);
  const disabled = await page.evaluate(async modelId => {
    const { AI_MODELS } = await import('/aihub/src/data/models.ts');
    const index = AI_MODELS.findIndex(model => model.id === modelId);
    if (index < 0) return false;
    const [model] = AI_MODELS.splice(index, 1);
    window.qaRestoreModel = () => AI_MODELS.splice(index, 0, model);
    return true;
  }, modelId);
  assert.equal(disabled, true);
  await action.click();
  if (negative) {
    await expect(prompt).toHaveValue('');
    await expect(page.getByTestId('home-attachments')).toHaveCount(0);
    assert.deepEqual(await snapshot(observer), saved);
    return { quick, requested: modelId, inputCleared: true, attachmentRemovedFromComposer: true, defectConfirmed: true };
  }
  await expect(page.getByTestId('home-creation-error')).toContainText(modelId);
  const warning = await errorsText(page);
  await expect(prompt).toHaveValue(value);
  await proveImage(preview);
  await expect(action).toBeEnabled();
  await expect(page.getByTestId('project-overlay')).toHaveCount(0);
  assert.deepEqual(await snapshot(observer), saved);
  assert.equal(await blob(observer, mediaId), png);
  await page.evaluate(() => window.qaRestoreModel());
  await action.click();
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  await expect.poll(async () => (await snapshot(observer)).state.projects[0]?.messages[1]?.generation?.state, { timeout: 8000 }).toBe('success');
  const persisted = (await snapshot(observer)).state.projects[0];
  const generated = persisted.messages[1].generation;
  assert.equal(persisted.modelId, modelId);
  assert.equal(generated.modelId, modelId);
  assert.equal(generated.prompt, label);
  assert.deepEqual(generated.sourceAttachments, stateBefore);
  assert.equal(await blob(observer, mediaId), png);
  await expect(prompt).toHaveValue('');
  await expect(page.getByTestId('home-attachments')).toHaveCount(0);
  await expect(page.getByTestId('home-creation-error')).toHaveCount(0);
  return { quick, requested: modelId, warning, draftRetainedOnRefusal: true, noProjectOnRefusal: true,
    accepted: generationEvidence(generated), unchangedBytes: 68, cleanedOnlyAfterSuccess: true };
}

const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
const scenarios = {
  candidate: viewports.flatMap(viewport => [
    ['legacy', viewport, legacy], ['unknown', viewport, unknown],
    ['composer-submit', viewport, context => composer(context, false, false)],
    ['composer-quick', viewport, context => composer(context, true, false)],
  ]),
  base: [['fallback-before-fix', viewports[0], rejectedControl]],
  previous: [
    ['composer-submit-before-fix', viewports[0], context => composer(context, false, true)],
    ['composer-quick-before-fix', viewports[0], context => composer(context, true, true)],
  ],
};

try {
  assert.ok(scenarios[selection]);
  const results = [];
  for (const [scenario, viewport, execute] of scenarios[selection]) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    context.setDefaultTimeout(7500);
    const errors = [];
    context.on('page', p => {
      p.on('pageerror', e => errors.push('page: ' + e.message));
      p.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
      p.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + new URL(r.url()).pathname); });
    });
    await context.route('https://fonts.googleapis.com/**', req => req.fulfill({ contentType: 'text/css', body: '' }));
    try { results.push({ scenario, viewport, ...await execute(context), errors, pass: errors.length === 0 }); }
    catch (e) { results.push({ scenario, viewport, error: e.message, errors, pass: false }); }
    finally { await context.close(); }
  }
  console.log(JSON.stringify({ revision, url: url.href,
    environment: { chromium: browser.version(), playwright: require('@playwright/test/package.json').version, node: process.version },
    results }, null, 2));
  process.exitCode = results.some(x => !x.pass) ? 1 : 0;
} finally { await browser.close(); }
