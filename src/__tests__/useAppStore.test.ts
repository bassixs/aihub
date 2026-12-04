import { createAppStore, normalizeRehydratedProjects } from '../store/useAppStore';
import { Project } from '../types/project';
import type { Snapshot } from '../store/snapshotDatabase';
import { AI_MODELS, resolveModel } from '../data/models';
import * as mockAdapter from '../services/mockGenerationAdapter';

let disk: Snapshot | undefined;
vi.mock('../services/mediaStorage', async importOriginal => ({
  ...await importOriginal<typeof import('../services/mediaStorage')>(),
  findMissingMedia: (_store: unknown, ids: string[]) => Promise.resolve(new Set(ids)),
}));
vi.mock('../store/snapshotDatabase', async importOriginal => {
  const actual = await importOriginal<typeof import('../store/snapshotDatabase')>();
  return {
    ...actual,
    initializeSnapshot: async () => {
      disk ??= { version: 0, state: { projects: [], draftsByProjectId: {} } };
      return structuredClone(disk);
    },
    updateSnapshot: async (update: Parameters<typeof actual.updateSnapshot>[0]) => {
      const updated = await update(structuredClone(disk!), {} as IDBObjectStore);
      if (updated.snapshot) disk = structuredClone(updated.snapshot);
      return updated.result;
    },
  };
});

async function loadStore() {
  const store = createAppStore();
  await store.getState().loadProjects();
  return store;
}

describe('useAppStore & Storage Regression Tests', () => {
  let useAppStore: ReturnType<typeof createAppStore>;

  function createKnownProject(params: Parameters<ReturnType<typeof useAppStore.getState>['createProject']>[0]) {
    const result = useAppStore.getState().createProject(params);
    if (typeof result !== 'string') throw new Error(`Fixture model unavailable: ${result.modelId}`);
    return result;
  }

  beforeEach(async () => {
    disk = undefined;
    let tail: Promise<unknown> = Promise.resolve();
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: (_name: string, callback: () => unknown) => {
        const request = tail.then(callback);
        tail = request.catch(() => {});
        return request;
      } },
    });
    useAppStore = await loadStore();
    useAppStore.setState({
      projects: [],
      activeProjectId: null,
      draftsByProjectId: {},
      searchQuery: '',
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: false,
      glowVariant: 'plumar',
      adapterOutcomeMode: 'success',
      stepDelayMs: 10,
      storageWarning: null,
    });
  });

  it('V2-001: normalizes stuck processing generations to cancelled on rehydrate', () => {
    const staleProjects: Project[] = [
      {
        id: 'prj_stale',
        title: 'Незавершённый проект',
        initialPrompt: 'Тест',
        modelId: 'nova-core-1',
        tier: 'lite',
        createdAt: 100,
        updatedAt: 100,
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            text: 'Запуск...',
            createdAt: 101,
            generation: {
              id: 'gen_1',
              prompt: 'Тест',
              modelId: 'nova-core-1',
              modelName: 'Nova Core 1.0',
              state: 'processing',
              stageLabel: 'Тестовый адаптер...',
              isDemoAdapter: true,
              createdAt: 101,
            },
          },
        ],
      },
    ];

    const normalized = normalizeRehydratedProjects(staleProjects);
    expect(normalized[0].messages[0].generation?.state).toBe('cancelled');
    expect(normalized[0].messages[0].generation?.stageLabel).toContain('Прервано');
  });

  it('V2-002: isolates unsent drafts and attachments between projects', () => {
    const id1 = createKnownProject({ prompt: 'Проект 1' });
    const id2 = createKnownProject({ prompt: 'Проект 2' });

    useAppStore.getState().setProjectDraft(id1, {
      text: 'Черновик первого проекта',
      attachments: [{ id: 'a1', name: 'one.png', size: 100, mimeType: 'image/png', kind: 'image' }],
    });
    useAppStore.getState().setProjectDraft(id2, {
      text: 'Черновик второго проекта',
      attachments: [],
    });

    expect(useAppStore.getState().draftsByProjectId[id1].text).toBe('Черновик первого проекта');
    expect(useAppStore.getState().draftsByProjectId[id1].attachments).toHaveLength(1);
    expect(useAppStore.getState().draftsByProjectId[id2].text).toBe('Черновик второго проекта');
    expect(useAppStore.getState().draftsByProjectId[id2].attachments).toHaveLength(0);
  });


  it('V2-004: retryGeneration preserves original prompt, modelId and attachments', async () => {
    const id = createKnownProject({
      prompt: 'Исходный запрос',
      modelId: 'flux-2',
      attachments: [
        { id: 'att_retry', name: 'ref.jpg', size: 200, mimeType: 'image/jpeg', kind: 'image' },
      ],
    });

    const p1 = useAppStore.getState().projects.find(p => p.id === id)!;
    const assetId = p1.messages.find(m => m.generation)?.generation?.id!;

    useAppStore.getState().cancelGeneration(id, assetId);
    useAppStore.getState().setProjectModel(id, 'nano-banana-pro');
    useAppStore.getState().retryGeneration(id, assetId);

    const p2 = useAppStore.getState().projects.find(p => p.id === id)!;
    const retriedMsg = p2.messages[p2.messages.length - 1];
    expect(retriedMsg.generation?.prompt).toBe('Исходный запрос');
    expect(retriedMsg.generation?.modelId).toBe('flux-2');
    expect(retriedMsg.generation?.sourceAttachments).toHaveLength(1);
    expect(retriedMsg.generation?.sourceAttachments?.[0].name).toBe('ref.jpg');
  });

  it('NOVA-016-102: does not persist a delayed full view or resurrect a deleted project', async () => {
    const key = 'aihub_v2_state';
    const kept = createKnownProject({ prompt: '', title: 'Останется' });
    const deleted = createKnownProject({ prompt: '', title: 'Будет удалён' });
    await navigator.locks.request(key, () => {});
    const stale = await loadStore();
    const old = stale.getState();

    useAppStore.getState().renameProject(kept, 'Свежая правка');
    useAppStore.getState().deleteProject(deleted);
    await navigator.locks.request(key, () => {});
    const current = structuredClone(disk);
    expect(current?.state.projects[0].title).toBe('Свежая правка');
    expect(current!.state.projects.map((project: Project) => project.id)).toEqual([kept]);

    stale.setState({ projects: old.projects.slice(), draftsByProjectId: { ...old.draftsByProjectId } });
    stale.getState().setTopBarOpen(true);
    stale.getState().renameProject(deleted, 'Запоздалая правка');
    await vi.waitFor(() => expect(stale.getState().storageWarning).toContain('Проект удалён'));
    expect(disk).toEqual(current);
  });

  it('NOVA-016-102: asks again when the version approved in the conflict dialog is superseded', async () => {
    const key = 'aihub_v2_state';
    const id = createKnownProject({ prompt: '', title: 'Исходный проект' });
    await navigator.locks.request(key, () => {});
    const stale = await loadStore();
    useAppStore.getState().renameProject(id, 'Первая сохранённая правка');
    await navigator.locks.request(key, () => {});

    const prompt = vi.spyOn(window, 'prompt').mockImplementationOnce(() => {
      useAppStore.getState().renameProject(id, 'Более новая правка');
      return '1';
    }).mockReturnValueOnce(null);
    try {
      stale.getState().renameProject(id, 'Локальная правка');
      await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(2));
      expect(prompt.mock.calls[1][0]).toContain('Более новая правка');
      expect(stale.getState().projects[0].title).toBe('Локальная правка');
      expect(disk?.state.projects[0].title).toBe('Более новая правка');
    } finally {
      prompt.mockRestore();
    }
  });

  it('NOVA-016-102: keeps a draft in memory when media verification fails', async () => {
    const key = 'aihub_v2_state';
    const id = createKnownProject({ prompt: '', title: 'Есть сохранённая версия' });
    await navigator.locks.request(key, () => {});
    const before = structuredClone(disk);
    const draft = { text: 'Не терять ввод', attachments: [
      { id: 'missing', name: 'missing.png', size: 1, mimeType: 'image/png', kind: 'image' as const, hasBlob: true },
    ] };
    useAppStore.getState().setProjectDraft(id, draft);
    await vi.waitFor(() => expect(useAppStore.getState().storageWarning).toContain('IndexedDB недоступна'));
    expect(useAppStore.getState().draftsByProjectId[id]).toEqual(draft);
    expect(disk).toEqual(before);

    useAppStore.getState().setProjectDraft(id, { ...draft, attachments: [] });
    await vi.waitFor(() => expect(disk?.state.draftsByProjectId[id]?.text).toBe(draft.text));
    expect(disk?.state.draftsByProjectId[id]?.attachments).toEqual([]);
  });

  it.each(AI_MODELS.map(model => [model.id, model.name]))(
    'NOVA-016-103 keeps canonical model %s',
    async (modelId, modelName) => {
      const adapter = vi.spyOn(mockAdapter, 'runMockGeneration').mockResolvedValue({
        modelName, imageUrl: '/test.png', assistantSummary: 'Готово',
      });
      try {
        expect(resolveModel(modelId)?.id).toBe(modelId);
        const id = createKnownProject({ prompt: 'Тест канонического ID', modelId });
        expect(useAppStore.getState().projects[0]).toMatchObject({ id, modelId });
        expect(adapter).toHaveBeenCalledWith(expect.objectContaining({ modelId, modelName }));
        await vi.waitFor(() => expect(useAppStore.getState().projects[0].messages[1].generation?.state).toBe('success'));
      } finally {
        adapter.mockRestore();
      }
    }
  );

  it('NOVA-016-103 applies the explicit creation default and canonicalizes the known legacy alias', () => {
    const defaultId = createKnownProject({ prompt: '', title: 'Без выбора' });
    const legacyId = createKnownProject({ prompt: '', modelId: 'aihub-core-1', title: 'Исторический алиас' });
    expect(useAppStore.getState().projects).toMatchObject([
      { id: legacyId, modelId: 'nova-core-1' },
      { id: defaultId, modelId: 'nova-core-1' },
    ]);
    expect(resolveModel('aihub-core-1')?.id).toBe('nova-core-1');
  });

  it.each(['qa-unavailable', '', 'AIHUB-CORE-1', ' aihub-core-1 ', 'constructor'])(
    'NOVA-016-103 rejects explicit unknown creation ID %j without changing state',
    modelId => {
      const adapter = vi.spyOn(mockAdapter, 'runMockGeneration');
      const attachments = [{ id: 'a1', name: 'input.png', size: 12, mimeType: 'image/png', kind: 'image' as const }];
      const params = { prompt: 'Новый пользовательский ввод', attachments, modelId };
      useAppStore.getState().setComposerAttachments(attachments);
      const before = useAppStore.getState();
      try {
        expect(resolveModel(modelId)).toBeUndefined();
        expect(useAppStore.getState().createProject(params)).toEqual({ ok: false, reason: 'model-unavailable', modelId });
        expect(adapter).not.toHaveBeenCalled();
        expect(useAppStore.getState()).toBe(before);
        expect(params).toEqual({ prompt: 'Новый пользовательский ввод', attachments: before.composerAttachments, modelId });
      } finally {
        adapter.mockRestore();
      }
    }
  );

  it('NOVA-016-103 rejects unknown selection for sending and rejects an unknown historical retry independently', async () => {
    const adapter = vi.spyOn(mockAdapter, 'runMockGeneration');
    const blob = { id: 'blob', name: 'original.png', kind: 'image' as const, size: 12, mimeType: 'image/png', hasBlob: true };
    const draft = { text: 'Неотправленный черновик', attachments: [blob] };
    const id = createKnownProject({ prompt: '', modelId: 'flux-2' });
    const original = useAppStore.getState().projects[0];
    const historical: Project['messages'] = [{
      id: 'old-result', role: 'assistant', text: 'Исторический текст', createdAt: 1,
      generation: { id: 'asset-1', prompt: 'Исторический промт', modelName: 'Историческое имя',
        modelId: 'unknown-history', createdAt: 1, state: 'error', stageLabel: 'Историческая ошибка',
        sourceAttachments: [blob], isDemoAdapter: true },
    }];
    useAppStore.setState({
      projects: [{ ...original, modelId: 'unknown-project', messages: historical }],
      draftsByProjectId: { [id]: draft },
    });
    try {
      expect(useAppStore.getState().sendMessageInProject({ projectId: id, prompt: draft.text, attachments: draft.attachments }))
        .toEqual({ ok: false, reason: 'model-unavailable', modelId: 'unknown-project' });
      useAppStore.getState().setProjectModel(id, 'flux-2');
      expect(useAppStore.getState().sendMessageInProject({
        projectId: id, prompt: draft.text, attachments: draft.attachments, modelIdOverride: 'unknown-override',
      })).toEqual({ ok: false, reason: 'model-unavailable', modelId: 'unknown-override' });
      expect(useAppStore.getState().retryGeneration(id, 'asset-1'))
        .toEqual({ ok: false, reason: 'model-unavailable', modelId: 'unknown-history' });
      expect(adapter).not.toHaveBeenCalled();
      expect(useAppStore.getState().draftsByProjectId[id]).toEqual(draft);
      expect(useAppStore.getState().projects[0].messages).toEqual(historical);
    } finally {
      adapter.mockRestore();
    }
  });

  it('NOVA-016-103 retries the original model and keeps the original prompt bytes and attachment references', async () => {
    const adapter = vi.spyOn(mockAdapter, 'runMockGeneration').mockResolvedValue({
      modelName: 'Nova Core 1.0', imageUrl: '/test.png', assistantSummary: 'Готово',
    });
    const id = createKnownProject({ prompt: '', modelId: 'flux-2' });
    const original = useAppStore.getState().projects[0];
    const attachments = [{ id: 'file', name: 'legacy.png', size: 12, mimeType: 'image/png', kind: 'image' as const }];
    const prompt = '  Исходный промт\n';
    const old: Project['messages'][number] = {
      id: 'old-result', role: 'assistant', text: 'Сохранённый текст', createdAt: 1,
      generation: { id: 'old-asset', prompt, modelId: 'aihub-core-1', modelName: 'Старое название',
        state: 'error', stageLabel: 'Сохранённый статус', isDemoAdapter: true, sourceAttachments: attachments, createdAt: 1 },
    };
    useAppStore.setState({ projects: [{ ...original, messages: [old] }] });
    try {
      expect(useAppStore.getState().retryGeneration(id, 'old-asset')).toEqual({ ok: true });
      expect(adapter).toHaveBeenCalledWith(expect.objectContaining({ prompt, modelId: 'nova-core-1', attachments }));
      await vi.waitFor(() => expect(useAppStore.getState().projects[0].messages[2].generation?.state).toBe('success'));
      const [historical, , retried] = useAppStore.getState().projects[0].messages;
      expect(historical).toEqual(old);
      expect(retried.generation).toMatchObject({ prompt, modelId: 'nova-core-1', sourceAttachments: attachments });
    } finally {
      adapter.mockRestore();
    }
  });
});
