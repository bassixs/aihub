import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const [target, revision, mode = 'synchronous'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.protocol, 'http:');
assert.equal(url.pathname, '/aihub/');
assert.match(revision, /^[0-9a-f]{40}$/);
assert.ok(['synchronous', 'locked'].includes(mode));

const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
const key = 'aihub_v2_state';
const fixture = { id: 'qa-storage-101', title: 'QA исходный проект', initialPrompt: 'QA синтетический промт',
  modelId: 'nova-core-1', tier: 'lite', messages: [], createdAt: 1700000000000, updatedAt: 1700000000000 };
const normalSnapshot = JSON.stringify({ state: { projects: [fixture] }, version: 0 });
const damagedSnapshot = '{"state":';
const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];

async function prepare(viewport, snapshot) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const externalOriginsBlocked = new Set();
  await context.route('**/*', route => {
    const requested = new URL(route.request().url());
    if (requested.origin === url.origin) return route.continue();
    externalOriginsBlocked.add(requested.origin);
    return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = { page: [], console: [], http: [], network: [] };
  page.on('pageerror', error => errors.page.push(error.name + ': ' + error.message));
  page.on('console', message => { if (message.type() === 'error') errors.console.push(message.text()); });
  page.on('response', response => {
    if (response.status() >= 400) errors.http.push(response.status() + ' ' + new URL(response.url()).pathname);
  });
  page.on('requestfailed', request => errors.network.push(request.failure()?.errorText));
  await page.addInitScript(({ key, snapshot }) => {
    const nativeWrite = Storage.prototype.setItem;
    const freshProfile = !sessionStorage.getItem('nova-qa-seeded');
    window.qa101 = { attempts: 0, fault: null };
    if (freshProfile) {
      nativeWrite.call(localStorage, key, snapshot);
      sessionStorage.setItem('nova-qa-seeded', 'true');
    }
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name === key) {
        window.qa101.attempts++;
        if (window.qa101.fault) throw new DOMException('NOVA-016-101 synthetic failure', window.qa101.fault);
      }
      return nativeWrite.call(this, name, value);
    };
  }, { key, snapshot });
  return { context, page, errors, externalOriginsBlocked };
}

const alert = page => page.getByRole('alert').filter({ visible: true });
const attemptCount = page => page.evaluate(() => window.qa101.attempts);
const read = page => page.evaluate(key => localStorage.getItem(key), key);
const card = page => page.getByTestId('project-card-' + fixture.id);

async function navigate(page) {
  const response = await page.goto(url.href);
  assert.equal(response?.status(), 200);
}

async function start(page) {
  await navigate(page);
  await expect(page.getByTestId('top-notch-trigger')).toBeVisible();
}

async function editTitle(page, value) {
  const input = page.getByTestId('overlay-title-input');
  if (!(await input.isVisible())) await page.getByTestId('overlay-title-btn').click();
  await input.fill(value);
  await input.press('Enter');
}

async function writeFailure(page, fault, errors) {
  const renamed = 'QA правка при отказе';
  const draft = 'QA следующее сохранение';
  await start(page);
  await expect(card(page)).toBeVisible();
  await page.evaluate(fault => { window.qa101.fault = fault; window.qa101.attempts = 0; }, fault);
  await page.getByTestId('top-notch-trigger').click();
  await expect(page.getByTestId('top-notch-panel')).toBeVisible();
  const openingWrites = await attemptCount(page);
  const warning = await alert(page).allTextContents();
  if (warning.length) await page.getByRole('button', { name: 'Скрыть предупреждение' }).click();
  const dismissWrites = await attemptCount(page) - openingWrites;
  const warningDismissed = (await alert(page).count()) === 0;
  await page.keyboard.press('Escape');
  // The quota banner can cover the card's pointer target at 390px. Use the
  // supported keyboard action consistently so the warning can stay visible.
  await card(page).getByTestId('project-open-btn').press('Enter');
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  const originalTitleVisible = (await page.getByTestId('overlay-title-btn').textContent())?.trim() === fixture.title;
  await editTitle(page, renamed);
  const renamedVisible = (await page.getByTestId('overlay-title-btn').allTextContents()).some(value => value.trim() === renamed);
  const warningReappeared = (await alert(page).count()) > 0;
  const storedBeforeRecovery = await read(page);
  const totalDeniedWrites = await attemptCount(page);

  await page.evaluate(() => { window.qa101.fault = null; });
  // An ordinary draft edit, distinct from the pending title edit, forces a new snapshot.
  const prompt = page.getByTestId('overlay-prompt-input');
  await prompt.fill(draft);
  // Close the overlay before reload to let normal draft persistence finish.
  await page.getByTestId('overlay-close-btn').click();
  await expect(page.getByTestId('project-overlay')).toHaveCount(0);
  const recoveryWrites = await attemptCount(page) - totalDeniedWrites;
  const recoveredState = JSON.parse(await read(page)).state;
  await start(page);
  const cardAfterReload = await card(page).isVisible();
  await card(page).getByTestId('project-open-btn').click();
  const restoredTitle = (await page.getByTestId('overlay-title-btn').textContent())?.trim();
  const restoredDraft = await prompt.inputValue();
  const warningAfterReload = await alert(page).count();
  const checks = {
    exactlyOneOpeningWrite: openingWrites === 1,
    accessibleRelevantWarning: warning.some(value => fault === 'QuotaExceededError' ? /лимит/i.test(value) : /ограничен/i.test(value)),
    dismissalDoesNotWrite: dismissWrites === 0 && warningDismissed,
    projectAndEditAvailable: originalTitleVisible && renamedVisible && warningReappeared,
    savedSnapshotIntact: storedBeforeRecovery === normalSnapshot,
    recoveryPersistsPendingState: recoveryWrites > 0 && cardAfterReload && warningAfterReload === 0 &&
      recoveredState.projects.some(project => project.id === fixture.id && project.title === renamed) &&
      recoveredState.draftsByProjectId?.[fixture.id]?.text === draft &&
      restoredTitle === renamed && restoredDraft === draft,
    noBrowserErrors: Object.values(errors).every(values => values.length === 0),
  };
  return { openingWrites, dismissWrites, totalDeniedWrites, recoveryWrites, warning, warningDismissed,
    originalTitleVisible, renamedVisible, warningReappeared, storedSnapshotIntact: storedBeforeRecovery === normalSnapshot,
    restoredTitle, restoredDraft, cardAfterReload, warningAfterReload, checks };
}

async function damaged(page, errors) {
  await navigate(page);
  const trigger = page.getByTestId('top-notch-trigger');
  await expect.poll(async () => errors.page.length > 0 || await trigger.isVisible()).toBe(true);
  const applicationMounted = await trigger.isVisible();
  const warning = await alert(page).allTextContents();
  const writes = await attemptCount(page);
  const value = await read(page);
  return { warning, writes, storedValue: value, applicationMounted, checks: {
    applicationMounted,
    accessibleReadWarning: warning.some(value => /прочитать|поврежд/i.test(value)),
    originalBytesPreserved: value === damagedSnapshot && writes === 0,
    noBrowserErrors: Object.values(errors).every(values => values.length === 0),
  } };
}

async function lockedWriteFailure(page, fault, errors) {
  const renamed = 'QA правка при отказе';
  const draft = 'QA следующее сохранение';
  await start(page);
  await card(page).getByTestId('project-open-btn').press('Enter');
  await expect(page.getByTestId('overlay-title-btn')).toBeVisible();
  const before = await read(page);
  await page.evaluate(fault => { window.qa101.fault = fault; window.qa101.attempts = 0; }, fault);
  await editTitle(page, renamed);
  const immediate = await attemptCount(page);
  await expect(alert(page)).toBeVisible();
  const writes = await attemptCount(page);
  const warning = await alert(page).allTextContents();
  const storedValuePreserved = await read(page) === before;
  const localTitle = (await page.getByTestId('overlay-title-btn').textContent())?.trim();
  await page.getByRole('button', { name: 'Скрыть предупреждение' }).click();
  await expect(alert(page)).toHaveCount(0);
  const dismissWrites = await attemptCount(page) - writes;
  await page.evaluate(() => { window.qa101.fault = null; });
  await page.getByTestId('overlay-prompt-input').fill(draft);
  await expect.poll(async () => JSON.parse(await read(page)).state.draftsByProjectId?.[fixture.id]?.text).toBe(draft);
  const recoveryWrites = await attemptCount(page) - writes - dismissWrites;
  await start(page);
  await card(page).getByTestId('project-open-btn').press('Enter');
  const restoredTitle = (await page.getByTestId('overlay-title-btn').textContent())?.trim();
  const restoredDraft = await page.getByTestId('overlay-prompt-input').inputValue();
  return { immediate, writes, warning, localTitle, dismissWrites, recoveryWrites, restoredTitle, restoredDraft, checks: {
    oneFailedWrite: writes === 1,
    accessibleRelevantWarning: warning.some(value => fault === 'QuotaExceededError' ? /лимит/i.test(value) : /ограничен/i.test(value)),
    dismissDoesNotWrite: dismissWrites === 0,
    pendingEditAndOldSnapshotIntact: localTitle === renamed && storedValuePreserved,
    nextWritePersistsBothEdits: recoveryWrites === 1 && restoredTitle === renamed && restoredDraft === draft,
    noBrowserErrors: Object.values(errors).every(values => values.length === 0),
  } };
}

try {
  const results = [];
  for (const viewport of viewports) {
    for (const scenario of ['QuotaExceededError', 'SecurityError', 'damaged-json']) {
      const corrupt = scenario === 'damaged-json';
      const { context, page, errors, externalOriginsBlocked } =
        await prepare(viewport, corrupt ? damagedSnapshot : normalSnapshot);
      try {
        const exercise = mode === 'locked' ? lockedWriteFailure : writeFailure;
        const observation = corrupt ? await damaged(page, errors) : await exercise(page, scenario, errors);
        results.push({ viewport, scenario, ...observation, errors, externalOriginsBlocked: [...externalOriginsBlocked] });
      } catch (error) {
        results.push({ viewport, scenario, harnessError: error.message, errors, externalOriginsBlocked: [...externalOriginsBlocked] });
      } finally {
        await context.close();
      }
    }
  }
  console.log(JSON.stringify({ revision, url: url.href, mode,
    environment: { node: process.version, playwright: require('@playwright/test/package.json').version,
      chromium: browser.version(), headless: true }, results }, null, 2));
  process.exitCode = results.some(result => result.harnessError) ? 2 :
    results.some(result => Object.values(result.checks).includes(false)) ? 1 : 0;
} finally {
  await browser.close();
}
