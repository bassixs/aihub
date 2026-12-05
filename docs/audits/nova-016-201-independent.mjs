import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(join(process.cwd(), 'package.json'));
const { chromium, expect } = require('@playwright/test');
const [mode, url] = process.argv.slice(2);
const layout = '.project-overlay-motion';
const first = 'qa-201-one';
const second = 'qa-201-two';
const browser = await chromium.launch();
const output = { mode, browser: browser.version(), cases: [] };
const id = (page, name) => page.getByTestId(name);
const open = (page, project) => id(page, 'project-card-' + project).getByTestId('project-open-btn');
const layer = page => id(page, 'project-overlay-backdrop');

async function newPage(viewport, rate) {
  const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', hasTouch: viewport.width < 500 });
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return { context, page };
}

async function setup(page) {
  await page.route('**/qa-dialog-seed', route => route.fulfill({ body: '<!doctype html>' }), { times: 1 });
  await page.goto(url + 'qa-dialog-seed');
  await page.evaluate(projects => {
    localStorage.setItem('aihub_v2_state', JSON.stringify({
      version: 0,
      state: {
        projects: projects.map(name => ({
          id: name, title: name, initialPrompt: name, modelId: 'nova-core-1', tier: 'lite',
          messages: [], createdAt: 1, updatedAt: 1,
        })),
        draftsByProjectId: Object.fromEntries(projects.map(name => [name, { text: 'Draft ' + name, attachments: [] }])),
      },
    }));
  }, [first, second]);
  await page.goto(url);
  await expect(open(page, first)).toBeVisible();
}

async function observe(page) {
  await page.evaluate(async () => {
    const source = new URL('./src/store/useAppStore.ts', location.href).href;
    const { useAppStore } = await import(source);
    const events = [];
    window.qaDialogEvents = events;
    window.qaDialogStore = useAppStore;
    document.addEventListener('click', event => {
      const target = event.target;
      const layer = document.querySelector('.project-overlay-layer');
      events.push({
        target: target.closest('[data-testid]')?.getAttribute('data-testid'),
        scrim: target.closest('.project-overlay-scrim') !== null,
        card: target.closest('article')?.dataset.testid,
        trusted: event.isTrusted,
        closing: layer?.classList.contains('project-overlay-layer--closing') ?? false,
        inert: layer?.inert === true,
        active: useAppStore.getState().activeProjectId,
      });
    }, true);
  });
}

const events = page => page.evaluate(() => window.qaDialogEvents);
const active = page => page.evaluate(() => window.qaDialogStore.getState().activeProjectId);

async function baseline() {
  const { page, context } = await newPage({ width: 1440, height: 900 }, 4);
  try {
    await page.goto(url);
    await expect(id(page, 'home-prompt-input')).toBeVisible();
    await observe(page);
    for (let cycle = 0; cycle < 16; cycle++) {
      await id(page, 'home-prompt-input').fill('Синтетический проект ' + cycle);
      await id(page, 'home-submit-btn').click();
      await expect(id(page, 'overlay-prompt-input')).toBeVisible();
      const opened = await active(page);
      await id(page, 'overlay-close-btn').click({ force: true });
      await page.waitForTimeout(160);
      await page.getByTestId('project-open-btn').first().click({ force: true });
      const delivered = (await events(page)).slice(-2);
      await page.waitForTimeout(750);
      const settled = await active(page);
      output.cases.push({ cycle, closeClick: delivered[0], reopenClick: delivered[1],
        sameProjectAfterTransition: settled === opened, settled, composer: await id(page, 'overlay-prompt-input').isVisible() });
      if (settled === null && delivered[1].scrim) break;
      if (settled !== null) await page.keyboard.press('Escape');
      await expect(layer(page)).toHaveCount(0);
    }
  } finally { await context.close(); }
}

async function baselineTraceControl() {
  const { page, context } = await newPage({ width: 1440, height: 900 }, 4);
  try {
    await setup(page);
    await observe(page);
    await open(page, first).click();
    await expect(page.locator(layout)).not.toHaveClass(/--animating/);
    // Click a workspace point, modelling the measured outcome of the stale close coordinate.
    const workspace = id(page, 'overlay-workspace');
    await workspace.click({ position: { x: 220, y: 120 } });
    const firstClick = (await events(page)).at(-1);
    assert.equal(firstClick.target, 'overlay-workspace');
    assert.equal(await active(page), first);
    assert.equal(firstClick.closing, false);
    // Replay the second pointer coordinate recorded by the historical trace.
    const x = 286.61;
    const y = 882.91;
    const hit = await page.evaluate(({ x, y }) =>
      document.elementFromPoint(x, y)?.classList.contains('project-overlay-scrim'), { x, y });
    assert.equal(hit, true);
    await page.mouse.click(x, y);
    const secondClick = (await events(page)).at(-1);
    assert.equal(secondClick.scrim, true);
    assert.equal(secondClick.trusted, true);
    await expect(layer(page)).toHaveCount(0);
    assert.equal(await active(page), null);
    assert.equal(await id(page, 'overlay-prompt-input').count(), 0);
    output.cases.push({ firstClick, secondClick, activeAfterTransition: null, composerAfterTransition: false });
  } finally { await context.close(); }
}

async function reopen(viewport, rate, target) {
  const { page, context } = await newPage(viewport, rate);
  const result = { scenario: 'reopen', width: viewport.width, rate, target };
  output.cases.push(result);
  try {
    await setup(page);
    await observe(page);
    await open(page, first).click();
    await expect(id(page, 'overlay-close-btn')).toBeFocused();
    // Measure the real card before closing. Mouse events are delivered to Chromium hit-testing.
    const box = await open(page, target).boundingBox();
    assert(box && box.y + box.height / 2 < viewport.height, 'card center must already be in the viewport');
    await id(page, 'overlay-close-btn').click();
    await expect(layer(page)).toHaveAttribute('inert', '');
    result.focusOnPreviousOpener = await open(page, first).evaluate(node => document.activeElement === node);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    assert(await page.evaluate(({ x, y }) =>
      Boolean(document.elementFromPoint(x, y)?.closest('[data-testid="project-open-btn"]')), { x, y }),
    'pointer is not over a project button');
    await page.mouse.click(x, y);
    result.delivery = (await events(page)).at(-1);
    assert.deepEqual(result.delivery, {
      target: 'project-open-btn', scrim: false, card: 'project-card-' + target,
      trusted: true, closing: true, inert: true, active: null,
    });
    await expect(page.locator(layout)).toHaveAttribute('data-project-id', target);
    await expect(page.locator(layout)).not.toHaveClass(/--animating/);
    await expect(id(page, 'overlay-close-btn')).toBeFocused();
    await expect(id(page, 'overlay-prompt-input')).toHaveValue('Draft ' + target);
    await id(page, 'overlay-prompt-input').fill('QA composer ready');
    await page.waitForTimeout(720);
    result.settledId = await active(page);
    assert.equal(result.settledId, target);
    await expect(id(page, 'overlay-prompt-input')).toHaveValue('QA composer ready');
    await page.keyboard.press('Escape');
    await expect(open(page, target)).toBeFocused();
    result.passed = true;
  } finally { await context.close(); }
}

async function cycleKeys(page, container, iterations = 24) {
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let index = 0; index < iterations; index++) {
      await page.keyboard.press(key);
      assert(await container.evaluate(node => node.contains(document.activeElement)));
    }
  }
}

async function keyboardSettings(page) {
  const settings = id(page, 'notch-tab-settings');
  for (let index = 0; index < 12; index++) {
    if (await settings.evaluate(node => node === document.activeElement)) {
      await page.keyboard.press('Enter');
      await expect(id(page, 'notch-settings-view')).toBeVisible();
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error('Settings is unreachable by Tab in the notch');
}

async function focusAndMotion(width) {
  const { page, context } = await newPage({ width, height: width < 500 ? 844 : 900 }, 1);
  const result = { scenario: 'focus-motion', width };
  output.cases.push(result);
  try {
    await setup(page);
    const project = page.locator(layout);
    const closer = id(page, 'overlay-close-btn');
    const trigger = id(page, 'top-notch-trigger');
    const notch = id(page, 'top-notch-panel');
    const model = id(page, 'model-selector-btn');
    const modal = page.locator('[aria-modal="true"]');
    await open(page, first).focus();
    await page.keyboard.press('Enter');
    await expect(closer).toBeFocused();
    await cycleKeys(page, project);
    await expect(trigger).not.toBeFocused();
    await model.click();
    const picker = id(page, 'capabilities-popover');
    await expect(modal).toHaveCount(1);
    await expect(picker).toHaveAttribute('aria-modal', 'true');
    await cycleKeys(page, picker, 8);
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();

    await trigger.click();
    await expect(id(page, 'notch-tab-modes')).toBeFocused();
    await expect(notch).toHaveAttribute('aria-modal', 'true');
    await keyboardSettings(page);
    await cycleKeys(page, notch);
    await page.keyboard.press('Escape');
    await expect(project).toHaveAttribute('aria-modal', 'true');
    await expect(model).toBeFocused();
    await expect(trigger).toHaveCSS('opacity', '1');
    const morphology = id(page, 'top-notch-morph');
    await expect(morphology).toHaveCSS('width', '134px');
    await expect(morphology).toHaveCSS('height', '28px');
    result.notchGeometry = await morphology.evaluate(node => {
      const { width, height, borderRadius } = getComputedStyle(node);
      return { width, height, borderRadius };
    });

    const del = id(page, 'overlay-delete-btn');
    await del.click();
    await expect(id(page, 'confirm-cancel-btn')).toBeFocused();
    await cycleKeys(page, id(page, 'confirm-dialog'), 2);
    await page.keyboard.press('Escape');
    await expect(del).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(open(page, first)).toBeFocused();
    await expect(layer(page)).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    for (let index = 0; index < 50 && !await trigger.evaluate(node => node === document.activeElement); index++) {
      await page.keyboard.press('Shift+Tab');
    }
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    await keyboardSettings(page);
    const minimum = page.getByRole('button', { name: 'Минимум' });
    const normal = page.getByRole('button', { name: 'Обычно' });
    await minimum.click();
    await page.keyboard.press('Escape');
    await open(page, first).click();
    await expect(project).toHaveCSS('transform', 'none');
    await expect(project).not.toHaveClass(/--animating/);
    await page.keyboard.press('Escape');
    await expect(layer(page)).toHaveCount(0);
    await trigger.click();
    await id(page, 'notch-tab-settings').click();
    await normal.click();
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveCSS('opacity', '1');
    await open(page, first).click();
    await expect(project).toHaveClass(/--animating/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(project).not.toHaveClass(/--animating/);
    await expect(project).toHaveCSS('transform', 'none');
    await expect(closer).toBeFocused();
    await del.click();
    await id(page, 'confirm-accept-btn').click();
    await expect(id(page, 'home-prompt-input')).toBeFocused();
    await expect(id(page, 'project-card-' + first)).toHaveCount(0);
    await trigger.click();
    await expect(notch).toHaveAttribute('aria-modal', 'true');
    await expect(morphology).not.toHaveClass(/--animating/);
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveCSS('opacity', '1');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await trigger.click();
    await expect(morphology).toHaveClass(/--animating/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(morphology).not.toHaveClass(/--animating/);
    await expect(notch).toHaveAttribute('aria-modal', 'true');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveCSS('opacity', '1');
    result.passed = true;
  } finally { await context.close(); }
}

async function geometry(width) {
  const { page, context } = await newPage({ width, height: width < 500 ? 844 : 900 }, 1);
  try {
    await setup(page);
    const sizes = async locator => locator.evaluate(node => {
      const { width, height, borderRadius, backgroundColor, transform } = getComputedStyle(node);
      return { width, height, borderRadius, backgroundColor, transform };
    });
    const notch = await sizes(id(page, 'top-notch-morph'));
    await open(page, first).click();
    const project = page.locator(layout);
    await expect(project).not.toHaveClass(/--animating/);
    await expect(project).toHaveCSS('transform', 'none');
    const window = await sizes(project);
    const surface = await sizes(id(page, 'project-overlay'));
    output.cases.push({ width, notch, window, surface });
  } finally { await context.close(); }
}

async function indexedDbInputControl() {
  const { page, context } = await newPage({ width: 1440, height: 900 }, 1);
  try {
    await setup(page);
    await open(page, first).click();
    const closer = id(page, 'overlay-close-btn');
    const trigger = id(page, 'top-notch-trigger');
    const notch = id(page, 'top-notch-panel');
    await expect(closer).toBeFocused();
    await page.evaluate(() => {
      document.addEventListener('keydown', event => {
        if (event.key === 'Enter') window.qaEnter = event.target?.getAttribute('data-testid');
      }, true);
    });
    await trigger.press('Enter');
    const legacyEnterTarget = await page.evaluate(() => window.qaEnter);
    assert.equal(legacyEnterTarget, 'overlay-close-btn');
    await expect(notch).toHaveCount(0);
    await expect(layer(page)).toHaveCount(0);
    await open(page, first).click();
    await trigger.click();
    await keyboardSettings(page);
    await expect(page.locator(layout)).toHaveAttribute('data-project-id', first);
    output.cases.push({ legacyEnterTarget, pointerOpenedNotch: true, settingsActivatedByKeyboard: true, projectStayedOpenWithPointer: true });
  } finally { await context.close(); }
}

try {
  if (mode === 'baseline') await baseline();
  else if (mode === 'baseline-trace-control') await baselineTraceControl();
  else if (mode === 'indexeddb-input-control') await indexedDbInputControl();
  else if (mode.startsWith('geometry-')) {
    for (const width of [1440, 390]) await geometry(width);
  }
  else {
    for (const width of [1440, 390]) {
      for (const rate of [1, 4]) {
        for (const target of [first, second]) {
          try { await reopen({ width, height: width < 500 ? 844 : 900 }, rate, target); }
          catch (error) { output.cases.at(-1).error = error.message.split('\n')[0]; process.exitCode = 1; }
        }
      }
      try { await focusAndMotion(width); }
      catch (error) { output.cases.at(-1).error = error.message.split('\n')[0]; process.exitCode = 1; }
    }
  }
} finally {
  await browser.close();
  console.log(JSON.stringify(output, null, 2));
}
