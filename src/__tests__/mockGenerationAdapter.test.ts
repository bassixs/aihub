import { runMockGeneration } from '../services/mockGenerationAdapter';

describe('mockGenerationAdapter', () => {
  it('progresses through stages and resolves with local gallery preview on success', async () => {
    const controller = new AbortController();
    const progresses: number[] = [];

    const result = await runMockGeneration({
      prompt: 'Фуджи на рассвете',
      modelName: 'AIHub Core 1.0',
      outcomeMode: 'success',
      signal: controller.signal,
      stepDelayMs: 5,
      onProgress: p => progresses.push(p.progress),
    });

    expect(progresses.length).toBeGreaterThanOrEqual(3);
    expect(result.imageUrl).toContain('/assets/gallery/');
    expect(result.assistantSummary).toContain('тестовый адаптер');
  });

  it('throws controlled error when outcomeMode is error', async () => {
    const controller = new AbortController();

    await expect(
      runMockGeneration({
        prompt: 'Тест ошибки',
        modelName: 'AIHub Core 1.0',
        outcomeMode: 'error',
        signal: controller.signal,
        stepDelayMs: 5,
        onProgress: () => {},
      })
    ).rejects.toThrow(/ошибку/i);
  });

  it('aborts cleanly with AbortError when cancelled', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 10);

    await expect(
      runMockGeneration({
        prompt: 'Тест отмены',
        modelName: 'AIHub Core 1.0',
        outcomeMode: 'success',
        signal: controller.signal,
        stepDelayMs: 40,
        onProgress: () => {},
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
