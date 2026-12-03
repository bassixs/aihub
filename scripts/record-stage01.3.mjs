import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const phaseArgIdx = process.argv.indexOf('--phase');
const phase = phaseArgIdx >= 0 ? process.argv[phaseArgIdx + 1] : 'after';
if (phase !== 'before' && phase !== 'after') {
  throw new Error(`Invalid --phase value "${phase}". Expected "before" or "after".`);
}

const BASE_URL = 'http://127.0.0.1:5173/aihub/';
const OUT_DIR = path.resolve(process.cwd(), `docs/stage01.3-artifacts/${phase}`);
const TMP_VIDEO_DIR = path.join(OUT_DIR, '_tmp');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

async function recordScenario(browser, filename, viewport, fn, { customHtml } = {}) {
  const context = await browser.newContext({
    viewport,
    recordVideo: {
      dir: TMP_VIDEO_DIR,
      size: { width: 1280, height: 720 },
    },
  });

  const page = await context.newPage();
  const errors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(err.message));

  if (customHtml) {
    await page.setContent(customHtml, { waitUntil: 'load' });
  } else {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
  }

  await fn(page);

  const video = page.video();
  await context.close();
  if (video) {
    const src = await video.path();
    fs.copyFileSync(src, path.join(OUT_DIR, filename));
  }

  if (errors.length > 0) {
    throw new Error(`Console/page errors in ${phase}/${filename}: ${errors.join('; ')}`);
  }
  console.log(`[${phase}] Recorded ${filename}`);
}

const browser = await chromium.launch({ headless: true });

try {
  // 1. Одновременное сравнение перелива главного поля (слева) и карточки генерации (справа)
  const sideBySideHtml = `<!DOCTYPE html>
  <html lang="ru">
    <head>
      <meta charset="utf-8" />
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        html, body { width: 100%; height: 100%; background: #e8eef6; font-family: system-ui, sans-serif; overflow: hidden; }
        .split { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; width: 100vw; height: 100vh; padding: 6px; }
        .pane { position: relative; border-radius: 14px; overflow: hidden; background: #f5f7fb; box-shadow: 0 8px 24px rgba(15,23,42,0.12); }
        .label { position: absolute; bottom: 10px; left: 12px; z-index: 9999; padding: 4px 10px; border-radius: 999px; background: rgba(15,23,42,0.82); color: #fff; font-size: 12px; font-weight: 600; pointer-events: none; }
        iframe { width: 100%; height: 100%; border: 0; display: block; }
      </style>
    </head>
    <body>
      <div class="split">
        <div class="pane">
          <div class="label">Главное поле ввода (Эталон)</div>
          <iframe id="left-frame" src="${BASE_URL}"></iframe>
        </div>
        <div class="pane">
          <div class="label">Карточка генерации (processing)</div>
          <iframe id="right-frame" src="${BASE_URL}"></iframe>
        </div>
      </div>
    </body>
  </html>`;

  await recordScenario(
    browser,
    '01-glow-composer-vs-generation.webm',
    { width: 1440, height: 900 },
    async page => {
      const left = page.frameLocator('#left-frame');
      const right = page.frameLocator('#right-frame');

      await left.getByTestId('home-prompt-input').waitFor({ state: 'visible' });
      await right.getByTestId('home-prompt-input').waitFor({ state: 'visible' });
      await page.waitForTimeout(700);

      // Запускаем генерацию справа и периодически запускаем повторные кадры, чтобы processing длился ~9 с рядом с полем
      await right.getByTestId('home-prompt-input').fill('Архитектурный стеклянный павильон');
      await right.getByTestId('home-submit-btn').click();
      await right.getByTestId('generation-frame-processing').first().waitFor({ state: 'visible' });
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT_DIR, '01-glow-side-by-side.png') });
      await page.waitForTimeout(2100);

      // Второй цикл генерации рядом с главным полем
      await right.getByTestId('overlay-prompt-input').fill('Ледяная оптика на рассвете');
      await right.getByTestId('overlay-send-btn').click();
      await right.getByTestId('generation-frame-processing').last().waitFor({ state: 'visible' });
      await page.waitForTimeout(2600);
    },
    { customHtml: sideBySideHtml }
  );

  // 2. Создание нового проекта из центрального поля
  await recordScenario(browser, '02-create-project-from-composer.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(600);
    await page.getByTestId('home-prompt-input').click();
    await page.getByTestId('home-prompt-input').type('Кинематографичный горный закат', { delay: 32 });
    await page.waitForTimeout(450);
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.waitForTimeout(900);
  });

  // 3. Открытие существующего проекта из карточки
  await recordScenario(browser, '03-open-project-from-card.webm', { width: 1440, height: 900 }, async page => {
    // Сначала подготавливаем 2 проекта на главном экране
    await page.getByTestId('home-prompt-input').fill('Гора Фудзи в рассветном тумане');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(650);

    await page.getByTestId('home-prompt-input').fill('Неоновый автомобиль у кинотеатра');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(800);

    // Открываем вторую карточку из сетки «Мои проекты»
    await page.locator('.project-card').nth(1).scrollIntoViewIfNeeded();
    await page.waitForTimeout(450);
    await page.locator('[data-testid="project-open-btn"]').nth(1).click();
    await page.waitForTimeout(1000);
  });

  // 4. Сворачивание открытого окна обратно в карточку
  await recordScenario(browser, '04-close-project-to-card.webm', { width: 1440, height: 900 }, async page => {
    await page.getByTestId('home-prompt-input').fill('Пагода и цветущая сакура');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.waitForTimeout(800);
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(1000);
  });

  // 5. Раскрытие и закрытие верхней панели TopNotch
  await recordScenario(browser, '05-top-notch-morph.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(550);
    await page.getByTestId('top-notch-trigger').click();
    await page.waitForTimeout(650);
    await page.getByTestId('notch-tab-settings').click();
    await page.waitForTimeout(650);
    await page.getByTestId('notch-tab-balance').click();
    await page.waitForTimeout(550);
    await page.getByTestId('notch-close').click();
    await page.waitForTimeout(750);
  });

  // 6. Взаимодействие с popover (выбор модели + меню карточки)
  await recordScenario(browser, '06-popover-interaction.webm', { width: 1440, height: 900 }, async page => {
    await page.getByTestId('home-prompt-input').fill('Стеклянный куб на ледяной глади');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 10000 });
    await page.waitForTimeout(450);

    await page.getByTestId('model-selector-btn').click();
    await page.waitForTimeout(600);
    await page.getByTestId('tier-tab-ultra').click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(550);

    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(650);
    await page.getByTestId('project-menu-btn').first().click();
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(550);
  });

  // 7. Добавление и удаление вложений + многострочное изменение высоты
  await recordScenario(browser, '07-attachments-add-remove.webm', { width: 1440, height: 900 }, async page => {
    await page.waitForTimeout(500);
    await page.setInputFiles('[data-testid="home-file-input"]', [
      path.resolve(process.cwd(), 'public/assets/gallery/fuji-pagoda.webp'),
      path.resolve(process.cwd(), 'public/assets/gallery/sakura-lake.webp'),
    ]);
    await page.waitForTimeout(700);
    await page.getByTestId('home-prompt-input').fill('Первая строка описания идеи\nВторая строка для плавного роста поля');
    await page.waitForTimeout(600);
    await page.locator('.attachment-remove').first().click();
    await page.waitForTimeout(550);
    await page.locator('.attachment-remove').first().click();
    await page.waitForTimeout(700);
  });

  // 8. Быстрые повторные открытия и закрытия (прерывание в середине движения)
  await recordScenario(browser, '08-rapid-open-close.webm', { width: 1440, height: 900 }, async page => {
    await page.getByTestId('home-prompt-input').fill('Тест быстрого прерывания');
    await page.getByTestId('home-submit-btn').click();
    await page.waitForTimeout(260);
    await page.getByTestId('overlay-close-btn').click({ force: true });
    await page.waitForTimeout(260);
    await page.getByTestId('project-open-btn').first().click({ force: true });
    await page.waitForTimeout(260);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(260);
    await page.getByTestId('project-open-btn').first().click({ force: true });
    await page.waitForTimeout(700);
    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(650);

    // То же для TopNotch
    await page.getByTestId('top-notch-trigger').click();
    await page.waitForTimeout(240);
    await page.getByTestId('notch-close').click({ force: true });
    await page.waitForTimeout(280);
    await page.getByTestId('top-notch-trigger').click({ force: true });
    await page.waitForTimeout(500);
    await page.getByTestId('notch-close').click();
    await page.waitForTimeout(600);
  });
} finally {
  await browser.close();
  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
