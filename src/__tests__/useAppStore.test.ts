import { createAppStore, normalizeRehydratedProjects } from '../store/useAppStore';
import { Project } from '../types/project';

describe('useAppStore & Storage Regression Tests', () => {
  let useAppStore: ReturnType<typeof createAppStore>;

  beforeEach(() => {
    localStorage.clear();
    let tail: Promise<unknown> = Promise.resolve();
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request: (_name: string, callback: () => unknown) => {
        const request = tail.then(callback);
        tail = request.catch(() => {});
        return request;
      } },
    });
    useAppStore = createAppStore();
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
    const id1 = useAppStore.getState().createProject({ prompt: 'Проект 1' });
    const id2 = useAppStore.getState().createProject({ prompt: 'Проект 2' });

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
    const id = useAppStore.getState().createProject({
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

  it.each([
    ['QuotaExceededError', 'Превышен лимит'],
    ['SecurityError', 'доступ к хранилищу ограничен'],
  ])('NOVA-016-101: keeps project updates in memory and resumes saving after %s', async (errorName, warning) => {
    const key = 'aihub_v2_state';
    const id = useAppStore.getState().createProject({ prompt: '', title: 'Сохранённый проект' });
    const lastSaved = await vi.waitFor(() => {
      const value = localStorage.getItem(key);
      expect(value).toContain(id);
      return value;
    });
    const setItem = Storage.prototype.setItem;
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage write failed', errorName);
    });

    try {
      useAppStore.getState().renameProject(id, 'Изменено в памяти');
      await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
      expect(useAppStore.getState().storageWarning).toContain(warning);
      expect(useAppStore.getState().projects[0].title).toBe('Изменено в памяти');
      expect(localStorage.getItem(key)).toBe(lastSaved);

      useAppStore.getState().dismissStorageWarning();
      expect(useAppStore.getState().storageWarning).toBeNull();
      expect(write).toHaveBeenCalledTimes(1);

      useAppStore.getState().setProjectDraft(id, { text: 'Новый черновик', attachments: [] });
      await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
      expect(useAppStore.getState().storageWarning).toContain(warning);

      write.mockImplementation(setItem);
      useAppStore.getState().renameProject(id, 'Сохранено после восстановления');
      await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(3));
      const saved = JSON.parse(localStorage.getItem(key)!);
      expect(saved.state.projects[0]).toMatchObject({ id, title: 'Сохранено после восстановления' });
      expect(saved.state.draftsByProjectId[id].text).toBe('Новый черновик');
      expect(saved.state).not.toHaveProperty('storageWarning');

      useAppStore.getState().dismissStorageWarning();
      const reloaded = createAppStore();
      expect(write).toHaveBeenCalledTimes(3);
      expect(reloaded.getState().projects).toEqual(saved.state.projects);
      expect(reloaded.getState().draftsByProjectId).toEqual(saved.state.draftsByProjectId);
      expect(reloaded.getState().storageWarning).toBeNull();
    } finally {
      write.mockRestore();
    }
  });

  it('NOVA-016-101: warns about malformed saved data without attempting to overwrite it', async () => {
    const key = 'aihub_v2_state';
    const malformed = '{"state":';
    localStorage.setItem(key, malformed);
    const write = vi.spyOn(Storage.prototype, 'setItem');

    try {
      const reloaded = createAppStore();
      expect(reloaded.getState().storageWarning).toContain('Не удалось прочитать');
      expect(write).not.toHaveBeenCalled();
      expect(localStorage.getItem(key)).toBe(malformed);
    } finally {
      write.mockRestore();
    }
  });

  it('NOVA-016-102: does not persist a delayed full view or resurrect a deleted project', async () => {
    const key = 'aihub_v2_state';
    const kept = useAppStore.getState().createProject({ prompt: '', title: 'Останется' });
    const deleted = useAppStore.getState().createProject({ prompt: '', title: 'Будет удалён' });
    await navigator.locks.request(key, () => {});
    const stale = createAppStore();
    const old = stale.getState();

    useAppStore.getState().renameProject(kept, 'Свежая правка');
    useAppStore.getState().deleteProject(deleted);
    await navigator.locks.request(key, () => {});
    const current = localStorage.getItem(key);
    expect(current).toContain('Свежая правка');
    expect(JSON.parse(current!).state.projects.map((project: Project) => project.id)).toEqual([kept]);

    stale.setState({ projects: old.projects.slice(), draftsByProjectId: { ...old.draftsByProjectId } });
    stale.getState().setTopBarOpen(true);
    stale.getState().renameProject(deleted, 'Запоздалая правка');
    await vi.waitFor(() => expect(stale.getState().storageWarning).toContain('Проект удалён'));
    expect(localStorage.getItem(key)).toBe(current);
  });

  it('NOVA-016-102: asks again when the version approved in the conflict dialog is superseded', async () => {
    const key = 'aihub_v2_state';
    const id = useAppStore.getState().createProject({ prompt: '', title: 'Исходный проект' });
    await navigator.locks.request(key, () => {});
    const stale = createAppStore();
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
      expect(createAppStore().getState().projects[0].title).toBe('Более новая правка');
    } finally {
      prompt.mockRestore();
    }
  });

  it('NOVA-016-102: keeps a draft in memory when media verification fails', async () => {
    const key = 'aihub_v2_state';
    const id = useAppStore.getState().createProject({ prompt: '', title: 'Есть сохранённая версия' });
    await navigator.locks.request(key, () => {});
    const before = localStorage.getItem(key);
    const draft = { text: 'Не терять ввод', attachments: [
      { id: 'missing', name: 'missing.png', size: 1, mimeType: 'image/png', kind: 'image' as const, hasBlob: true },
    ] };
    useAppStore.getState().setProjectDraft(id, draft);
    await vi.waitFor(() => expect(useAppStore.getState().storageWarning).toContain('IndexedDB недоступна'));
    expect(useAppStore.getState().draftsByProjectId[id]).toEqual(draft);
    expect(localStorage.getItem(key)).toBe(before);

    useAppStore.getState().setProjectDraft(id, { ...draft, attachments: [] });
    await vi.waitFor(() => expect(createAppStore().getState().draftsByProjectId[id]?.text).toBe(draft.text));
    expect(createAppStore().getState().draftsByProjectId[id]?.attachments).toEqual([]);
  });
});
