import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'docs/stage01-artifacts');

test.beforeAll(() => {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
});

test('full Plumar One prototype walkthrough, screenshots and screen recording', async ({ browser }) => {
  const videoTempDir = path.join(ARTIFACTS_DIR, 'tmp-video');
  fs.mkdirSync(videoTempDir, { recursive: true });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: {
      dir: videoTempDir,
      size: { width: 1280, height: 720 },
    },
  });

  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => consoleErrors.push(err.message));
  page.on('response', res => {
    if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
  });

  // 1. Главный экран без проектов
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText('Всё начинается с твоей идеи')).toBeVisible();
  await expect(page.getByTestId('projects-section')).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '01-home-empty.png') });

  // 2. Раскрытие верхней панели (TopNotch) + переключение разделов
  await page.getByTestId('top-notch-trigger').click();
  await expect(page.getByTestId('top-notch-panel')).toBeVisible();
  await expect(page.getByTestId('mode-option-canvas')).toBeDisabled();
  await expect(page.getByTestId('mode-option-cut')).toBeDisabled();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '02-top-notch-expanded.png') });

  await page.getByTestId('notch-tab-balance').click();
  await expect(page.getByTestId('notch-balance-view')).toBeVisible();
  await page.getByTestId('notch-tab-settings').click();
  await expect(page.getByTestId('notch-settings-view')).toBeVisible();
  await page.getByTestId('notch-close').click();
  await expect(page.getByTestId('top-notch-panel')).toHaveCount(0);

  // 3. Прикрепление локального медиафайла + создание проекта с главного экрана
  await page.setInputFiles(
    '[data-testid="home-file-input"]',
    path.resolve(process.cwd(), 'public/assets/gallery/fuji-pagoda.webp')
  );
  await expect(page.getByTestId('home-attachments')).toBeVisible();

  await page.getByTestId('home-prompt-input').fill('Гора Фудзи на рассвете с холодным голубым светом');
  await page.getByTestId('home-submit-btn').click();

  // 4. Открытое рабочее окно + состояние processing (перелив)
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  await expect(page.getByTestId('generation-frame-processing')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '03-project-overlay-processing.png') });

  // 5. Ожидание завершения генерации (success) + открытие CapabilitiesPopover
  await expect(page.getByTestId('generation-result-image')).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '05-project-overlay-success.png') });

  await page.getByTestId('model-selector-btn').click();
  await expect(page.getByTestId('capabilities-popover')).toBeVisible();
  await page.getByTestId('tier-tab-ultra').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '04-popover-capabilities.png') });
  await page.getByTestId('select-model-nano-banana-pro').click();

  // 6. Демонстрация состояний Cancelled и Error
  await page.getByTestId('overlay-prompt-input').fill('Проверка отмены генерации');
  await page.getByTestId('overlay-send-btn').click();
  await expect(page.getByTestId('cancel-generation-btn')).toBeVisible();
  await page.getByTestId('cancel-generation-btn').click();
  await expect(page.getByTestId('generation-frame-cancelled')).toBeVisible();

  await page.getByTestId('toggle-adapter-outcome-btn').click();
  await page.getByTestId('overlay-prompt-input').fill('Проверка сценария ошибки');
  await page.getByTestId('overlay-send-btn').click();
  await expect(page.getByTestId('generation-frame-error')).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '06-generation-error-and-cancelled.png') });
  await page.getByTestId('toggle-adapter-outcome-btn').click();

  // 7. Закрытие overlay -> появление блока «Мои проекты», поиск, переименование и сохранение после reload
  await page.getByTestId('overlay-close-btn').click();
  await expect(page.getByTestId('project-overlay')).toHaveCount(0);
  await expect(page.getByTestId('projects-section')).toBeVisible();
  await expect(page.getByTestId('projects-count')).toHaveText('1');

  await page.getByTestId('project-menu-btn').click();
  await expect(page.getByTestId('project-card-menu')).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '07-home-with-projects.png') });

  await page.getByTestId('project-rename-action').click();
  const renameInput = page.getByTestId('project-rename-input');
  await renameInput.fill('Фудзи на рассвете (переименовано)');
  await renameInput.press('Enter');
  await expect(page.getByTestId('project-card-title')).toHaveText('Фудзи на рассвете (переименовано)');

  await page.reload();
  await expect(page.getByTestId('project-card-title')).toHaveText('Фудзи на рассвете (переименовано)');

  await page.getByTestId('projects-search-input').fill('Фудзи');
  await expect(page.getByTestId('project-card-title')).toBeVisible();
  await page.getByTestId('projects-search-input').fill('');

  // 8. Мобильная версия (390x844)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '08-mobile-home.png') });

  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(hasHorizontalOverflow).toBe(false);

  await page.getByTestId('project-open-btn').click();
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '09-mobile-overlay.png') });

  // Фиксируем видеозапись экрана
  const video = page.video();
  await context.close();
  if (video) {
    const recordedPath = await video.path();
    const targetVideo = path.join(ARTIFACTS_DIR, 'demo-recording.webm');
    fs.copyFileSync(recordedPath, targetVideo);
  }
  fs.rmSync(videoTempDir, { recursive: true, force: true });

  expect(consoleErrors).toEqual([]);
  expect(failedRequests).toEqual([]);
});
