import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUp,
  Brain,
  ChevronDown,
  FlaskConical,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { resolveModel } from '../../data/models';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useAppStore } from '../../store/useAppStore';
import { LuminousState, ProjectMessage } from '../../types/project';
import {
  filesToAttachments,
  getSpeechRecognitionCtor,
  SpeechRecognitionLike,
} from '../../utils/fileAttachments';
import {
  MAC_EASE,
  MAC_SPRING_PRESS,
  MAC_SPRING_SPATIAL_WINDOW,
  macTransition,
  useReducedDialogMotion,
} from '../../utils/motion';
import { getSpatialRect, SpatialRect } from '../../utils/spatialRegistry';
import { AttachmentChip } from '../AttachmentChip/AttachmentChip';
import { CapabilitiesPopover } from '../CapabilitiesPopover/CapabilitiesPopover';
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';
import { GenerationResultCard } from './GenerationResultCard';

const EMPTY_DRAFT = { text: '', attachments: [] };

function computeWindowRect(): SpatialRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const isMobile = vw <= 720;
  const padX = isMobile ? 8 : 24;
  const topPad = isMobile ? 46 : 58;
  const bottomPad = isMobile ? 8 : 26;

  const width = isMobile ? Math.max(260, vw - 16) : Math.min(1060, vw - padX * 2);
  const height = isMobile
    ? Math.max(320, vh - topPad - bottomPad)
    : Math.min(760, vh - topPad - bottomPad);
  const left = Math.round((vw - width) / 2);
  const top = Math.round(topPad + Math.max(0, (vh - topPad - bottomPad - height) / 2));

  return { left, top, width, height };
}

type FlipTransformPose = {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
};

const OPEN_POSE: FlipTransformPose = { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 };

function computeFlipDelta(fromRect: SpatialRect, toRect: SpatialRect, opacity = 1): FlipTransformPose {
  const fromCx = fromRect.left + fromRect.width / 2;
  const fromCy = fromRect.top + fromRect.height / 2;
  const toCx = toRect.left + toRect.width / 2;
  const toCy = toRect.top + toRect.height / 2;
  return {
    x: fromCx - toCx,
    y: fromCy - toCy,
    scaleX: Math.max(0.08, fromRect.width / Math.max(1, toRect.width)),
    scaleY: Math.max(0.08, fromRect.height / Math.max(1, toRect.height)),
    opacity,
  };
}

type ModelError = { projectId: string; modelId: string; assetId?: string };

interface HistoryProps {
  projectId: string;
  messages: ProjectMessage[];
  reducedMotion: boolean;
  isTransitioning: boolean;
  modelError: ModelError | null;
  handleRetry: (assetId: string) => void;
  cancelGeneration: (projectId: string, assetId: string) => void;
}

const MessageRow = React.memo(function MessageRow({
  projectId, msg, reducedMotion, isTransitioning, modelError, handleRetry, cancelGeneration,
}: Omit<HistoryProps, 'messages'> & { msg: ProjectMessage }) {
  return (
    <div
      data-enter={reducedMotion ? undefined : true}
      className={`chat-row ${msg.role === 'user' ? 'chat-row--user' : 'chat-row--assistant'}`}
    >
      <span className="chat-author">{msg.role === 'user' ? 'Вы' : 'Nova One'}</span>

      {msg.role === 'user' ? (
        <div className="chat-bubble-user">
          <div>{msg.text}</div>
          {msg.attachments && msg.attachments.length > 0 && (
            <div className="chat-attachments">
              {msg.attachments.map(att => (
                <AttachmentChip key={att.id} attachment={att} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="chat-bubble-assistant">{msg.text}</div>
          {msg.generation && (
            <GenerationResultCard
              asset={msg.generation}
              paused={isTransitioning}
              onCancel={() => cancelGeneration(projectId, msg.generation!.id)}
              onRetry={() => handleRetry(msg.generation!.id)}
            />
          )}
          {modelError?.projectId === projectId && modelError.assetId && modelError.assetId === msg.generation?.id && (
            <p role="alert" className="chat-bubble-assistant">
              Повтор недоступен. Исходная модель «{modelError.modelId}» отсутствует в каталоге.
            </p>
          )}
        </>
      )}
    </div>
  );
});

const MessageHistory = React.memo(function MessageHistory({ messages, ...props }: HistoryProps) {
  return (
    <>
      {messages.map(msg => (
        <MessageRow key={msg.id} {...props} msg={msg}
          isTransitioning={Boolean(msg.generation) && props.isTransitioning}
          modelError={props.modelError?.assetId === msg.generation?.id ? props.modelError : null}
        />
      ))}
    </>
  );
});

export const ProjectOverlay: React.FC = () => {
  const activeProjectId = useAppStore(s => s.activeProjectId);
  const overlayOrigin = useAppStore(s => s.overlayOrigin);
  const adapterOutcomeMode = useAppStore(s => s.adapterOutcomeMode);
  const reducedMotion = useReducedDialogMotion();

  const closeProject = useAppStore(s => s.closeProject);
  const clearSpatialTransition = useAppStore(s => s.clearSpatialTransition);
  const renameProject = useAppStore(s => s.renameProject);
  const deleteProject = useAppStore(s => s.deleteProject);
  const setProjectModel = useAppStore(s => s.setProjectModel);
  const setProjectTier = useAppStore(s => s.setProjectTier);
  const setAdapterOutcomeMode = useAppStore(s => s.setAdapterOutcomeMode);
  const setProjectDraft = useAppStore(s => s.setProjectDraft);
  const clearProjectDraft = useAppStore(s => s.clearProjectDraft);
  const sendMessageInProject = useAppStore(s => s.sendMessageInProject);
  const cancelGeneration = useAppStore(s => s.cancelGeneration);
  const retryGeneration = useAppStore(s => s.retryGeneration);

  const [renderedProjectId, setRenderedProjectId] = useState<string | null>(activeProjectId);
  const [isTransitioning, setIsTransitioning] = useState(Boolean(activeProjectId));
  const [windowRect, setWindowRect] = useState<SpatialRect>(() => computeWindowRect());
  const [closeTransform, setCloseTransform] = useState<FlipTransformPose | null>(null);
  const [closeUseCardVeil, setCloseUseCardVeil] = useState(false);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [voiceHint, setVoiceHint] = useState('');
  const [attachmentNotice, setAttachmentNotice] = useState<{ projectId: string; text: string } | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [modelError, setModelError] = useState<ModelError | null>(null);

  const overlayRef = useRef<HTMLDivElement>(null);
  const modelBtnRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const closeFallbackTimerRef = useRef<number | null>(null);
  const closingPoseRef = useRef<FlipTransformPose | null>(null);
  const isClosing = Boolean(!activeProjectId && renderedProjectId);

  const renderedProjectExists = useAppStore(s => Boolean(renderedProjectId && s.projects.some(p => p.id === renderedProjectId)));

  const clearClose = useCallback(() => {
    closingPoseRef.current = null;
    if (closeFallbackTimerRef.current !== null) {
      window.clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }
  }, []);

  const finishCloseTransition = useCallback((pose: FlipTransformPose | null) => {
    // Both Motion and the fallback can complete after another project has opened.
    if (closingPoseRef.current !== pose || useAppStore.getState().activeProjectId) return;
    clearClose();
    setIsTransitioning(false);
    setCloseTransform(null);
    setCloseUseCardVeil(false);
    setRenderedProjectId(null);
    clearSpatialTransition();
  }, [clearClose, clearSpatialTransition]);

  // Жизненный цикл открытия/закрытия без зависимости от обновлений сообщений внутри проекта
  useLayoutEffect(() => {
    if (activeProjectId) {
      clearClose();
      setWindowRect(computeWindowRect());
      setRenderedProjectId(activeProjectId);
      if (reducedMotion) setIsTransitioning(false);
      else if (activeProjectId !== renderedProjectId) setIsTransitioning(true);
      setCloseTransform(null);
      setCloseUseCardVeil(false);
      return;
    }

    if (!renderedProjectId) return;

    if (!renderedProjectExists || reducedMotion) {
      finishCloseTransition(closingPoseRef.current);
      return;
    }

    const curWindowRect = computeWindowRect();
    setWindowRect(curWindowRect);
    const cardRect = getSpatialRect(`project-card-${renderedProjectId}`);
    const pose = cardRect
      ? computeFlipDelta(cardRect, curWindowRect, 0.94)
      : { x: 0, y: 34, scaleX: 0.88, scaleY: 0.88, opacity: 0 };
    closingPoseRef.current = pose;
    setCloseTransform(pose);
    setCloseUseCardVeil(Boolean(cardRect));

    setPopoverOpen(false);
    setConfirmDeleteOpen(false);
    setIsTransitioning(true);

    closeFallbackTimerRef.current = window.setTimeout(() => {
      finishCloseTransition(pose);
    }, 680);
    return clearClose;
  }, [activeProjectId, renderedProjectId, renderedProjectExists, reducedMotion, clearClose, finishCloseTransition]);

  useEffect(() => {
    const onResize = () => setWindowRect(computeWindowRect());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const projectId = activeProjectId ?? renderedProjectId;
  const project = useAppStore(s => s.projects.find(p => p.id === projectId));
  const isOpenActive = Boolean(project && activeProjectId);
  const draft = useAppStore(s => projectId ? s.draftsByProjectId[projectId] ?? EMPTY_DRAFT : EMPTY_DRAFT);

  useFocusTrap(overlayRef, isOpenActive, {
    layer: 'project',
    identity: activeProjectId,
    onEscape: () => {
      if (isEditingTitle) setIsEditingTitle(false);
      else closeProject();
    },
    returnFocus: opener => {
      const home = document.querySelector<HTMLElement>('[data-testid="home-prompt-input"]');
      if (!useAppStore.getState().projects.some(item => item.id === activeProjectId)) return home;
      if (overlayOrigin?.source === 'composer' && (!opener || opener === document.body)) return home;
      if (opener?.matches('[data-testid="home-submit-btn"]:disabled')) return home;
      if (opener && opener !== document.body && !opener.closest('[role="dialog"]')) return opener;
      const card = [...document.querySelectorAll<HTMLElement>('[data-testid^="project-card-"]')]
        .find(element => element.dataset.testid === `project-card-${activeProjectId}`);
      return card?.querySelector<HTMLElement>('[data-testid="project-open-btn"]') ?? home;
    },
  });

  const initialScroll = useRef(false);
  // Open at the latest exchange. New messages still scroll smoothly.
  useLayoutEffect(() => {
    const el = workspaceRef.current;
    if (el && project?.id) {
      el.scrollTop = el.scrollHeight;
      initialScroll.current = true;
    }
  }, [project?.id]);

  const scrollToBottom = useCallback(() => {
    const el = workspaceRef.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [reducedMotion]);

  const resizeTextarea = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta || window.CSS?.supports?.('field-sizing', 'content')) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(136, Math.max(24, ta.scrollHeight))}px`;
  }, []);

  useEffect(() => {
    setPopoverOpen(false);
    setConfirmDeleteOpen(false);
    setIsEditingTitle(false);
    setVoiceHint('');
  }, [project?.id]);

  useEffect(() => {
    resizeTextarea();
  }, [draft.text, project?.id, resizeTextarea]);

  const lastGenState = project?.messages[project.messages.length - 1]?.generation?.state;

  useEffect(() => {
    if (!project || isClosing) return;
    if (initialScroll.current) {
      initialScroll.current = false;
      return;
    }
    const raf = requestAnimationFrame(scrollToBottom);
    return () => cancelAnimationFrame(raf);
  }, [project?.id, project?.messages.length, lastGenState, isClosing, scrollToBottom]);

  useEffect(() => {
    return () => recognitionRef.current?.stop();
  }, []);

  const handleRetry = useCallback((assetId: string) => {
    if (!projectId) return;
    const result = retryGeneration(projectId, assetId);
    setModelError(!result.ok && result.reason === 'model-unavailable'
      ? { projectId, assetId, modelId: result.modelId }
      : null);
  }, [projectId, retryGeneration]);

  if (!project) {
    return null;
  }

  const currentModel = resolveModel(project.modelId);
  const hasProcessing = project.messages.some(m => m.generation?.state === 'processing');
  const overlayGlowState: LuminousState = hasProcessing
    ? 'processing'
    : isFocused
      ? 'focus'
      : 'idle';

  const commitTitle = () => {
    if (titleDraft.trim()) {
      renameProject(project.id, titleDraft);
    }
    setIsEditingTitle(false);
  };

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.text.trim() && draft.attachments.length === 0) return;

    const result = sendMessageInProject({
      projectId: project.id,
      prompt: draft.text.trim() || 'Прикреплённые материалы для обработки',
      attachments: draft.attachments,
    });
    if (!result.ok) {
      if (result.reason === 'model-unavailable') setModelError({ projectId: project.id, modelId: result.modelId });
      return;
    }
    setModelError(null);
    clearProjectDraft(project.id);
    setAttachmentNotice(null);
    setVoiceHint('');
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const current = () => {
      const state = useAppStore.getState();
      if (state.projects.some(item => item.id === project.id)) {
        return state.draftsByProjectId[project.id]?.attachments ?? [];
      }
    };
    const text = await filesToAttachments(fileList, project.id, current, next => {
      const latest = useAppStore.getState().draftsByProjectId[project.id] ?? EMPTY_DRAFT;
      setProjectDraft(project.id, {
        text: latest.text,
        attachments: [...latest.attachments, ...next],
      });
    });
    setAttachmentNotice({ projectId: project.id, text });
  };

  const handleVoiceToggle = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      setVoiceHint('Голосовой ввод недоступен в этом браузере');
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = 'ru-RU';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = ev => {
        const text = ev.results?.[0]?.[0]?.transcript;
        if (text) {
          const prev = useAppStore.getState().draftsByProjectId[project.id] ?? EMPTY_DRAFT;
          setProjectDraft(project.id, {
            ...prev,
            text: prev.text.trim() ? `${prev.text.trim()} ${text}` : text,
          });
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        setVoiceHint('Ошибка доступа к микрофону');
      };
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
      setVoiceHint('Слушаю…');
    } catch {
      setIsListening(false);
      setVoiceHint('Голосовой ввод недоступен');
    }
  };

  const canSend = draft.text.trim().length > 0 || draft.attachments.length > 0;
  const originRect = overlayOrigin?.rect;

  // Настоящий FLIP: анимируем ТОЛЬКО compositor transform (x, y, scaleX, scaleY) и opacity при постоянном width/height
  const initialFlip: FlipTransformPose =
    reducedMotion || !originRect
      ? {
          x: 0,
          y: reducedMotion ? 0 : 14,
          scaleX: reducedMotion ? 1 : 0.94,
          scaleY: reducedMotion ? 1 : 0.94,
          opacity: reducedMotion ? 1 : 0,
        }
      : computeFlipDelta(originRect, windowRect, 1);

  const animateFlip = isClosing && closeTransform ? closeTransform : OPEN_POSE;
  const cardCoverUrl = overlayOrigin?.coverUrl ?? project.coverUrl;
  const showCardVeil = isClosing ? closeUseCardVeil : overlayOrigin?.source === 'card' && Boolean(originRect);

  return (
    <div
      className={`project-overlay-layer ${isClosing ? 'project-overlay-layer--closing' : ''}`}
      inert={isClosing}
      data-testid="project-overlay-backdrop"
    >
      <motion.div
        className="project-overlay-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: isClosing ? 0 : 1 }}
        transition={macTransition(reducedMotion, { duration: 0.28, ease: MAC_EASE })}
        onClick={() => {
          if (isOpenActive) closeProject();
        }}
      />

      <motion.div
        key={project.id}
        ref={overlayRef}
        className={`project-overlay-motion ${isTransitioning ? 'project-overlay-motion--animating' : ''}`}
        role="dialog"
        aria-label={`Проект: ${project.title}`}
        data-project-id={project.id}
        tabIndex={-1}
        style={{
          left: windowRect.left,
          top: windowRect.top,
          width: windowRect.width,
          height: windowRect.height,
          borderRadius: 28,
          transformOrigin: 'center center',
        }}
        initial={initialFlip}
        animate={animateFlip}
        transition={macTransition(reducedMotion, MAC_SPRING_SPATIAL_WINDOW)}
        onAnimationComplete={definition => {
          if (closeTransform && definition === closeTransform) {
            finishCloseTransition(closeTransform);
          } else if (definition === OPEN_POSE && useAppStore.getState().activeProjectId === project.id) {
            setIsTransitioning(false);
          }
        }}
      >
        <LuminousFrame
          state={overlayGlowState}
          radius="28px"
          variant="overlay"
          className="project-overlay-frame"
          paused={isTransitioning}
          testId="project-overlay-frame"
        >
          <div className="project-overlay-surface" data-testid="project-overlay">
            {showCardVeil && (
              <motion.div
                className="overlay-card-veil"
                aria-hidden="true"
                initial={{ opacity: isClosing ? 0 : 0.96 }}
                animate={{ opacity: isClosing ? 0.96 : 0 }}
                transition={macTransition(reducedMotion, {
                  duration: isClosing ? 0.22 : 0.2,
                  delay: isClosing ? 0.08 : 0,
                  ease: MAC_EASE,
                })}
              >
                {cardCoverUrl && <img src={cardCoverUrl} alt="" className="overlay-card-veil-img" />}
                <div className="overlay-card-veil-scrim" />
              </motion.div>
            )}

            <motion.div
              className="overlay-inner-chrome"
              initial={reducedMotion ? false : { opacity: originRect ? 0.3 : 0 }}
              animate={{ opacity: isClosing ? 0 : 1 }}
              transition={macTransition(reducedMotion, {
                duration: isClosing ? 0.14 : 0.24,
                delay: isClosing ? 0 : 0.06,
                ease: MAC_EASE,
              })}
            >
              <div className="overlay-top-curve" aria-hidden="true">
                <svg viewBox="0 0 140 24" className="overlay-curve-svg">
                  <path
                    d="M0 0 H140 C122 0 118 22 98 22 H42 C22 22 18 0 0 0 Z"
                    fill="url(#overlayNotchGrad)"
                  />
                  <defs>
                    <linearGradient id="overlayNotchGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="rgba(147, 197, 253, 0.34)" />
                      <stop offset="100%" stopColor="rgba(219, 234, 254, 0.72)" />
                    </linearGradient>
                  </defs>
                </svg>
                <span className="overlay-curve-label">ONE</span>
              </div>

              <header className="overlay-header">
                <div className="overlay-header-left">
                  <motion.button
                    type="button"
                    className="overlay-close-btn"
                    aria-label="Закрыть окно проекта"
                    data-testid="overlay-close-btn"
                    whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={closeProject}
                  >
                    <X size={16} />
                  </motion.button>

                  {isEditingTitle ? (
                    <input
                      type="text"
                      className="overlay-title-input"
                      aria-label="Название проекта"
                      data-testid="overlay-title-input"
                      value={titleDraft}
                      autoFocus
                      onChange={e => setTitleDraft(e.target.value)}
                      onBlur={commitTitle}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitTitle();
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="overlay-title-btn"
                      data-testid="overlay-title-btn"
                      title={project.title}
                      onClick={() => {
                        setTitleDraft(project.title);
                        setIsEditingTitle(true);
                      }}
                    >
                      <span>{project.title}</span>
                      <Pencil size={12} opacity={0.45} />
                    </button>
                  )}

                  <motion.button
                    ref={modelBtnRef}
                    type="button"
                    className={`model-pill-btn ${popoverOpen ? 'model-pill-btn--open' : ''}`}
                    aria-expanded={popoverOpen}
                    aria-describedby={currentModel ? undefined : 'project-model-unavailable'}
                    data-testid="model-selector-btn"
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={() => setPopoverOpen(prev => !prev)}
                  >
                    <Brain size={15} />
                    <span>{currentModel?.name ?? 'Модель недоступна'}</span>
                    {currentModel && <span className="model-status-dot" aria-hidden="true" />}
                    <ChevronDown size={13} className="model-pill-chevron" />
                  </motion.button>

                  <CapabilitiesPopover
                    open={popoverOpen && !isClosing}
                    anchorRef={modelBtnRef}
                    tier={project.tier}
                    selectedModelId={currentModel?.id}
                    onSelectTier={tier => setProjectTier(project.id, tier)}
                    onSelectModel={modelId => setProjectModel(project.id, modelId)}
                    onClose={() => setPopoverOpen(false)}
                  />
                </div>

                <div className="overlay-header-right">
                  <motion.button
                    type="button"
                    className="overlay-tool-btn"
                    data-testid="toggle-adapter-outcome-btn"
                    title={`Тестовый адаптер: «${adapterOutcomeMode === 'success' ? 'Успех' : 'Ошибка'}»`}
                    aria-label="Переключить сценарий тестового адаптера"
                    whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={() =>
                      setAdapterOutcomeMode(adapterOutcomeMode === 'success' ? 'error' : 'success')
                    }
                  >
                    <FlaskConical
                      size={15}
                      color={adapterOutcomeMode === 'error' ? '#e11d48' : undefined}
                    />
                  </motion.button>

                  <motion.button
                    type="button"
                    className="overlay-tool-btn"
                    aria-label="Удалить проект"
                    title="Удалить проект"
                    data-testid="overlay-delete-btn"
                    whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    <Trash2 size={15} />
                  </motion.button>

                  <span className="overlay-balance-pill" title="Демо-баланс">
                    0 фр
                  </span>
                </div>
              </header>

              <div
                className="overlay-workspace"
                ref={workspaceRef}
                data-testid="overlay-workspace"
              >
                <MessageHistory
                  projectId={project.id}
                  messages={project.messages}
                  reducedMotion={reducedMotion}
                  isTransitioning={isTransitioning}
                  modelError={modelError}
                  handleRetry={handleRetry}
                  cancelGeneration={cancelGeneration}
                />
              </div>

              <footer className="overlay-footer">
                {attachmentNotice?.projectId === project.id && attachmentNotice.text && (
                  <p role="status" className="demo-adapter-pill" data-testid="overlay-attachment-notice">
                    {attachmentNotice.text}
                  </p>
                )}
                {!currentModel && (
                  <p
                    id="project-model-unavailable"
                    role={modelError?.projectId === project.id && !modelError.assetId && modelError.modelId === project.modelId
                      ? 'alert' : 'status'}
                    className="demo-adapter-pill"
                  >
                    Модель «{project.modelId}» отсутствует в каталоге. Выберите доступную модель, чтобы отправить запрос.
                  </p>
                )}
                {draft.attachments.length > 0 && (
                  <div
                    className="attachments-strip overlay-attachments-strip"
                    data-testid="overlay-attachments"
                  >
                    {draft.attachments.map(att => (
                      <AttachmentChip
                        key={att.id}
                        attachment={att}
                        onRemove={() =>
                          setProjectDraft(project.id, {
                            text: draft.text,
                            attachments: draft.attachments.filter(x => x.id !== att.id),
                          })
                        }
                      />
                    ))}
                  </div>
                )}

                <form className="overlay-composer-row" onSubmit={handleSend}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*"
                    hidden
                    data-testid="overlay-file-input"
                    onChange={e => {
                      void handleFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />

                  <motion.button
                    type="button"
                    className="icon-circle-btn"
                    aria-label="Прикрепить файл"
                    data-testid="overlay-attach-btn"
                    whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Plus size={18} />
                  </motion.button>

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    className="overlay-composer-textarea"
                    placeholder="Скажите, что нужно исправить — сцену, кадр, свет…"
                    aria-label="Уточнение для помощника"
                    data-testid="overlay-prompt-input"
                    value={draft.text}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setIsFocused(false)}
                    onChange={e =>
                      setProjectDraft(project.id, {
                        text: e.target.value,
                        attachments: draft.attachments,
                      })
                    }
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                  />

                  <motion.button
                    type="button"
                    className={`icon-circle-btn ${isListening ? 'icon-circle-btn--active' : ''}`}
                    aria-label="Голосовой ввод"
                    whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={handleVoiceToggle}
                  >
                    {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                  </motion.button>

                  <motion.button
                    type="submit"
                    className={`send-circle-btn ${canSend ? 'send-circle-btn--ready' : ''}`}
                    aria-label="Отправить запрос"
                    data-testid="overlay-send-btn"
                    disabled={!canSend}
                    whileHover={canSend && !reducedMotion ? { scale: 1.05 } : undefined}
                    whileTap={canSend && !reducedMotion ? { scale: 0.93 } : undefined}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                  >
                    <ArrowUp size={17} />
                  </motion.button>
                </form>

                <div className="demo-adapter-pill">
                  <span>
                    Тестовый адаптер ({adapterOutcomeMode === 'success' ? 'успех' : 'ошибка'})
                    {voiceHint ? ` · ${voiceHint}` : ''}
                  </span>
                </div>
              </footer>
            </motion.div>
          </div>
        </LuminousFrame>
      </motion.div>

      <ConfirmDialog
        open={confirmDeleteOpen && isOpenActive}
        title="Удалить проект?"
        description={`Проект «${project.title}», переписка и локальные вложения будут удалены без возможности восстановления.`}
        confirmLabel="Удалить"
        cancelLabel="Отмена"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          deleteProject(project.id);
        }}
      />
    </div>
  );
};
