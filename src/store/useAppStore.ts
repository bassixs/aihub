import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  AdapterOutcomeMode,
  AppMode,
  GeneratedAsset,
  GenerationState,
  MediaAttachment,
  ModelTier,
  Project,
  ProjectMessage,
  QuickActionId,
  TopBarSection,
} from '../types/project';
import { AI_MODELS } from '../data/models';
import { runMockGeneration } from '../services/mockGenerationAdapter';

const activeControllers = new Map<string, AbortController>();

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildTitleFromPrompt(prompt: string, fallback = 'Новый проект'): string {
  const clean = prompt.trim().replace(/\s+/g, ' ');
  if (!clean) return fallback;
  return clean.length > 44 ? `${clean.slice(0, 44).trim()}…` : clean;
}

export interface AppStoreState {
  projects: Project[];
  activeProjectId: string | null;
  searchQuery: string;
  activeMode: AppMode;
  topBarOpen: boolean;
  topBarSection: TopBarSection;
  reducedMotion: boolean;
  adapterOutcomeMode: AdapterOutcomeMode;
  stepDelayMs: number;

  setSearchQuery: (q: string) => void;
  setTopBarOpen: (open: boolean) => void;
  setTopBarSection: (section: TopBarSection) => void;
  setActiveMode: (mode: AppMode) => void;
  setReducedMotion: (enabled: boolean) => void;
  setAdapterOutcomeMode: (mode: AdapterOutcomeMode) => void;
  setStepDelayMs: (ms: number) => void;

  createProject: (params: {
    prompt: string;
    attachments?: MediaAttachment[];
    modelId?: string;
    actionTag?: QuickActionId;
    title?: string;
  }) => string;
  openProject: (id: string) => void;
  closeProject: () => void;
  renameProject: (id: string, newTitle: string) => void;
  deleteProject: (id: string) => void;
  setProjectModel: (id: string, modelId: string) => void;
  setProjectTier: (id: string, tier: ModelTier) => void;

  sendMessageInProject: (params: {
    projectId: string;
    prompt: string;
    attachments?: MediaAttachment[];
    forcedOutcome?: AdapterOutcomeMode;
  }) => void;
  cancelGeneration: (projectId: string, assetId: string) => void;
  retryGeneration: (projectId: string, assetId: string, forcedOutcome?: AdapterOutcomeMode) => void;
}

export const useAppStore = create<AppStoreState>()(
  persist(
    (set, get) => ({
      projects: [],
      activeProjectId: null,
      searchQuery: '',
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: false,
      adapterOutcomeMode: 'success',
      stepDelayMs: 420,

      setSearchQuery: searchQuery => set({ searchQuery }),
      setTopBarOpen: topBarOpen => set({ topBarOpen }),
      setTopBarSection: topBarSection => set({ topBarSection, topBarOpen: true }),
      setActiveMode: mode => {
        if (mode === 'one') set({ activeMode: mode });
      },
      setReducedMotion: reducedMotion => set({ reducedMotion }),
      setAdapterOutcomeMode: adapterOutcomeMode => set({ adapterOutcomeMode }),
      setStepDelayMs: stepDelayMs => set({ stepDelayMs }),

      createProject: ({ prompt, attachments = [], modelId = 'aihub-core-1', actionTag, title }) => {
        const id = makeId('prj');
        const now = Date.now();
        const project: Project = {
          id,
          title: title || buildTitleFromPrompt(prompt),
          initialPrompt: prompt.trim(),
          actionTag,
          modelId,
          tier: 'lite',
          messages: [],
          createdAt: now,
          updatedAt: now,
        };

        set(state => ({
          projects: [project, ...state.projects],
          activeProjectId: id,
          topBarOpen: false,
        }));

        if (prompt.trim() || attachments.length > 0) {
          get().sendMessageInProject({ projectId: id, prompt, attachments });
        }

        return id;
      },

      openProject: id => set({ activeProjectId: id, topBarOpen: false }),
      closeProject: () => set({ activeProjectId: null }),

      renameProject: (id, newTitle) => {
        const clean = newTitle.trim();
        if (!clean) return;
        set(state => ({
          projects: state.projects.map(p =>
            p.id === id ? { ...p, title: clean, updatedAt: Date.now() } : p
          ),
        }));
      },

      deleteProject: id => {
        activeControllers.forEach((ctrl, key) => {
          if (key.startsWith(`${id}:`)) {
            ctrl.abort();
            activeControllers.delete(key);
          }
        });
        set(state => ({
          projects: state.projects.filter(p => p.id !== id),
          activeProjectId: state.activeProjectId === id ? null : state.activeProjectId,
        }));
      },

      setProjectModel: (id, modelId) => {
        set(state => ({
          projects: state.projects.map(p =>
            p.id === id ? { ...p, modelId, updatedAt: Date.now() } : p
          ),
        }));
      },

      setProjectTier: (id, tier) => {
        set(state => ({
          projects: state.projects.map(p =>
            p.id === id ? { ...p, tier, updatedAt: Date.now() } : p
          ),
        }));
      },

      sendMessageInProject: ({ projectId, prompt, attachments = [], forcedOutcome }) => {
        const project = get().projects.find(p => p.id === projectId);
        if (!project) return;

        const cleanPrompt = prompt.trim() || 'Сгенерировать сцену по прикреплённым материалам';
        const model = AI_MODELS.find(m => m.id === project.modelId) ?? AI_MODELS[0];
        const now = Date.now();
        const userMsgId = makeId('msg_u');
        const assistantMsgId = makeId('msg_a');
        const assetId = makeId('gen');

        const userMsg: ProjectMessage = {
          id: userMsgId,
          role: 'user',
          text: cleanPrompt,
          attachments: attachments.length > 0 ? attachments : undefined,
          createdAt: now,
        };

        const initialAsset: GeneratedAsset = {
          id: assetId,
          prompt: cleanPrompt,
          modelId: model.id,
          modelName: model.name,
          state: 'processing',
          progress: 12,
          stageLabel: 'Тестовый адаптер: подготовка сцены…',
          isDemoAdapter: true,
          createdAt: now + 1,
        };

        const assistantMsg: ProjectMessage = {
          id: assistantMsgId,
          role: 'assistant',
          text: `Принял задачу. Запускаю тестовый адаптер для модели ${model.name}.`,
          generation: initialAsset,
          createdAt: now + 1,
        };

        set(state => ({
          projects: state.projects.map(p =>
            p.id === projectId
              ? { ...p, messages: [...p.messages, userMsg, assistantMsg], updatedAt: Date.now() }
              : p
          ),
        }));

        const controllerKey = `${projectId}:${assetId}`;
        const controller = new AbortController();
        activeControllers.set(controllerKey, controller);

        const updateAsset = (patch: Partial<GeneratedAsset>, assistantText?: string, coverUrl?: string) => {
          set(state => ({
            projects: state.projects.map(p => {
              if (p.id !== projectId) return p;
              return {
                ...p,
                coverUrl: coverUrl ?? p.coverUrl,
                updatedAt: Date.now(),
                messages: p.messages.map(m => {
                  if (m.id !== assistantMsgId || !m.generation) return m;
                  return {
                    ...m,
                    text: assistantText ?? m.text,
                    generation: { ...m.generation, ...patch },
                  };
                }),
              };
            }),
          }));
        };

        const outcomeMode = forcedOutcome ?? get().adapterOutcomeMode;
        const stepDelayMs = get().stepDelayMs;

        void runMockGeneration({
          prompt: cleanPrompt,
          modelName: model.name,
          outcomeMode,
          signal: controller.signal,
          stepDelayMs,
          onProgress: ({ progress, stageLabel }) => {
            updateAsset({ state: 'processing', progress, stageLabel });
          },
        })
          .then(result => {
            activeControllers.delete(controllerKey);
            updateAsset(
              {
                state: 'success',
                progress: 100,
                stageLabel: 'Готово (тестовый адаптер)',
                imageUrl: result.imageUrl,
              },
              result.assistantSummary,
              result.imageUrl
            );
          })
          .catch((err: unknown) => {
            activeControllers.delete(controllerKey);
            if (err instanceof DOMException && err.name === 'AbortError') {
              updateAsset(
                {
                  state: 'cancelled' as GenerationState,
                  stageLabel: 'Генерация остановлена пользователем',
                },
                'Процесс был остановлен. Вы можете уточнить запрос или запустить повторно.'
              );
              return;
            }
            const message = err instanceof Error ? err.message : 'Ошибка тестового адаптера';
            updateAsset(
              {
                state: 'error',
                stageLabel: 'Тестовый адаптер вернул ошибку',
                errorMessage: message,
              },
              'Во время тестовой генерации возникла ошибка. Попробуйте повторить запуск.'
            );
          });
      },

      cancelGeneration: (projectId, assetId) => {
        const key = `${projectId}:${assetId}`;
        const ctrl = activeControllers.get(key);
        if (ctrl) {
          ctrl.abort();
          activeControllers.delete(key);
        }
        set(state => ({
          projects: state.projects.map(p => {
            if (p.id !== projectId) return p;
            return {
              ...p,
              updatedAt: Date.now(),
              messages: p.messages.map(m => {
                if (m.generation?.id !== assetId || m.generation.state !== 'processing') return m;
                return {
                  ...m,
                  text: 'Процесс был остановлен. Вы можете уточнить запрос или запустить повторно.',
                  generation: {
                    ...m.generation,
                    state: 'cancelled' as GenerationState,
                    stageLabel: 'Генерация остановлена пользователем',
                  },
                };
              }),
            };
          }),
        }));
      },

      retryGeneration: (projectId, assetId, forcedOutcome) => {
        const project = get().projects.find(p => p.id === projectId);
        if (!project) return;
        const msg = project.messages.find(m => m.generation?.id === assetId);
        if (!msg?.generation) return;
        get().sendMessageInProject({
          projectId,
          prompt: msg.generation.prompt,
          forcedOutcome,
        });
      },
    }),
    {
      name: 'aihub_v2_state',
      storage: createJSONStorage(() => localStorage),
      partialize: state => ({
        projects: state.projects,
        activeMode: state.activeMode,
        reducedMotion: state.reducedMotion,
        adapterOutcomeMode: state.adapterOutcomeMode,
      }),
    }
  )
);
