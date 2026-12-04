import { expect, test, type Page } from '@playwright/test';
import type { Project } from '../src/types/project';
import { fixturePage, savedSnapshot } from './storageFixtures';

const key = 'aihub_v2_state';
const id = 'model-compatibility-project';
const legacyId = 'aihub-core-1';
const unknownProject = 'qa-unknown-project-model';
const unknownHistory = 'qa-unknown-historical-model';
const originalPrompt = '  Промт исходной генерации\n';
const draftText = 'Сохранённый черновик с вложением';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lSgAAAAASUVORK5CYII=';
const source = { id: 'models-source', name: 'source.png', kind: 'image' as const, size: 68, mimeType: 'image/png', hasBlob: true };
const draftMedia = { ...source, id: 'models-draft', name: 'draft.png' };

function fixture(modelId: string, historicalId: string): Project {
  return {
    id, modelId, title: 'Сохранённый проект моделей', initialPrompt: 'Первый запрос', tier: 'lite',
    createdAt: 1, updatedAt: 1,
    messages: [
      { id: 'historical-user', role: 'user', text: originalPrompt, createdAt: 1, attachments: [source] },
      {
        id: 'historical-error-message', role: 'assistant', text: 'Текст исторической попытки', createdAt: 2,
        generation: {
          id: 'historical-error', prompt: originalPrompt, modelId: historicalId, modelName: 'Историческое имя модели',
          state: 'error', stageLabel: 'Сохранённая ошибка', sourceAttachments: [source], isDemoAdapter: true, createdAt: 2,
        },
      },
      {
        id: 'historical-success-message', role: 'assistant', text: 'Готовый исторический результат', createdAt: 3,
        generation: {
          id: 'historical-success', prompt: 'Готовый исторический запрос', modelId: historicalId,
          modelName: 'Историческое имя завершённой модели', state: 'success', stageLabel: 'Сохранённый результат',
          imageUrl: '/aihub/assets/gallery/fuji-pagoda.webp', sourceAttachments: [source], isDemoAdapter: true, createdAt: 3,
        },
      },
    ],
  };
}

async function seed(page: Page, project: Project) {
  await fixturePage(page);
  await page.evaluate(async ({ key, project, draftText, draftMedia, source, png }) => {
    localStorage.setItem(key, JSON.stringify({
      version: 0,
      state: {
        projects: [project], reducedMotion: true,
        draftsByProjectId: { [project.id]: { text: draftText, attachments: [draftMedia] } },
      },
    }));
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('aihub_media_v2', 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => open.result.createObjectStore('blobs');
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('blobs', 'readwrite');
        const bytes = Uint8Array.from(atob(png), char => char.charCodeAt(0));
        for (const item of [source, draftMedia]) tx.objectStore('blobs').put(new Blob([bytes], { type: 'image/png' }), item.id);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, { key, project, draftText, draftMedia, source, png });
}

async function open(page: Page) {
  await page.getByTestId(`project-card-${id}`).getByTestId('project-open-btn').press('Enter');
  await expect(page.getByTestId('project-overlay')).toBeVisible();
}

const modelButton = (page: Page) => page.getByTestId('model-selector-btn');
const promptInput = (page: Page) => page.getByTestId('overlay-prompt-input');
const historyError = (page: Page) => page.getByTestId('generation-card-historical-error');
const resultCards = (page: Page) => page.getByTestId(/^generation-card-/);

async function choose(page: Page, modelId: string) {
  await page.getByTestId(`select-model-${modelId}`).click();
  await expect(page.getByTestId('capabilities-popover')).toHaveCount(0);
}

async function expectDraftPreview(page: Page) {
  await expect(promptInput(page)).toHaveValue(draftText);
  await expect.poll(() => page.getByTestId('overlay-attachments').getByRole('img', { name: draftMedia.name })
    .evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(1);
}

async function expectHistory(page: Page) {
  await expect(page.getByText('Текст исторической попытки')).toBeVisible();
  await expect(historyError(page)).toContainText('Историческое имя модели');
  const success = page.getByTestId('generation-card-historical-success');
  await expect(success).toContainText('Историческое имя завершённой модели');
  await expect.poll(() => success.getByRole('img').evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

async function generations(page: Page) {
  const snapshot = await savedSnapshot(page);
  return snapshot?.state.projects[0].messages.slice(3).flatMap(message => message.generation ? [message.generation] : []);
}

async function monitor(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => errors.push(request.failure()?.errorText ?? request.url()));
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });
  await page.route('https://fonts.googleapis.com/**', route =>
    route.fulfill({ contentType: 'text/css', body: '' }));
  return errors;
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const size = `${viewport.width}×${viewport.height}`;
  test(`NOVA-016-103 legacy alias survives IndexedDB hydration, send and retry at ${size}`, async ({ page }) => {
    const errors = await monitor(page);
    await page.setViewportSize(viewport);
    const original = fixture(legacyId, legacyId);
    await seed(page, original);
    await page.goto('./');
    await open(page);
    await expect(modelButton(page)).toHaveText('Nova Core 1.0');
    await modelButton(page).click();
    await expect(page.getByTestId('select-model-nova-core-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('select-model-flux-2')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('capabilities-popover').getByRole('button', { name: 'Готово' }).click();
    await expect(page.getByTestId('capabilities-popover')).toHaveCount(0);
    await expectDraftPreview(page);
    await expectHistory(page);
    await page.getByTestId('overlay-send-btn').click();
    await expect(promptInput(page)).toHaveValue('');
    await expect.poll(async () => (await generations(page))?.map(asset => asset.state)).toEqual(['success']);
    expect((await generations(page))?.[0]).toMatchObject({
      modelId: 'nova-core-1', modelName: 'Nova Core 1.0', prompt: draftText, sourceAttachments: [draftMedia],
    });
    let persisted = (await savedSnapshot(page))?.state.projects[0];
    expect(persisted?.modelId).toBe(legacyId);
    expect(persisted?.messages.slice(0, original.messages.length)).toEqual(original.messages);

    await page.reload();
    await open(page);
    await expect(modelButton(page)).toHaveText('Nova Core 1.0');
    await expectHistory(page);
    await modelButton(page).click();
    await choose(page, 'flux-2');
    await expect(modelButton(page)).toHaveText('FLUX.2');
    await historyError(page).getByTestId('retry-generation-btn').click();
    await expect.poll(async () => (await generations(page))?.map(asset => asset.state)).toEqual(['success', 'success']);
    expect((await generations(page))?.[1]).toMatchObject({
      modelId: 'nova-core-1', modelName: 'Nova Core 1.0', prompt: originalPrompt, sourceAttachments: [source],
    });

    await page.reload();
    await open(page);
    await expect(modelButton(page)).toHaveText('FLUX.2');
    await expectHistory(page);
    await expect(resultCards(page)).toHaveCount(4);
    persisted = (await savedSnapshot(page))?.state.projects[0];
    expect(persisted?.messages.slice(0, original.messages.length)).toEqual(original.messages);
    expect(errors).toEqual([]);
  });

  test(`NOVA-016-103 unknown IDs refuse dispatch and preserve draft and history at ${size}`, async ({ page }) => {
    const errors = await monitor(page);
    await page.setViewportSize(viewport);
    const original = fixture(unknownProject, unknownHistory);
    await seed(page, original);
    await page.goto('./');
    await open(page);
    await expect(modelButton(page)).toHaveText('Модель недоступна');
    await expect(page.getByRole('status')).toContainText(unknownProject);
    await expectHistory(page);
    await expectDraftPreview(page);
    const before = await savedSnapshot(page);
    await page.getByTestId('overlay-send-btn').click();
    await expect(page.getByRole('alert')).toContainText(unknownProject);
    await expectDraftPreview(page);
    await expect(resultCards(page)).toHaveCount(2);
    expect(await savedSnapshot(page)).toEqual(before);

    await modelButton(page).click();
    await expect(page.getByTestId('capabilities-popover').locator('button[aria-pressed="true"]')).toHaveCount(0);
    await choose(page, 'flux-2');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(modelButton(page)).toHaveText('FLUX.2');
    await expect.poll(async () => (await savedSnapshot(page))?.state.projects[0].modelId).toBe('flux-2');
    const beforeRetry = await savedSnapshot(page);
    await historyError(page).getByTestId('retry-generation-btn').click();
    await expect(page.getByRole('alert')).toContainText(unknownHistory);
    await expectDraftPreview(page);
    await expect(resultCards(page)).toHaveCount(2);
    expect(await savedSnapshot(page)).toEqual(beforeRetry);

    await page.getByTestId('overlay-send-btn').click();
    await expect.poll(async () => (await generations(page))?.map(asset => asset.state)).toEqual(['success']);
    expect((await generations(page))?.[0]).toMatchObject({ modelId: 'flux-2', prompt: draftText, sourceAttachments: [draftMedia] });
    await expect(promptInput(page)).toHaveValue('');
    await page.reload();
    await open(page);
    await expect(modelButton(page)).toHaveText('FLUX.2');
    await expectHistory(page);
    await expect(resultCards(page)).toHaveCount(3);
    expect((await savedSnapshot(page))?.state.projects[0].messages.slice(0, original.messages.length)).toEqual(original.messages);
    expect(errors).toEqual([]);
  });
}
