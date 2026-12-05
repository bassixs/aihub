// Copy into src/__tests__/ in a disposable checkout to run with the repository config.
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { AI_MODELS, resolveModel } from '../data/models';
import * as adapter from '../services/mockGenerationAdapter';
import { createAppStore } from '../store/useAppStore';
import type { MediaAttachment, Project } from '../types/project';

const canonicalIds = ['nova-core-1', 'nano-banana-pro', 'flux-2', 'gpt-image-2', 'seedance-2', 'kling-3', 'eleven-v3'];
const alias = 'aihub-core-1';
const invalid = ['', 'AIHUB-CORE-1', ' aihub-core-1 ', 'constructor', '__proto__', 'qa-unknown-explicit'];
const media: MediaAttachment = { id: 'qa-source', name: 'qa-source.png', kind: 'image', size: 68, mimeType: 'image/png', hasBlob: true };
const originalPrompt = '  QA historical prompt with whitespace  \n';
const historicalName = 'QA archived display name';

function historicalProject(projectModel: string, generationModel: string): Project {
  return {
    id: 'qa-boundary', title: 'QA boundary', modelId: projectModel, initialPrompt: 'QA origin',
    tier: 'ultra', createdAt: 1, updatedAt: 2, messages: [{
      id: 'qa-message', role: 'assistant', text: 'QA historical result', createdAt: 2,
      generation: {
        id: 'qa-retry', prompt: originalPrompt, modelId: generationModel, modelName: historicalName,
        state: 'error', stageLabel: 'QA historical failure', isDemoAdapter: true,
        sourceAttachments: [media], createdAt: 2,
      },
    }],
  };
}

describe('Independent NOVA-016-103 adapter boundary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('requires a string modelId at compile time in the actual adapter parameter', () => {
    type Parameter = Parameters<typeof adapter.runMockGeneration>[0];
    expectTypeOf<Pick<Parameter, 'modelId'>>().toEqualTypeOf<{ modelId: string }>();
  });

  it('dispatches every canonical ID in reversed catalog order, with an explicit default and the exact alias', async () => {
    expect(AI_MODELS.map(m => m.id).sort()).toEqual([...canonicalIds].sort());
    const spy = vi.spyOn(adapter, 'runMockGeneration');
    const original = [...AI_MODELS];
    AI_MODELS.reverse();
    const store = createAppStore();
    store.setState({ stepDelayMs: 1 });
    try {
      for (const id of canonicalIds) {
        expect(resolveModel(id)?.id).toBe(id);
        const created = store.getState().createProject({ modelId: id, prompt: 'QA ' + id, attachments: [media] });
        expect(typeof created).toBe('string');
        expect(store.getState().projects.find(project => project.id === created)?.modelId).toBe(id);
        expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({
          modelId: id, modelName: resolveModel(id)?.name, prompt: 'QA ' + id, attachments: [media],
        }));
      }
      expect(resolveModel(alias)?.id).toBe(canonicalIds[0]);
      const aliased = store.getState().createProject({ modelId: alias, prompt: 'QA explicit alias' });
      expect(store.getState().projects.find(project => project.id === aliased)?.modelId).toBe(canonicalIds[0]);
      expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: canonicalIds[0] }));
      const defaulted = store.getState().createProject({ prompt: 'QA implicit model' });
      expect(store.getState().projects.find(project => project.id === defaulted)?.modelId).toBe(canonicalIds[0]);
      expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: canonicalIds[0] }));
      expect(spy).toHaveBeenCalledTimes(9);
      await Promise.all(spy.mock.results.map(call => call.value));
    } finally { AI_MODELS.splice(0, AI_MODELS.length, ...original); }
  });

  it('replays the original aliased ID, exact text and references under a different selected model', async () => {
    const spy = vi.spyOn(adapter, 'runMockGeneration');
    const project = historicalProject('seedance-2', alias);
    const store = createAppStore();
    store.setState({ stepDelayMs: 1, projects: [project] });
    expect(store.getState().retryGeneration(project.id, 'qa-retry')).toEqual({ ok: true });
    expect(spy).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      modelId: canonicalIds[0], modelName: 'Nova Core 1.0', prompt: originalPrompt, attachments: [media],
    }));
    await spy.mock.results[0].value;
    const final = store.getState().projects[0];
    expect(final.modelId).toBe('seedance-2');
    expect(final.messages[0]).toEqual(project.messages[0]);
    expect(final.messages.at(-1)?.generation).toMatchObject({
      modelId: canonicalIds[0], prompt: originalPrompt, sourceAttachments: [media],
    });
  });

  it('rejects invalid explicit IDs, saved project IDs and historical retries without an adapter call', () => {
    const spy = vi.spyOn(adapter, 'runMockGeneration');
    const store = createAppStore();
    for (const modelId of invalid) {
      expect(resolveModel(modelId)).toBeUndefined();
      expect(store.getState().createProject({ modelId, prompt: 'QA rejected creation', attachments: [media] }))
        .toEqual({ ok: false, reason: 'model-unavailable', modelId });
    }
    expect(store.getState().projects).toEqual([]);
    const project = historicalProject('qa-unknown-project', 'qa-unknown-history');
    const draft = { text: 'QA kept draft', attachments: [media] };
    store.setState({ projects: [project], draftsByProjectId: { [project.id]: draft } });
    expect(store.getState().sendMessageInProject({ projectId: project.id, prompt: draft.text, attachments: draft.attachments }))
      .toEqual({ ok: false, reason: 'model-unavailable', modelId: 'qa-unknown-project' });
    store.getState().setProjectModel(project.id, 'flux-2');
    expect(store.getState().retryGeneration(project.id, 'qa-retry'))
      .toEqual({ ok: false, reason: 'model-unavailable', modelId: 'qa-unknown-history' });
    expect(store.getState().projects[0].messages).toEqual(project.messages);
    expect(store.getState().draftsByProjectId[project.id]).toEqual(draft);
    expect(spy).not.toHaveBeenCalled();
  });
});
