import fs from 'node:fs';
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { savedSnapshot } from './storageFixtures';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'docs/stage01.1-artifacts');

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080, isDesktop: true },
  { name: '1440x900', width: 1440, height: 900, isDesktop: true },
  { name: '1366x768', width: 1366, height: 768, isDesktop: true },
  { name: '1024x768', width: 1024, height: 768, isDesktop: true },
  { name: '768x1024', width: 768, height: 1024, isDesktop: true },
  { name: '390x844', width: 390, height: 844, isDesktop: false },
  { name: '320x568', width: 320, height: 568, isDesktop: false },
];

test.beforeAll(() => {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
});

async function assertNoOverlapOrOverflow(page: Page, width: number, isDesktop: boolean) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(hasOverflow).toBe(false);

  const notchBox = await page.getByTestId('top-notch-trigger').boundingBox();
  const titleBox = await page.getByText('Всё начинается с твоей идеи').boundingBox();
  expect(notchBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(notchBox!.y + notchBox!.height).toBeLessThanOrEqual(titleBox!.y + 1);

  if (isDesktop && width >= 768) {
    const tops = await page.locator('.quick-pill').evaluateAll(els =>
      els.map(el => Math.round(el.getBoundingClientRect().top))
    );
    expect(tops).toHaveLength(4);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(4);
  }
}

test('Stage 01.1 full polish, 3 glow variants, 7 viewports and V2-001..V2-011 regressions', async ({
  browser,
}) => {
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

  // 1. Главный экран без проектов + 3 варианта свечения
  await page.goto('./');
  await expect(page.getByText('Всё начинается с твоей идеи')).toBeVisible();
  await expect(page.getByTestId('projects-section')).toHaveCount(0);
  await expect(page.getByTestId('voice-status')).toHaveCount(0);

  const composerBox = await page.getByTestId('home-composer-frame').boundingBox();
  expect(composerBox!.width).toBeGreaterThanOrEqual(650);
  expect(composerBox!.width).toBeLessThanOrEqual(695);

  // Stage 01.2: единый PromptComposer + органическое движение + фокус без синего прямоугольника
  await expect(page.locator('.composer-drop-footer')).toHaveCount(0);
  await expect(page.locator('.composer-toolbar')).toBeVisible();

  const orbTransform1 = await page.locator('.luminous-orb--1').first().evaluate(el => el.style.transform);
  await page.waitForTimeout(550);
  const orbTransform2 = await page.locator('.luminous-orb--1').first().evaluate(el => el.style.transform);
  expect(orbTransform1).not.toBe('');
  expect(orbTransform2).not.toBe(orbTransform1);

  await page.evaluate(() => document.fonts.ready);
  const heightBeforeFocus = (await page.getByTestId('home-composer-frame').boundingBox())!.height;
  await page.getByTestId('home-prompt-input').click();
  await expect(page.getByTestId('home-composer-frame')).toHaveAttribute('data-luminous-state', 'focus');
  const outlineStyle = await page
    .getByTestId('home-prompt-input')
    .evaluate(el => getComputedStyle(el).outlineStyle);
  expect(outlineStyle).toBe('none');
  const heightAfterFocus = (await page.getByTestId('home-composer-frame').boundingBox())!.height;
  expect(Math.round(heightAfterFocus)).toBe(Math.round(heightBeforeFocus));
  await page.mouse.click(20, 20);
  await page.waitForTimeout(250);

  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'glow-02-plumar.png') });
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '01-home-empty.png') });

  // Переключение свечения: Воздушный / Насыщенный + проверка физического морфинга TopNotch без верхней чёрной полосы
  await expect(page.locator('.top-edge-hairline')).toHaveCount(0);
  const collapsedMorphBox = (await page.getByTestId('top-notch-morph').boundingBox())!;
  expect(Math.round(collapsedMorphBox.y)).toBe(0);
  expect(collapsedMorphBox.width).toBeGreaterThanOrEqual(130);
  expect(collapsedMorphBox.width).toBeLessThanOrEqual(138);
  expect(collapsedMorphBox.height).toBeGreaterThanOrEqual(26);
  expect(collapsedMorphBox.height).toBeLessThanOrEqual(30);
  expect(collapsedMorphBox.width / collapsedMorphBox.height).toBeGreaterThan(4.3);

  const notchCollapsedWidth = collapsedMorphBox.width;
  await page.getByTestId('top-notch-trigger').click();
  await expect(page.getByTestId('top-notch-panel')).toBeVisible();
  await page.waitForTimeout(340);
  const notchExpandedWidth = (await page.getByTestId('top-notch-morph').boundingBox())!.width;
  expect(notchExpandedWidth).toBeGreaterThan(notchCollapsedWidth * 2);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '02-top-notch-expanded.png') });

  await page.getByTestId('notch-tab-settings').click();
  await page.getByTestId('glow-variant-soft').click();
  await page.getByTestId('notch-close').click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'glow-01-soft.png') });

  await page.getByTestId('top-notch-trigger').click();
  await page.getByTestId('notch-tab-settings').click();
  await page.getByTestId('glow-variant-vivid').click();
  await page.getByTestId('notch-close').click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'glow-03-vivid.png') });

  // Возвращаем эталонный вариант «Стекло»
  await page.getByTestId('top-notch-trigger').click();
  await page.getByTestId('notch-tab-settings').click();
  await page.getByTestId('glow-variant-plumar').click();
  await page.getByTestId('notch-close').click();

  // 2. V2-009 + V2-003: прикрепляем 2 файла, вводим текст и нажимаем быстрое действие
  await page.setInputFiles('[data-testid="home-file-input"]', [
    path.resolve(process.cwd(), 'public/assets/gallery/fuji-pagoda.webp'),
    path.resolve(process.cwd(), 'public/assets/gallery/sakura-lake.webp'),
  ]);
  await expect(page.getByTestId('home-attachments')).toBeVisible();
  await page.getByTestId('home-prompt-input').fill('Утренний туман над горой Фудзи');
  await page.getByTestId('quick-action-image').click();

  // 3. Проверка рабочего окна: processing -> success + сохранение высоты области результата
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  await expect(page.getByTestId('generation-frame-processing')).toBeVisible();
  await page.waitForTimeout(650);
  const stageProcessingBox = await page.locator('.gen-result-stage').first().boundingBox();
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '03-project-overlay-processing.png') });

  await expect(page.getByTestId('generation-result-image')).toBeVisible({ timeout: 8000 });
  const stageSuccessBox = await page.locator('.gen-result-stage').first().boundingBox();
  expect(Math.abs(stageSuccessBox!.height - stageProcessingBox!.height)).toBeLessThanOrEqual(2);
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '04-project-overlay-success.png') });

  // Проверяем, что текст из быстрого действия и оба вложения сохранились
  await expect(
    page.getByTestId('project-overlay').getByText(/Создать изображение: Утренний туман/).first(),
  ).toBeVisible();
  await expect(page.getByTestId('project-overlay').getByText('fuji-pagoda.webp').first()).toBeVisible();
  await expect(page.getByTestId('project-overlay').getByText('sakura-lake.webp').first()).toBeVisible();

  // 4. V2-008 + V2-010: Popover без обрезания + точка раскрытия + порядок Escape
  await page.getByTestId('model-selector-btn').click();
  await expect(page.getByTestId('capabilities-popover')).toBeVisible();
  await page.waitForTimeout(260);
  const popoverBox = await page.getByTestId('capabilities-popover').boundingBox();
  const popoverOrigin = await page
    .getByTestId('capabilities-popover')
    .evaluate(el => el.style.transformOrigin);
  expect(popoverOrigin).toContain('px');
  expect(popoverBox!.x).toBeGreaterThanOrEqual(8);
  expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(1440 - 8);
  expect(popoverBox!.y + popoverBox!.height).toBeLessThanOrEqual(900 - 8);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '05-popover-capabilities.png') });

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('capabilities-popover')).toHaveCount(0);
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  // 5. V2-002 + V2-001: черновик в проекте 1, запуск генерации и перезагрузка во время processing
  await page.getByTestId('overlay-prompt-input').fill('Неотправленный черновик проекта 1');
  await page.getByTestId('overlay-close-btn').click();
  await expect(page.getByTestId('project-overlay')).toHaveCount(0);

  // Создаём второй проект с длинным названием
  await page
    .getByTestId('home-prompt-input')
    .fill('Очень длинное название второго тестового проекта для проверки переноса и обрезки');
  await page.getByTestId('home-submit-btn').click();
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  await expect(page.getByTestId('overlay-prompt-input')).toHaveValue('');

  // Прерываем реальный выход окна и проверяем именно заново открытый проект.
  const projectWindow = page.locator('.project-overlay-motion');
  const reopenedId = await projectWindow.getAttribute('data-project-id');
  expect(reopenedId).toBeTruthy();
  await page.getByTestId('overlay-close-btn').click();
  const layer = page.getByTestId('project-overlay-backdrop');
  await expect(layer).toHaveClass(/project-overlay-layer--closing/);
  await page.getByTestId(`project-card-${reopenedId}`).getByTestId('project-open-btn').click();
  await expect(layer).not.toHaveClass(/project-overlay-layer--closing/);
  await expect(projectWindow).not.toHaveClass(/project-overlay-motion--animating/);
  await expect(projectWindow).toHaveAttribute('data-project-id', reopenedId!);
  await expect(page.getByTestId('overlay-prompt-input')).toBeEditable();

  // Запускаем генерацию и перезагружаем страницу во время processing -> V2-001
  const interruptedPrompt = 'Проверка прерывания при F5';
  const generationCards = page.getByTestId(/^generation-card-/);
  const previousGenerationCount = await generationCards.count();
  await page.getByTestId('overlay-prompt-input').fill(interruptedPrompt);
  await page.getByTestId('overlay-send-btn').click();
  await expect(generationCards).toHaveCount(previousGenerationCount + 1);
  const interruptedGeneration = generationCards.last();
  await expect(interruptedGeneration.getByTestId('generation-frame-processing')).toBeVisible();
  const generationTestId = await interruptedGeneration.getAttribute('data-testid');
  expect(generationTestId).toBeTruthy();
  await expect.poll(async () => {
    const snapshot = await savedSnapshot(page);
    const project = snapshot?.state.projects.find(item => item.id === reopenedId);
    return project?.messages.find(({ generation }) =>
      generation?.prompt === interruptedPrompt && `generation-card-${generation.id}` === generationTestId
    )?.generation?.state;
  }).toBe('processing');
  await page.reload({ waitUntil: 'domcontentloaded' });

  // После перезагрузки проекты сохранены, вложения в IndexedDB живы, а processing перешёл в cancelled
  await expect(page.getByTestId('projects-count')).toHaveText('2');
  await page.getByTestId(`project-card-${reopenedId}`).getByTestId('project-open-btn').click();
  await expect(page.getByTestId(generationTestId!).getByTestId('generation-frame-cancelled')).toBeVisible();

  // V2-004: повторная генерация восстанавливает промт; проверяем ошибку
  await page.getByTestId('toggle-adapter-outcome-btn').click();
  await page.getByTestId(generationTestId!).getByTestId('retry-generation-btn').click();
  await expect(page.getByTestId('generation-frame-error')).toBeVisible({ timeout: 8000 });
  await page.getByTestId('toggle-adapter-outcome-btn').click();
  await page.getByTestId('overlay-close-btn').click();

  // 6. V2-005: Подтверждение удаления проекта
  await page.getByTestId('project-menu-btn').first().click();
  await expect(page.getByTestId('project-card-menu')).toBeVisible();
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '06-home-with-projects.png') });

  await page.getByTestId('project-delete-action').click();
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.waitForTimeout(260);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '07-confirm-delete.png') });
  await page.getByTestId('confirm-cancel-btn').click();
  await expect(page.getByTestId('projects-count')).toHaveText('2');

  // 7. Проверка всех 7 разрешений экрана
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(180);
    await assertNoOverlapOrOverflow(page, vp.width, vp.isDesktop);
    if (vp.name === '1920x1080' || vp.name === '768x1024' || vp.name === '390x844' || vp.name === '320x568') {
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, `vp-${vp.name}.png`) });
    }
  }

  // Проверка открытого окна и Popover на 320x568 (узкий мобильный экран)
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByTestId('project-open-btn').first().click();
  await expect(page.getByTestId('project-overlay')).toBeVisible();
  await page.getByTestId('model-selector-btn').click();
  const mobilePopBox = await page.getByTestId('capabilities-popover').boundingBox();
  expect(mobilePopBox!.x).toBeGreaterThanOrEqual(8);
  expect(mobilePopBox!.x + mobilePopBox!.width).toBeLessThanOrEqual(320 - 8);
  expect(mobilePopBox!.y + mobilePopBox!.height).toBeLessThanOrEqual(568 - 8);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '08-mobile-320-popover.png') });
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const mobileWorkspaceOverflow = await page
    .getByTestId('overlay-workspace')
    .evaluate(el => el.scrollWidth > el.clientWidth);
  expect(mobileWorkspaceOverflow).toBe(false);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, '09-mobile-390-overlay.png') });

  // Сохранение видеозаписи
  const video = page.video();
  await context.close();
  if (video) {
    const recordedPath = await video.path();
    fs.copyFileSync(recordedPath, path.join(ARTIFACTS_DIR, 'demo-recording-v2.webm'));
  }
  fs.rmSync(videoTempDir, { recursive: true, force: true });

  expect(consoleErrors).toEqual([]);
  expect(failedRequests).toEqual([]);
});

async function assertCollapsedNotchSettled(page: Page) {
  await expect(page.getByTestId('top-notch-panel')).toHaveCount(0);
  const morph = page.getByTestId('top-notch-morph');
  await expect(morph).toHaveCSS('width', '134px');
  await expect(morph).toHaveCSS('height', '28px');
  const trigger = page.getByTestId('top-notch-trigger');
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveText('Nova One');
  const styles = await trigger.evaluate(el => {
    const cs = getComputedStyle(el);
    return { opacity: cs.opacity, visibility: cs.visibility };
  });
  expect(styles.opacity).toBe('1');
  expect(styles.visibility).toBe('visible');

  const morphBox = (await morph.boundingBox())!;
  expect(Math.round(morphBox.y)).toBe(0);
  expect(morphBox.width).toBeGreaterThanOrEqual(132);
  expect(morphBox.width).toBeLessThanOrEqual(136);
  expect(morphBox.height).toBeGreaterThanOrEqual(26);
  expect(morphBox.height).toBeLessThanOrEqual(30);
}

test('Stage 01.5 TopNotch 32-cycle close stability, rapid interruptions, overlay layering, perf tiers & mobile', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/aihub/');

  // 0. Проверяем отсутствие горизонтальной полосы и корректную геометрию по умолчанию
  await expect(page.locator('.top-edge-hairline')).toHaveCount(0);
  await assertCollapsedNotchSettled(page);

  const tabs = ['modes', 'balance', 'settings', 'profile'] as const;

  // 1. Минимум 32 последовательных цикла раскрытия и закрытия (X, Escape, клик вне, смена вкладок)
  for (let i = 0; i < 32; i++) {
    await page.getByTestId('top-notch-trigger').click();
    await expect(page.getByTestId('top-notch-panel')).toBeVisible();
    await page.getByTestId(`notch-tab-${tabs[i % tabs.length]}`).click();

    if (i % 3 === 0) {
      await page.getByTestId('notch-close').click();
    } else if (i % 3 === 1) {
      await page.keyboard.press('Escape');
    } else {
      await page.getByTestId('notch-backdrop').click({ position: { x: 24, y: 200 } });
    }

    await assertCollapsedNotchSettled(page);
  }

  // 2. Быстрые повторные нажатия и прерывание закрытия/открытия (12 кликов)
  for (let i = 0; i < 12; i++) {
    const triggerVisible = await page.getByTestId('top-notch-trigger').isVisible().catch(() => false);
    if (triggerVisible && !(await page.getByTestId('notch-close').isVisible().catch(() => false))) {
      await page.getByTestId('top-notch-trigger').click({ force: true, timeout: 600 }).catch(() => {});
    } else {
      await page.getByTestId('notch-close').click({ force: true, timeout: 600 }).catch(() => {});
    }
    await page.waitForTimeout(45);
  }
  // Дозакрываем, если осталось открытым
  if (await page.getByTestId('notch-close').isVisible().catch(() => false)) {
    await page.getByTestId('notch-close').click({ force: true, timeout: 1000 }).catch(() => {});
  }
  await assertCollapsedNotchSettled(page);

  // 3. Открытие TopNotch внутри рабочего окна проекта (Escape и клик вне закрывают ТОЛЬКО чёлку)
  await page.getByTestId('home-prompt-input').fill('Архитектурный купол');
  await page.getByTestId('home-submit-btn').click();
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  await page.getByTestId('top-notch-trigger').click();
  await expect(page.getByTestId('top-notch-panel')).toBeVisible();
  await page.getByTestId('notch-tab-settings').click();
  await page.keyboard.press('Escape');
  await assertCollapsedNotchSettled(page);
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  await page.getByTestId('top-notch-trigger').click();
  await expect(page.getByTestId('top-notch-panel')).toBeVisible();
  await page.mouse.click(24, 200);
  await assertCollapsedNotchSettled(page);
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  // Реальный указатель снова открывает TopNotch, пока предыдущий морфинг ещё может идти.
  const trigger = page.getByTestId('top-notch-trigger');
  const panel = page.getByTestId('top-notch-panel');
  for (let i = 0; i < 4; i++) {
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  }
  await assertCollapsedNotchSettled(page);
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  await trigger.click();
  await page.getByTestId('notch-tab-settings').click();
  await page.getByRole('button', { name: 'Минимум' }).click();
  await page.keyboard.press('Escape');
  await assertCollapsedNotchSettled(page);
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  await trigger.click();
  await expect(panel).toBeVisible();
  await page.getByRole('button', { name: 'Обычно' }).click();
  await page.keyboard.press('Escape');
  await assertCollapsedNotchSettled(page);
  await expect(page.getByTestId('project-overlay')).toBeVisible();

  await page.getByTestId('overlay-close-btn').click();
  await page.waitForTimeout(550);

  // 4. Проверка всех 3 уровней производительности (high, balanced, lite) + reduced-motion
  for (const tier of ['high', 'balanced', 'lite'] as const) {
    await page.evaluate(t => window.__AIHUB_SET_PERF_TIER__?.(t), tier);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-perf-tier', tier);

    await page.getByTestId('top-notch-trigger').click();
    await page.getByTestId('notch-tab-settings').click();
    await page.getByTestId('notch-close').click();
    await assertCollapsedNotchSettled(page);
  }
  await page.evaluate(() => window.__AIHUB_SET_PERF_TIER__?.('high'));

  // Включаем reduced-motion ("Минимум") и проверяем мгновенное закрытие без остаточного блока
  await page.getByTestId('top-notch-trigger').click();
  await page.getByTestId('notch-tab-settings').click();
  await page.getByRole('button', { name: 'Минимум' }).click();
  await page.getByTestId('notch-close').click();
  await assertCollapsedNotchSettled(page);

  // Возвращаем обычный режим анимации и проверяем мобильные экраны (390x844, 320x568)
  await page.getByTestId('top-notch-trigger').click();
  await page.getByTestId('notch-tab-settings').click();
  await page.getByRole('button', { name: 'Обычно' }).click();
  await page.getByTestId('notch-close').click();
  await assertCollapsedNotchSettled(page);

  for (const vp of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(120);
    await assertCollapsedNotchSettled(page);
    await page.getByTestId('top-notch-trigger').click();
    await expect(page.getByTestId('top-notch-panel')).toBeVisible();
    await page.getByTestId('notch-tab-settings').click();
    const panelBox = (await page.getByTestId('top-notch-panel').boundingBox())!;
    expect(panelBox.x).toBeGreaterThanOrEqual(0);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(vp.width);
    await page.getByTestId('notch-close').click();
    await assertCollapsedNotchSettled(page);
  }
});
