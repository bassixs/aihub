import { create, type StoreApi } from 'zustand';
import {
  AdapterOutcomeMode,
  AppMode,
  GeneratedAsset,
  GenerationState,
  GlowVariant,
  MediaAttachment,
  ModelOption,
  ModelTier,
  Project,
  ProjectDraft,
  ProjectMessage,
  QuickActionId,
  TopBarSection,
} from '../types/project';
import { DEFAULT_MODEL_ID, resolveModel } from '../data/models';
import { runMockGeneration, type RunMockGenerationParams } from '../services/mockGenerationAdapter';
import { collectMediaIds, discardUnreferencedMedia, trackLiveMedia } from '../services/mediaRetention';
import { getSpatialRect, SpatialRect } from '../utils/spatialRegistry';
import { createProjectPersistence } from './projectPersistence';

export interface SpatialOriginInfo {
  source: 'composer' | 'card' | 'none';
  rect: SpatialRect | null;
  borderRadius: number;
  coverUrl?: string;
}

const activeControllers = new Map<string, AbortController>();

interface ModelUnavailable {
  ok: false;
  reason: 'model-unavailable';
  modelId: string;
}

type GenerationLaunch = { ok: true } | ModelUnavailable |
  { ok: false; reason: 'project-not-found' | 'generation-not-found' };

const unavailableModel = (modelId: string): ModelUnavailable => ({ ok: false, reason: 'model-unavailable', modelId });

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildTitleFromPrompt(prompt: string, fallback = 'Новый проект'): string {
  const clean = prompt.trim().replace(/\s+/g, ' ');
  if (!clean) return fallback;
  return clean.length > 44 ? `${clean.slice(0, 44).trim()}…` : clean;
}

/**
 * Нормализует незавершённые генерации при гидратации после перезагрузки страницы (V2-001).
 */
export function normalizeRehydratedProjects(projects: Project[]): Project[] {
  return projects.map(project => {
    let changed = false;
    const messages = project.messages.map(msg => {
      if (msg.generation?.state === 'processing') {
        changed = true;
        return {
          ...msg,
          text: 'Генерация была прервана при перезагрузке страницы. Вы можете повторить запуск с теми же параметрами.',
          generation: {
            ...msg.generation,
            state: 'cancelled' as GenerationState,
            stageLabel: 'Прервано при перезагрузке',
          },
        };
      }
      return msg;
    });
    return changed ? { ...project, messages } : project;
  });
}

export interface AppStoreState {
  projects: Project[];
  activeProjectId: string | null;
  overlayOrigin: SpatialOriginInfo | null;
  hiddenCardProjectId: string | null;
  composerMorphed: boolean;
  draftsByProjectId: Record<string, ProjectDraft>;
  composerAttachments: MediaAttachment[];
  searchQuery: string;
  activeMode: AppMode;
  topBarOpen: boolean;
  topBarSection: TopBarSection;
  reducedMotion: boolean;
  glowVariant: GlowVariant;
  adapterOutcomeMode: AdapterOutcomeMode;
  stepDelayMs: number;
  storageWarning: string | null;
  storageStatus: 'loading' | 'ready' | 'error';

  setSearchQuery: (q: string) => void;
  setTopBarOpen: (open: boolean) => void;
  setTopBarSection: (section: TopBarSection) => void;
  setActiveMode: (mode: AppMode) => void;
  setReducedMotion: (enabled: boolean) => void;
  setGlowVariant: (variant: GlowVariant) => void;
  setAdapterOutcomeMode: (mode: AdapterOutcomeMode) => void;
  setStepDelayMs: (ms: number) => void;
  dismissStorageWarning: () => void;
  loadProjects: () => Promise<void>;
  setComposerAttachments: (attachments: MediaAttachment[]) => void;

  setProjectDraft: (projectId: string, draft: ProjectDraft) => void;
  clearProjectDraft: (projectId: string) => void;

  createProject: (params: {
    prompt: string;
    attachments?: MediaAttachment[];
    modelId?: string;
    actionTag?: QuickActionId;
    title?: string;
  }) => string | ModelUnavailable;
  openProject: (id: string) => void;
  closeProject: () => void;
  clearSpatialTransition: () => void;
  renameProject: (id: string, newTitle: string) => void;
  deleteProject: (id: string) => void;
  setProjectModel: (id: string, modelId: string) => void;
  setProjectTier: (id: string, tier: ModelTier) => void;

  sendMessageInProject: (params: {
    projectId: string;
    prompt: string;
    attachments?: MediaAttachment[];
    modelIdOverride?: string;
    forcedOutcome?: AdapterOutcomeMode;
  }) => GenerationLaunch;
  cancelGeneration: (projectId: string, assetId: string) => void;
  retryGeneration: (projectId: string, assetId: string, forcedOutcome?: AdapterOutcomeMode) => GenerationLaunch;
}

export function createAppStore(browserLifecycle = false) {
  const track = trackLiveMedia();
  let deletedIds: ReadonlySet<string> = new Set();
  const syncMedia = (state: AppStoreState) => track([
    ...state.composerAttachments.filter(attachment => attachment.hasBlob).map(attachment => attachment.id),
    ...state.projects.filter(project => !deletedIds.has(project.id))
      .flatMap(project => collectMediaIds(project, state.draftsByProjectId[project.id])),
  ]);
  const store = create<AppStoreState>()((set, get) => {
    const setStorageWarning = (storageWarning: string | null) => {
      if (get().storageWarning !== storageWarning) set({ storageWarning });
    };

    const persistence = createProjectPersistence(setStorageWarning, (id, record) => {
      set(state => {
        const draftsByProjectId = { ...state.draftsByProjectId };
        if (record?.draft) draftsByProjectId[id] = record.draft;
        else delete draftsByProjectId[id];
        return {
          projects: state.projects.flatMap(project => project.id !== id ? [project] : record ? [record.project] : []),
          draftsByProjectId,
          activeProjectId: !record && state.activeProjectId === id ? null : state.activeProjectId,
          overlayOrigin: !record && state.hiddenCardProjectId === id ? null : state.overlayOrigin,
          hiddenCardProjectId: !record && state.hiddenCardProjectId === id ? null : state.hiddenCardProjectId,
          composerMorphed: !record && state.hiddenCardProjectId === id ? false : state.composerMorphed,
        };
      });
    }, browserLifecycle, ids => {
      deletedIds = ids;
      if (browserLifecycle) syncMedia(get());
    });
    if (browserLifecycle) window.addEventListener('focus', persistence.resolvePending);
    let loading: Promise<void> | undefined;
    function loadProjects(): Promise<void> {
      if (get().storageStatus === 'ready') return Promise.resolve();
      if (!loading) {
        set({ storageStatus: 'loading', storageWarning: null });
        loading = persistence.load(saved => {
          const current = get();
          set({
            projects: normalizeRehydratedProjects(saved.projects),
            draftsByProjectId: saved.draftsByProjectId,
            activeMode: saved.activeMode ?? current.activeMode,
            reducedMotion: saved.reducedMotion ?? current.reducedMotion,
            glowVariant: saved.glowVariant ?? current.glowVariant,
            adapterOutcomeMode: saved.adapterOutcomeMode ?? current.adapterOutcomeMode,
            storageStatus: 'ready',
          });
        }).then(success => {
          if (!success) set({ storageStatus: 'error' });
        }).finally(() => { loading = undefined; });
      }
      return loading;
    }

    const createAppState = (set: StoreApi<AppStoreState>['setState']): AppStoreState => {
      function startGeneration(
        projectId: string, model: ModelOption, prompt: string, attachments: MediaAttachment[],
        forcedOutcome?: AdapterOutcomeMode
      ): GenerationLaunch {
        const now = Date.now();
        const userMsgId = makeId('msg_u');
        const assistantMsgId = makeId('msg_a');
        const assetId = makeId('gen');

        const userMsg: ProjectMessage = {
          id: userMsgId,
          role: 'user',
          text: prompt,
          attachments: attachments.length > 0 ? attachments : undefined,
          createdAt: now,
        };

        const initialAsset: GeneratedAsset = {
          id: assetId,
          prompt,
          modelId: model.id,
          modelName: model.name,
          state: 'processing',
          stageLabel: 'Тестовый адаптер: подготовка сцены…',
          sourceAttachments: attachments.length > 0 ? attachments : undefined,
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

        const updateAsset = (
          patch: Partial<GeneratedAsset>,
          assistantText?: string,
          coverUrl?: string
        ) => {
          set(state => ({
            projects: state.projects.map(p => {
              if (p.id !== projectId || !p.messages.some(message => message.id === assistantMsgId)) return p;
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

        const request: RunMockGenerationParams = {
          prompt,
          modelId: model.id,
          modelName: model.name,
          attachments,
          outcomeMode,
          signal: controller.signal,
          stepDelayMs,
          onProgress: ({ stageLabel }) => {
            updateAsset({ state: 'processing', stageLabel });
          },
        };

        void runMockGeneration(request)
          .then(result => {
            activeControllers.delete(controllerKey);
            updateAsset(
              {
                state: 'success',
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
        return { ok: true };
      }

      return {
        projects: [],
        activeProjectId: null,
        overlayOrigin: null,
        hiddenCardProjectId: null,
        composerMorphed: false,
        draftsByProjectId: {},
        composerAttachments: [],
        searchQuery: '',
        activeMode: 'one',
        topBarOpen: false,
        topBarSection: 'modes',
        reducedMotion: false,
        glowVariant: 'plumar',
        adapterOutcomeMode: 'success',
        stepDelayMs: 460,
        storageWarning: null,
        storageStatus: 'loading',

        setSearchQuery: searchQuery => set({ searchQuery }),
        setTopBarOpen: topBarOpen => set({ topBarOpen }),
        setTopBarSection: topBarSection => set({ topBarSection, topBarOpen: true }),
        setActiveMode: mode => {
          if (mode === 'one') set({ activeMode: mode });
        },
        setReducedMotion: reducedMotion => set({ reducedMotion }),
        setGlowVariant: glowVariant => set({ glowVariant }),
        setAdapterOutcomeMode: adapterOutcomeMode => set({ adapterOutcomeMode }),
        setStepDelayMs: stepDelayMs => set({ stepDelayMs }),
        dismissStorageWarning: () => setStorageWarning(null),
        loadProjects,
        setComposerAttachments: composerAttachments => {
          const retained = new Set(composerAttachments.map(item => item.id));
          const removed = get().composerAttachments.filter(item => item.hasBlob && !retained.has(item.id));
          set({ composerAttachments });
          void discardUnreferencedMedia(removed.map(item => item.id));
        },

        setProjectDraft: (projectId, draft) =>
          set(state => ({
            draftsByProjectId: {
              ...state.draftsByProjectId,
              [projectId]: draft,
            },
          })),

        clearProjectDraft: projectId =>
          set(state => {
            if (!state.draftsByProjectId[projectId]) return state;
            const next = { ...state.draftsByProjectId };
            delete next[projectId];
            return { draftsByProjectId: next };
          }),

        createProject: ({ prompt, attachments = [], modelId = DEFAULT_MODEL_ID, actionTag, title }) => {
          const model = resolveModel(modelId);
          if (!model) return unavailableModel(modelId);
          const id = makeId('prj');
          const now = Date.now();
          const project: Project = {
            id,
            title: title || buildTitleFromPrompt(prompt),
            initialPrompt: prompt.trim(),
            actionTag,
            modelId: model.id,
            tier: 'lite',
            messages: [],
            createdAt: now,
            updatedAt: now,
          };

          const rect = getSpatialRect('composer');
          set(state => ({
            projects: [project, ...state.projects],
            activeProjectId: id,
            topBarOpen: false,
            overlayOrigin: { source: 'composer', rect, borderRadius: 28 },
            hiddenCardProjectId: id,
            composerMorphed: Boolean(rect),
          }));

          if (prompt.trim() || attachments.length > 0) {
            get().sendMessageInProject({ projectId: id, prompt, attachments });
          }

          return id;
        },

        openProject: id => {
          const target = get().projects.find(p => p.id === id);
          const rect = getSpatialRect(`project-card-${id}`);
          set({
            activeProjectId: id,
            topBarOpen: false,
            overlayOrigin: {
              source: 'card',
              rect,
              borderRadius: 20,
              coverUrl: target?.coverUrl,
            },
            hiddenCardProjectId: id,
            composerMorphed: false,
          });
        },

        closeProject: () => set({ activeProjectId: null }),

        clearSpatialTransition: () =>
          set({
            overlayOrigin: null,
            hiddenCardProjectId: null,
            composerMorphed: false,
          }),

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

          set(state => {
            const nextDrafts = { ...state.draftsByProjectId };
            delete nextDrafts[id];
            return {
              projects: state.projects.filter(p => p.id !== id),
              draftsByProjectId: nextDrafts,
              activeProjectId: state.activeProjectId === id ? null : state.activeProjectId,
              overlayOrigin: state.hiddenCardProjectId === id ? null : state.overlayOrigin,
              hiddenCardProjectId: state.hiddenCardProjectId === id ? null : state.hiddenCardProjectId,
              composerMorphed: state.hiddenCardProjectId === id ? false : state.composerMorphed,
            };
          });
        },

        setProjectModel: (id, modelId) => {
          const model = resolveModel(modelId);
          if (!model) return;
          set(state => ({
            projects: state.projects.map(p =>
              p.id === id ? { ...p, modelId: model.id, updatedAt: Date.now() } : p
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

        sendMessageInProject: ({ projectId, prompt, attachments = [], modelIdOverride, forcedOutcome }) => {
          const project = get().projects.find(p => p.id === projectId);
          if (!project) return { ok: false, reason: 'project-not-found' };

          const modelId = modelIdOverride === undefined ? project.modelId : modelIdOverride;
          const model = resolveModel(modelId);
          if (!model) return unavailableModel(modelId);
          const cleanPrompt = prompt.trim() || 'Сгенерировать сцену по прикреплённым материалам';
          return startGeneration(projectId, model, cleanPrompt, attachments, forcedOutcome);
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
          if (!project) return { ok: false, reason: 'project-not-found' };
          const asset = project.messages.find(m => m.generation?.id === assetId)?.generation;
          if (!asset) return { ok: false, reason: 'generation-not-found' };

          const model = resolveModel(asset.modelId);
          if (!model) return unavailableModel(asset.modelId);
          return startGeneration(projectId, model, asset.prompt, asset.sourceAttachments ?? [], forcedOutcome);
        },
      };
    };

    return createAppState(patch => {
      const before = get();
      set(patch);
      persistence.save(before, get());
    });
  });
  if (browserLifecycle) {
    syncMedia(store.getState());
    store.subscribe((state, previous) => {
      if (state.projects !== previous.projects || state.draftsByProjectId !== previous.draftsByProjectId ||
          state.composerAttachments !== previous.composerAttachments) syncMedia(state);
    });
  }
  return store;
}

export const useAppStore = createAppStore(true);
