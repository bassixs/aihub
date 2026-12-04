import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [target, revision, selection = 'all'] = process.argv.slice(2);
const url = new URL(target);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/aihub/');
assert.match(revision, /^[a-f0-9]{40}$/);
const require = createRequire(resolve(process.env.NOVA_QA_APP ?? '.', 'package.json'));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ executablePath: process.env.NOVA_QA_CHROMIUM || undefined });
const trigger = p => p.getByTestId('top-notch-trigger');
const panel = p => p.getByTestId('top-notch-panel');
const overlay = p => p.getByTestId('project-overlay');
const layer = p => p.getByTestId('project-overlay-backdrop');
const title = p => p.getByTestId('overlay-title-btn');
const menu = p => p.getByTestId('notch-tab-settings');
const card = (p, id) => p.getByTestId('project-card-' + id).getByTestId('project-open-btn');
const titleFor = id => 'QA проект ' + id.toUpperCase();
const projectIds = ['qa-a', 'qa-b'];
const fixture = { version: 0, state: {
  projects: projectIds.map(id => ({
    id, title: titleFor(id), initialPrompt: titleFor(id), modelId: 'nova-core-1', tier: 'lite',
    messages: [], createdAt: 1, updatedAt: 1,
  })), draftsByProjectId: Object.fromEntries(projectIds.map(id => [id, { text: 'QA черновик ' + id, attachments: [] }])),
} };

const modes = [
  { name: 'desktop', width: 1440, height: 900, cpu: 1 },
  { name: 'desktop-cpu4', width: 1440, height: 900, cpu: 4 },
  { name: 'mobile', width: 390, height: 844, cpu: 1, mobile: true },
  { name: 'mobile-system-reduce', width: 390, height: 844, cpu: 1, mobile: true, systemReduce: true },
  { name: 'desktop-in-app-reduce', width: 1440, height: 900, cpu: 1, inAppReduce: true },
];

async function browserFixture(mode, group) {
  const context = await browser.newContext({
    viewport: { width: mode.width, height: mode.height }, hasTouch: Boolean(mode.mobile),
    isMobile: Boolean(mode.mobile), deviceScaleFactor: 1,
    reducedMotion: mode.systemReduce ? 'reduce' : 'no-preference', serviceWorkers: 'block',
  });
  const errors = [];
  if (group === 'overlay') {
    await context.route('https://fonts.googleapis.com/**', route =>
      route.fulfill({ contentType: 'text/css', body: '' }));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push('page: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + new URL(r.url()).pathname); });
  page.on('requestfailed', r => errors.push('request: ' + r.failure()?.errorText + ' ' + new URL(r.url()).pathname));
  if (mode.cpu > 1) {
    const devtools = await context.newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: mode.cpu });
  }
  await page.route('**/qa203-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(new URL('/qa203-fixture', url).href);
  await page.evaluate(fixture => localStorage.setItem('aihub_v2_state', JSON.stringify(fixture)), fixture);
  const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
  assert.equal(response.status(), 200);
  await expect(trigger(page)).toBeVisible();
  return { context, page, errors };
}

async function current(page) {
  return page.evaluate(() => {
    const button = document.querySelector('[data-testid="top-notch-trigger"]');
    const morph = document.querySelector('[data-testid="top-notch-morph"]');
    const project = document.querySelector('[data-testid="project-overlay"]');
    const expanded = button.getAttribute('aria-expanded');
    const rect = morph.getBoundingClientRect();
    const st = getComputedStyle(button);
    const skin = getComputedStyle(morph);
    const target = button.getBoundingClientRect();
    const finger = document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2);
    return {
      panel: Boolean(document.querySelector('[data-testid="top-notch-panel"]')),
      expanded, opacity: st.opacity, visibility: st.visibility, pointerEvents: st.pointerEvents,
      tabIndex: button.tabIndex, ariaHidden: button.getAttribute('aria-hidden'), label: button.getAttribute('aria-label'),
      text: button.textContent, hit: button.contains(finger), title: project?.querySelector('[data-testid="overlay-title-btn"]')?.textContent ?? null,
      closingOverlay: Boolean(document.querySelector('.project-overlay-layer--closing')),
      viewport: window.innerWidth, width: rect.width, height: rect.height, y: rect.y,
      skin: { radius: skin.borderRadius, background: skin.backgroundColor, shadow: skin.boxShadow,
        color: st.color, family: st.fontFamily, size: st.fontSize },
    };
  });
}
const geometry = s => !s.panel && s.expanded === 'false' &&
  Math.abs(s.width - 134) < 0.1 && Math.abs(s.height - 28) < 0.1 && Math.abs(s.y) < 0.1;
const ready = s => geometry(s) && s.opacity === '1' && s.visibility === 'visible' &&
  s.pointerEvents === 'auto' && s.hit && s.tabIndex === 0 && s.ariaHidden === 'false' &&
  s.text === 'Nova One' && s.label === 'Открыть верхнюю панель навигации';
const sameProject = (state, expected) => state.title === expected && !state.closingOverlay;

async function observeEscape(page) {
  await page.evaluate(() => {
    window.qa203Frames = null;
    const once = event => {
      if (event.key !== 'Escape') return;
      window.removeEventListener('keydown', once, true);
      const at = performance.now();
      const shots = [];
      const samples = {};
      const frame = () => {
        const elapsed = performance.now() - at;
        const button = document.querySelector('[data-testid="top-notch-trigger"]');
        const morph = document.querySelector('[data-testid="top-notch-morph"]');
        const css = getComputedStyle(button);
        const box = morph.getBoundingClientRect();
        const sample = {
          ms: Math.round(elapsed), panel: Boolean(document.querySelector('[data-testid="top-notch-panel"]')),
          opacity: css.opacity, visibility: css.visibility, width: box.width, height: box.height,
          project: document.querySelector('[data-testid="overlay-title-btn"]')?.textContent ?? null,
        };
        shots.push(sample);
        if (!samples.at440 && elapsed >= 440) samples.at440 = sample;
        if (!samples.at820 && elapsed >= 820) samples.at820 = sample;
        if (elapsed < 850) requestAnimationFrame(frame);
        else window.qa203Frames = {
          firstCollapsed: shots.find(s => !s.panel && Math.abs(s.width - 134) < 0.1 && Math.abs(s.height - 28) < 0.1),
          firstReady: shots.find(s => !s.panel && s.opacity === '1' && Math.abs(s.width - 134) < 0.1 && Math.abs(s.height - 28) < 0.1),
          ...samples,
          projectKeptEveryFrame: shots.every(s => s.project === shots[0].project && s.project !== null),
        };
      };
      requestAnimationFrame(frame);
    };
    window.addEventListener('keydown', once, true);
  });
}

async function capture(page, mode, state) {
  if (!process.env.NOVA_QA_IMAGES || !['desktop', 'mobile'].includes(mode.name)) return;
  await mkdir(process.env.NOVA_QA_IMAGES, { recursive: true });
  const width = Math.min(mode.width, 760);
  await page.screenshot({ path: join(process.env.NOVA_QA_IMAGES, mode.name + '-' + state + '.png'),
    clip: { x: (mode.width - width) / 2, y: 0, width, height: state === 'open' ? 350 : 170 } });
}

async function settledGeometry(page) {
  await expect(panel(page)).toHaveCount(0);
  const morph = page.getByTestId('top-notch-morph');
  await expect(morph).toHaveCSS('width', '134px');
  await expect(morph).toHaveCSS('height', '28px');
  await expect(morph).not.toHaveClass(/--animating/);
}

async function notch(mode, page) {
  await card(page, 'qa-a').click();
  await expect(title(page)).toHaveText(titleFor('qa-a'));
  await expect(layer(page)).not.toHaveClass(/--closing/);
  await expect(page.locator('.project-overlay-motion')).not.toHaveClass(/--animating/);
  const initial = await current(page);
  await capture(page, mode, 'closed');
  const repeats = [];
  const cycles = 4;
  for (let cycle = 0; cycle < cycles; cycle++) {
    await trigger(page).click();
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page)).toBeVisible();
    await menu(page).click();
    if (mode.inAppReduce && cycle === 0) await page.getByRole('button', { name: 'Минимум' }).click();
    if (!cycle) {
      await expect(page.getByTestId('top-notch-morph')).not.toHaveClass(/--animating/);
      await capture(page, mode, 'open');
    }
    const before = await current(page);
    await observeEscape(page);
    await page.keyboard.press('Escape');
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
    const afterKey = await current(page);
    await page.waitForFunction(() => window.qa203Frames !== null, undefined, { timeout: 3500 });
    const trace = await page.evaluate(() => window.qa203Frames);
    const settled = await current(page);
    repeats.push({ cycle: cycle + 1, before, afterKey, trace, settled, terminalOk: ready(settled) &&
      sameProject(settled, titleFor('qa-a')) && trace.projectKeptEveryFrame,
      closeAtomic: trace.firstCollapsed?.opacity === '1' });
  }

  // Interrupt a partly open panel, then click again during closure without waiting
  // for opacity or geometry. Actionability is handled by the normal browser click.
  const interrupted = [];
  for (let cycle = 0; cycle < 6; cycle++) {
    await trigger(page).click();
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
    const atClose = await current(page);
    await trigger(page).evaluate(button => {
      button.addEventListener('click', event => {
        window.qa203Click = {
          trusted: event.isTrusted,
          closingPanel: Boolean(document.querySelector('.top-notch-panel--closing')),
          morphing: Boolean(document.querySelector('.top-notch-morph--animating')),
          opacity: getComputedStyle(button).opacity,
        };
      }, { once: true });
    });
    const started = Date.now();
    await trigger(page).click();
    const clickMs = Date.now() - started;
    const deliveredClick = await page.evaluate(() => window.qa203Click);
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page)).toBeVisible();
    const reopened = await current(page);
    await page.waitForFunction(() => !document.querySelector('[data-testid="top-notch-morph"]').classList.contains('top-notch-morph--animating'));
    const remainedOpen = (await current(page)).expanded === 'true';
    await page.keyboard.press('Escape');
    await settledGeometry(page);
    const ended = await current(page);
    interrupted.push({ cycle: cycle + 1, atClose, clickMs, deliveredClick, reopened, remainedOpen, ended,
      pass: deliveredClick?.trusted && remainedOpen && sameProject(reopened, titleFor('qa-a')) &&
        sameProject(ended, titleFor('qa-a')) && ready(ended) });
  }
  const access = page.getByRole('button', { name: 'Открыть верхнюю панель навигации' });
  await expect(access).toHaveCount(1);
  await access.press('Enter');
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await settledGeometry(page);
  await expect(trigger(page)).toHaveCSS('opacity', '1');
  return { mode, initial, repeats, interrupted, keyboardActivation: true,
    pass: repeats.every(t => t.terminalOk && t.closeAtomic) && interrupted.every(t => t.pass) };
}

async function reopen(page, mode, path) {
  const details = [];
  for (const delay of [0, 40, 100, 160, 240, 300]) {
    const expected = titleFor('qa-b');
    await card(page, 'qa-a').click();
    await expect(title(page)).toHaveText(titleFor('qa-a'));
    await expect(page.getByTestId('overlay-prompt-input')).toHaveValue('QA черновик qa-a');
    await page.getByTestId('overlay-close-btn').click();
    if (delay) await page.waitForTimeout(delay);
    const wasClosing = await page.locator('.project-overlay-layer--closing').count() > 0;
    const wanted = card(page, 'qa-b');
    const box = await wanted.boundingBox();
    assert.ok(box);
    const { x, y } = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const hit = await wanted.evaluate((button, pos) => button.contains(document.elementFromPoint(pos.x, pos.y)), { x, y });
    const start = Date.now();
    if (path === 'pointer' && hit) await page.mouse.click(x, y);
    else await wanted.click();
    const clickMs = Date.now() - start;
    await expect(title(page)).toHaveText(expected);
    // Let the previous close's safety timer expire before looking at identity.
    await page.waitForTimeout(720);
    const actual = (await title(page).allTextContents())[0] ?? null;
    const draft = await page.getByTestId('overlay-prompt-input').evaluateAll(fields => fields[0]?.value ?? null);
    const pass = actual === expected && draft === 'QA черновик qa-b' &&
      (await page.locator('.project-overlay-layer--closing').count()) === 0;
    details.push({ delay, wasClosing, hit, method: path === 'pointer' && hit ? 'coordinate' : 'ordinary locator',
      clickMs, expected, actual, draft, pass });
    if (await overlay(page).count()) await page.getByTestId('overlay-close-btn').click();
    await expect(overlay(page)).toHaveCount(0);
  }
  return { mode, path, details, pass: details.every(item => item.pass) };
}

async function sameCardHistorical(page, variant) {
  const steps = [];
  for (let cycle = 1; cycle <= 6; cycle++) {
    await page.getByTestId('home-prompt-input').fill('QA повтор ProjectOverlay ' + cycle);
    await page.getByTestId('home-submit-btn').click();
    await expect(overlay(page)).toBeVisible();
    await expect(page.getByTestId('overlay-prompt-input')).toHaveValue('');
    const expected = await title(page).textContent();
    const control = variant === 'historical-forced' ? { force: true } : {};
    await page.getByTestId('overlay-close-btn').click(control);
    await page.waitForTimeout(160);
    const button = page.getByTestId('project-open-btn').first();
    const closingAtClick = await layer(page).count() > 0 &&
      await layer(page).evaluate(el => el.classList.contains('project-overlay-layer--closing'));
    const targeted = await button.evaluate(el => el.closest('[data-testid^="project-card-"]')
      ?.querySelector('[data-testid="project-card-title"]')?.textContent);
    const hitTarget = await button.evaluate(b => {
      const r = b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    await page.evaluate(() => {
      window.qa203OverlayClick = null;
      document.addEventListener('click', event => {
        const node = event.target instanceof Element ? event.target : null;
        window.qa203OverlayClick = {
          trusted: event.isTrusted,
          target: node?.closest('[data-testid]')?.getAttribute('data-testid') ?? node?.tagName ?? null,
          card: node?.closest('[data-testid^="project-card-"]')?.getAttribute('data-testid') ?? null,
          closing: Boolean(document.querySelector('.project-overlay-layer--closing')),
        };
      }, { capture: true, once: true });
    });
    let clickError = null;
    try { await button.click(control); }
    catch (error) { clickError = error.name; }
    const deliveredClick = await page.evaluate(() => window.qa203OverlayClick);
    const visibleAfterClick = await overlay(page).isVisible();
    await page.waitForTimeout(720);
    const actual = (await title(page).allTextContents())[0] ?? null;
    const promptPresent = await page.getByTestId('overlay-prompt-input').isVisible();
    const pass = !clickError && targeted === expected && actual === expected && promptPresent;
    steps.push({ cycle, expected, targeted, closingAtClick, hitTarget, deliveredClick, visibleAfterClick, actual, promptPresent, clickError, pass });
    if (await overlay(page).count()) {
      if (!(await layer(page).evaluate(el => el.classList.contains('project-overlay-layer--closing'))))
        await page.getByTestId('overlay-close-btn').click();
      await expect(overlay(page)).toHaveCount(0);
    }
  }
  return { variant, steps, pass: steps.every(step => step.pass) };
}

const jobs = [
  ...modes.map(mode => ['notch', mode.name, mode, page => notch(mode, page)]),
  ...modes.slice(0, 3).map(mode => ['overlay', 'switch-' + mode.name, mode, page => reopen(page, mode, 'pointer')]),
  ...['ordinary', 'historical-forced'].flatMap(variant => modes.slice(0, 2).map(mode =>
    ['overlay', variant + '-' + mode.name, mode, page => sameCardHistorical(page, variant)])),
];

try {
  const results = [];
  for (const [group, scenario, mode, execute] of jobs) {
    if (!['all', group, scenario].includes(selection)) continue;
    const { context, page, errors } = await browserFixture(mode, group);
    try { results.push({ group, scenario, ...await execute(page), errors }); }
    catch (e) { results.push({ group, scenario, pass: false, error: e.message, errors }); }
    finally { await context.close(); }
  }
  assert.ok(results.length);
  console.log(JSON.stringify({ revision, url: url.href,
    environment: { chromium: browser.version(), headless: true, node: process.version,
      playwright: require('@playwright/test/package.json').version }, results }, null, 2));
  process.exitCode = results.some(x => !x.pass || x.errors.length) ? 1 : 0;
} finally { await browser.close(); }
