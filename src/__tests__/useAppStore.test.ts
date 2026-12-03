import { normalizeRehydratedProjects, useAppStore } from '../store/useAppStore';
import { registerStorageErrorHandler, safeLocalStorage } from '../store/safeStorage';
import { clearAllMediaBlobs, getMediaBlob, saveMediaBlob } from '../services/mediaStorage';
import { Project } from '../types/project';

describe('useAppStore & Storage Regression Tests', () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearAllMediaBlobs();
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
        modelId: 'aihub-core-1',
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
              modelId: 'aihub-core-1',
              modelName: 'AIHub Core 1.0',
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

  it('V2-003: stores media blobs outside localStorage and cleans up on deleteProject', async () => {
    const blob = new Blob(['image-bytes'], { type: 'image/png' });
    await saveMediaBlob('att_blob_1', blob);
    expect(await getMediaBlob('att_blob_1')).not.toBeNull();

    const id = useAppStore.getState().createProject({
      prompt: 'Проект с файлом',
      attachments: [
        { id: 'att_blob_1', name: 'pic.png', size: 11, mimeType: 'image/png', kind: 'image', hasBlob: true },
      ],
    });

    const persisted = localStorage.getItem('aihub_v2_state') ?? '';
    expect(persisted).not.toContain('data:image/');

    useAppStore.getState().deleteProject(id);
    expect(await getMediaBlob('att_blob_1')).toBeNull();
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

  it('V2-006: safeLocalStorage catches QuotaExceededError and triggers storageWarning handler', () => {
    let captured = '';
    registerStorageErrorHandler(msg => {
      captured = msg;
    });

    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    safeLocalStorage.setItem('aihub_v2_state', '{"test":1}');
    expect(captured).toContain('Превышен лимит');
    spy.mockRestore();
    registerStorageErrorHandler(null);
  });
});
