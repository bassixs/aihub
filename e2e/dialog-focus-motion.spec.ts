import { expect, test, type Page } from '@playwright/test';
import { fixturePage } from './storageFixtures';

const firstId = 'qa-201-one';
const secondId = 'qa-201-two';
const card = (page: Page, id: string) => page.getByTestId(`project-card-${id}`);
const open = (page: Page, id: string) => card(page, id).getByTestId('project-open-btn');
const projectWindow = (page: Page) => page.locator('.project-overlay-motion');
const projectLayer = (page: Page) => page.getByTestId('project-overlay-backdrop');
const close = (page: Page) => page.getByTestId('overlay-close-btn');

async function seed(page: Page) {
  await fixturePage(page);
  await page.evaluate(ids => {
    localStorage.setItem('aihub_v2_state', JSON.stringify({
      version: 0,
      state: {
        projects: ids.map(id => ({
          id, title: id, initialPrompt: id, modelId: 'nova-core-1', tier: 'lite',
          messages: [], createdAt: 1, updatedAt: 1,
        })),
        draftsByProjectId: Object.fromEntries(ids.map(id => [id, { text: `Draft ${id}`, attachments: [] }])),
      },
    }));
  }, [firstId, secondId]);
  await page.goto('./');
  await expect(open(page, firstId)).toBeVisible();
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test.describe(`NOVA-ISS-008 at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'no-preference' });

    for (const target of [firstId, secondId]) {
      test(`reopens ${target} through its real card during the preceding close`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
        page.on('requestfailed', request => errors.push(`${request.failure()?.errorText} ${request.url()}`));
        await seed(page);
        const opener = open(page, firstId);
        await opener.scrollIntoViewIfNeeded();
        await opener.click();
        await expect(close(page)).toBeFocused();
        await close(page).click();
        await expect(projectLayer(page)).toHaveAttribute('inert', '');
        await expect(opener).toBeFocused();

        const delivered = page.evaluate(() => new Promise(resolve => {
          document.addEventListener('click', event => {
            const node = event.target as Element;
            resolve({
              trusted: event.isTrusted,
              target: node.closest('[data-testid="project-open-btn"]') !== null,
              card: node.closest('article')?.dataset.testid,
              closing: !!document.querySelector('.project-overlay-layer--closing'),
            });
          }, { capture: true, once: true });
        }));
        await open(page, target).click();
        expect(await delivered).toEqual({ trusted: true, target: true, card: `project-card-${target}`, closing: true });
        await expect(projectLayer(page)).not.toHaveAttribute('inert');
        await expect(projectWindow(page)).toHaveAttribute('data-project-id', target);
        await expect(projectWindow(page)).not.toHaveClass(/--animating/);
        await expect(close(page)).toBeFocused();
        await expect(page.getByTestId('overlay-prompt-input')).toHaveValue(`Draft ${target}`);
        await expect(page.getByTestId('overlay-prompt-input')).toBeEditable();
        await page.keyboard.press('Escape');
        await expect(projectLayer(page)).toHaveCount(0);
        await expect(open(page, target)).toBeFocused();
        expect(errors).toEqual([]);
      });
    }
  });
}

test('NOVA-016-201 restores focus across ProjectOverlay, TopNotch, model picker and confirmations', async ({ page }) => {
  await seed(page);
  const trigger = page.getByTestId('top-notch-trigger');
  const home = page.getByTestId('home-prompt-input');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('notch-tab-modes')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveCSS('opacity', '1');

  const keyboardOpener = card(page, firstId).getByRole('button', { name: `Открыть проект ${firstId}` });
  await keyboardOpener.focus();
  await page.keyboard.press('Enter');
  await expect(close(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(projectLayer(page)).toHaveCount(0);
  await expect(keyboardOpener).toBeFocused();
  await open(page, firstId).click();
  await expect(close(page)).toBeFocused();

  const model = page.getByTestId('model-selector-btn');
  await model.click();
  const capabilities = page.getByTestId('capabilities-popover');
  await expect(capabilities).toHaveAttribute('aria-modal', 'true');
  await page.keyboard.press('Escape');
  await expect(model).toBeFocused();

  await trigger.click();
  const notch = page.getByTestId('top-notch-panel');
  await expect(notch).toHaveAttribute('aria-modal', 'true');
  await expect(projectWindow(page)).not.toHaveAttribute('aria-modal');
  await expect(page.getByTestId('notch-tab-modes')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('mode-option-one')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('notch-tab-modes')).toBeFocused();
  await home.evaluate(element => element.focus());
  await expect(page.getByTestId('notch-tab-modes')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(notch).toHaveCount(0);
  await expect(model).toBeFocused();
  await expect(projectWindow(page)).toHaveAttribute('aria-modal', 'true');

  const deleteProject = page.getByTestId('overlay-delete-btn');
  await deleteProject.click();
  const confirm = page.getByTestId('confirm-dialog');
  const cancel = page.getByTestId('confirm-cancel-btn');
  const accept = page.getByTestId('confirm-accept-btn');
  await expect(confirm).toHaveAttribute('aria-modal', 'true');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(accept).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await close(page).evaluate(element => element.focus());
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(deleteProject).toBeFocused();
  await expect(projectWindow(page)).toHaveAttribute('data-project-id', firstId);
  await deleteProject.click();
  await accept.click();
  await expect(confirm).toHaveCount(0);
  await expect(projectLayer(page)).toHaveCount(0);
  await expect(card(page, firstId)).toHaveCount(0);
  await expect(home).toBeFocused();

  const menu = card(page, secondId).getByTestId('project-menu-btn');
  await menu.click();
  await page.getByTestId('project-delete-action').click();
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByTestId('project-delete-action').click();
  await accept.click();
  await expect(card(page, secondId)).toHaveCount(0);
  await expect(home).toBeFocused();
});

for (const initial of ['reduce', 'no-preference'] as const) {
  test(`NOVA-016-201 motion settings with OS ${initial}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: initial });
    await seed(page);
    const trigger = page.getByTestId('top-notch-trigger');
    const morph = page.getByTestId('top-notch-morph');
    const normally = page.getByRole('button', { name: 'Обычно' });
    const minimum = page.getByRole('button', { name: 'Минимум' });
    await trigger.click();
    await page.getByTestId('notch-tab-settings').click();
    if (initial === 'reduce') {
      await normally.click();
      await expect(morph).not.toHaveClass(/--animating/);
    } else {
      await minimum.click();
      await expect(morph).not.toHaveClass(/--animating/);
    }
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveCSS('opacity', '1');
    await expect(morph).toHaveCSS('width', '134px');
    await expect(morph).toHaveCSS('height', '28px');

    await open(page, firstId).click();
    await expect(close(page)).toBeFocused();
    await expect(projectWindow(page)).not.toHaveClass(/--animating/);
    await expect(projectWindow(page)).toHaveCSS('transform', 'none');
    await page.keyboard.press('Escape');
    await expect(projectLayer(page)).toHaveCount(0);
    await expect(open(page, firstId)).toBeFocused();

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await trigger.click();
    await normally.click();
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveCSS('opacity', '1');
    await open(page, secondId).click();
    await expect(projectWindow(page)).toHaveClass(/--animating/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(projectWindow(page)).not.toHaveClass(/--animating/);
    await expect(projectWindow(page)).toHaveCSS('transform', 'none');
    await page.keyboard.press('Escape');
    await expect(projectLayer(page)).toHaveCount(0);
  });
}
