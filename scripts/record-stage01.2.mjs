import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5173/aihub/';
const OUT_DIR = path.resolve(process.cwd(), 'docs/stage01.2-artifacts');
const TMP_VIDEO_DIR = path.join(OUT_DIR, '_tmp');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

async function recordScenario(browser, filename, viewport, fn) {
  const videoSize =
    viewport.width >= 1000 ? { width: 1280, height: 800 } : { width: 390, height: 844 };

  const context = await browser.newContext({
    viewport,
    recordVideo: {
      dir: TMP_VIDEO_DIR,
      size: videoSize,
    },
  });

  const page = await context.newPage();
  const errors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(err.message));

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });

  await fn(page);

  const video = page.video();
  await context.close();
  if (video) {
    const src = await video.path();
    fs.copyFileSync(src, path.join(OUT_DIR, filename));
  }

  if (errors.length > 0) {
    throw new Error(`Errors in ${filename}: ${errors.join('; ')}`);
  }
  console.log(`Recorded ${filename}`);
}

const browser = await chromium.launch({ headless: true });

try {
  // 1. Органическое свечение в обычном состоянии (не менее 20 секунд — записываем 22 с)
  await recordScenario(browser, '01-idle-glow-22s.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT_DIR, 'home-unified-idle.png') });
    await page.waitForTimeout(21500);
  });

  // 2. Взаимодействие с единым полем ввода: hover -> focus (без обводки) -> печать -> вложения -> снятие вложения
  await recordScenario(browser, '02-composer-interaction.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(1400);
    await page.getByTestId('home-composer-frame').hover();
    await page.waitForTimeout(1000);
    await page.getByTestId('home-prompt-input').click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT_DIR, 'home-unified-focus.png') });

    await page.getByTestId('home-prompt-input').type('Весенний свет сквозь матовое стекло', {
      delay: 42,
    });
    await page.waitForTimeout(500);

    await page.setInputFiles('[data-testid="home-file-input"]', [
      path.resolve(process.cwd(), 'public/assets/gallery/fuji-pagoda.webp'),
      path.resolve(process.cwd(), 'public/assets/gallery/sakura-lake.webp'),
    ]);
    await page.waitForTimeout(900);
    await page.locator('.attachment-remove').first().click();
    await page.waitForTimeout(900);

    await page.getByTestId('quick-action-image').hover();
    await page.waitForTimeout(600);
  });

  // 3. Открытие и закрытие окна проекта (macOS анимация пространства)
  await recordScenario(browser, '03-project-open-close.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(600);
    await page.getByTestId('home-prompt-input').fill('Архитектурный макет павильона');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForTimeout(1600);
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(800);

    await page.getByTestId('project-open-btn').first().click();
    await page.waitForTimeout(900);
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(700);
  });

  // 4. Меню и поповеры: TopNotch, настройки свечения, CapabilitiesPopover, меню карточки и ConfirmDialog
  await recordScenario(browser, '04-menus-and-popovers.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(500);
    await page.getByTestId('top-notch-trigger').click();
    await page.waitForTimeout(700);
    await page.getByTestId('notch-tab-balance').click();
    await page.waitForTimeout(550);
    await page.getByTestId('notch-tab-settings').click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'notch-settings.png') });
    await page.getByTestId('glow-variant-vivid').click();
    await page.waitForTimeout(600);
    await page.getByTestId('glow-variant-soft').click();
    await page.waitForTimeout(600);
    await page.getByTestId('glow-variant-plumar').click();
    await page.waitForTimeout(450);
    await page.getByTestId('notch-close').click();
    await page.waitForTimeout(550);

    await page.getByTestId('home-prompt-input').fill('Стеклянный флакон в утреннем свете');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.waitForTimeout(450);
    await page.getByTestId('model-selector-btn').click();
    await page.waitForTimeout(650);
    await page.screenshot({ path: path.join(OUT_DIR, 'overlay-popover.png') });
    await page.getByTestId('tier-tab-ultra').click();
    await page.waitForTimeout(650);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(550);

    await page.getByTestId('project-menu-btn').first().click();
    await page.waitForTimeout(650);
    await page.getByTestId('project-delete-action').click();
    await page.waitForTimeout(650);
    await page.getByTestId('confirm-cancel-btn').click();
    await page.waitForTimeout(550);
  });

  // 5. Генерация и плавное проявление результата
  await recordScenario(browser, '05-generation-reveal.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(450);
    await page.getByTestId('home-prompt-input').fill('Туманный рассвет над горой Фудзи');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.waitForTimeout(1600);
  });

  // 6. Мобильный интерфейс (390x844)
  await recordScenario(browser, '06-mobile-experience.webm', { width: 390, height: 844 }, async page => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT_DIR, 'mobile-390.png') });

    await page.getByTestId('top-notch-trigger').click();
    await page.waitForTimeout(650);
    await page.getByTestId('notch-close').click();
    await page.waitForTimeout(500);

    await page.getByTestId('home-prompt-input').click();
    await page.waitForTimeout(500);
    await page.getByTestId('home-prompt-input').fill('Мобильная сцена с мягким светом');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForTimeout(900);
    await page.getByTestId('model-selector-btn').click();
    await page.waitForTimeout(650);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.waitForTimeout(900);
  });
} finally {
  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true });
  await browser.close();
}
