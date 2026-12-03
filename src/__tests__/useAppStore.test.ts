import { useAppStore } from '../store/useAppStore';

describe('useAppStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      projects: [],
      activeProjectId: null,
      searchQuery: '',
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: false,
      adapterOutcomeMode: 'success',
      stepDelayMs: 10,
    });
  });

  it('creates, renames, closes, opens and deletes a project with localStorage persistence', async () => {
    const id = useAppStore.getState().createProject({ prompt: 'Ролик про космос' });
    expect(useAppStore.getState().projects).toHaveLength(1);
    expect(useAppStore.getState().activeProjectId).toBe(id);

    useAppStore.getState().renameProject(id, 'Космический тизер');
    expect(useAppStore.getState().projects[0].title).toBe('Космический тизер');

    useAppStore.getState().closeProject();
    expect(useAppStore.getState().activeProjectId).toBeNull();

    useAppStore.getState().openProject(id);
    expect(useAppStore.getState().activeProjectId).toBe(id);

    // Проверка сохранения в localStorage
    const persisted = localStorage.getItem('aihub_v2_state');
    expect(persisted).toContain('Космический тизер');

    useAppStore.getState().deleteProject(id);
    expect(useAppStore.getState().projects).toHaveLength(0);
    expect(useAppStore.getState().activeProjectId).toBeNull();
  });

  it('supports cancelling an active generation', () => {
    useAppStore.getState().setStepDelayMs(80);
    const id = useAppStore.getState().createProject({ prompt: 'Отмена теста' });
    const project = useAppStore.getState().projects.find(p => p.id === id);
    const assetId = project?.messages.find(m => m.generation)?.generation?.id;
    expect(assetId).toBeTruthy();

    useAppStore.getState().cancelGeneration(id, assetId!);
    const updated = useAppStore.getState().projects.find(p => p.id === id);
    const updatedAsset = updated?.messages.find(m => m.generation)?.generation;
    expect(updatedAsset?.state).toBe('cancelled');
  });
});
