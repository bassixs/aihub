import { expectTypeOf } from 'vitest';
import { runMockGeneration, type RunMockGenerationParams } from '../services/mockGenerationAdapter';

describe('mockGenerationAdapter', () => {
  it('requires a model ID in the adapter request contract', () => {
    expectTypeOf<Pick<RunMockGenerationParams, 'modelId'>>().toEqualTypeOf<{ modelId: string }>();
  });

  it('progresses through honest stages without fake percentages and resolves with gallery preview', async () => {
    const controller = new AbortController();
    const stages: string[] = [];

    const result = await runMockGeneration({
      prompt: 'Фуджи на рассвете',
      modelId: 'nova-core-1',
      modelName: 'Nova Core 1.0',
      attachments: [
        { id: 'att_1', name: 'ref.png', size: 1024, mimeType: 'image/png', kind: 'image' },
      ],
      outcomeMode: 'success',
      signal: controller.signal,
      stepDelayMs: 5,
      onProgress: p => stages.push(p.stageLabel),
    });

    expect(stages.length).toBeGreaterThanOrEqual(3);
    expect(stages.every(s => !s.includes('%'))).toBe(true);
    expect(result.imageUrl).toContain('/assets/gallery/');
    expect(result.assistantSummary).toContain('Учтено вложений: 1');
  });

  it('throws controlled error when outcomeMode is error', async () => {
    const controller = new AbortController();

    await expect(
      runMockGeneration({
        prompt: 'Тест ошибки',
        modelId: 'nova-core-1',
        modelName: 'Nova Core 1.0',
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
        modelId: 'nova-core-1',
        modelName: 'Nova Core 1.0',
        outcomeMode: 'success',
        signal: controller.signal,
        stepDelayMs: 40,
        onProgress: () => {},
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
