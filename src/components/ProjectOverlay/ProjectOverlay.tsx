import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
import { AI_MODELS } from '../../data/models';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useAppStore } from '../../store/useAppStore';
import { LuminousState } from '../../types/project';
import {
  filesToAttachments,
  getSpeechRecognitionCtor,
  SpeechRecognitionLike,
} from '../../utils/fileAttachments';
import {
  MAC_EASE,
  MAC_SPRING_MICRO,
  MAC_SPRING_PRESS,
  MAC_SPRING_WINDOW,
  macTransition,
} from '../../utils/motion';
import { AttachmentChip } from '../AttachmentChip/AttachmentChip';
import { CapabilitiesPopover } from '../CapabilitiesPopover/CapabilitiesPopover';
import { ConfirmDialog } from '../ConfirmDialog/ConfirmDialog';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';
import { GenerationResultCard } from './GenerationResultCard';

const EMPTY_DRAFT = { text: '', attachments: [] };

export const ProjectOverlay: React.FC = () => {
  const activeProjectId = useAppStore(s => s.activeProjectId);
  const projects = useAppStore(s => s.projects);
  const draftsByProjectId = useAppStore(s => s.draftsByProjectId);
  const adapterOutcomeMode = useAppStore(s => s.adapterOutcomeMode);
  const reducedMotion = useAppStore(s => s.reducedMotion);

  const closeProject = useAppStore(s => s.closeProject);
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

  const project = projects.find(p => p.id === activeProjectId) ?? null;
  const draft = project ? draftsByProjectId[project.id] ?? EMPTY_DRAFT : EMPTY_DRAFT;

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [voiceHint, setVoiceHint] = useState('');
  const [isListening, setIsListening] = useState(false);

  const overlayRef = useRef<HTMLDivElement>(null);
  const modelBtnRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useFocusTrap(overlayRef, Boolean(project));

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
    if (!ta) return;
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
    if (!project) return;
    const raf = requestAnimationFrame(scrollToBottom);
    return () => cancelAnimationFrame(raf);
  }, [project?.messages.length, lastGenState, scrollToBottom]);

  useEffect(() => {
    if (!project) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirmDeleteOpen) {
        return; // ConfirmDialog handles its own Escape first
      }
      e.stopPropagation();
      if (popoverOpen) {
        setPopoverOpen(false);
      } else if (isEditingTitle) {
        setIsEditingTitle(false);
      } else {
        closeProject();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project, confirmDeleteOpen, popoverOpen, isEditingTitle, closeProject]);

  useEffect(() => {
    return () => recognitionRef.current?.stop();
  }, []);

  const currentModel = project
    ? AI_MODELS.find(m => m.id === project.modelId) ?? AI_MODELS[0]
    : AI_MODELS[0];

  const hasProcessing = project?.messages.some(m => m.generation?.state === 'processing') ?? false;
  const overlayGlowState: LuminousState = hasProcessing
    ? 'processing'
    : isFocused
      ? 'focus'
      : 'idle';

  const commitTitle = () => {
    if (project && titleDraft.trim()) {
      renameProject(project.id, titleDraft);
    }
    setIsEditingTitle(false);
  };

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!project) return;
    if (!draft.text.trim() && draft.attachments.length === 0) return;

    sendMessageInProject({
      projectId: project.id,
      prompt: draft.text.trim() || 'Прикреплённые материалы для обработки',
      attachments: draft.attachments,
    });
    clearProjectDraft(project.id);
    setVoiceHint('');
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!project || !fileList || fileList.length === 0) return;
    const next = await filesToAttachments(fileList);
    setProjectDraft(project.id, {
      text: draft.text,
      attachments: [...draft.attachments, ...next].slice(0, 8),
    });
  };

  const handleVoiceToggle = () => {
    if (!project) return;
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

  return (
    <AnimatePresence>
      {project && (
        <motion.div
          key="project-overlay-backdrop"
          className="project-overlay-backdrop"
          data-testid="project-overlay-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={macTransition(reducedMotion, { duration: 0.24, ease: MAC_EASE })}
          onClick={e => {
            if (e.target === e.currentTarget) closeProject();
          }}
        >
          <motion.div
            ref={overlayRef}
            className="project-overlay-motion"
            role="dialog"
            aria-modal="true"
            aria-label={`Проект: ${project.title}`}
            tabIndex={-1}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.955 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            transition={macTransition(reducedMotion, MAC_SPRING_WINDOW)}
          >
            <LuminousFrame
              state={overlayGlowState}
              radius="28px"
              variant="overlay"
              className="project-overlay-frame"
              testId="project-overlay-frame"
            >
              <div className="project-overlay-surface" data-testid="project-overlay">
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
                      data-testid="model-selector-btn"
                      whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                      transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                      onClick={() => setPopoverOpen(prev => !prev)}
                    >
                      <Brain size={15} />
                      <span>{currentModel.name}</span>
                      <span className="model-status-dot" aria-hidden="true" />
                      <ChevronDown size={13} className="model-pill-chevron" />
                    </motion.button>

                    <CapabilitiesPopover
                      open={popoverOpen}
                      anchorRef={modelBtnRef}
                      tier={project.tier}
                      selectedModelId={project.modelId}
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
                        setAdapterOutcomeMode(
                          adapterOutcomeMode === 'success' ? 'error' : 'success'
                        )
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
                  {project.messages.map(msg => (
                    <motion.div
                      key={msg.id}
                      className={`chat-row ${msg.role === 'user' ? 'chat-row--user' : 'chat-row--assistant'}`}
                      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
                    >
                      <span className="chat-author">
                        {msg.role === 'user' ? 'Вы' : 'AIHub One'}
                      </span>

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
                              onCancel={() => cancelGeneration(project.id, msg.generation!.id)}
                              onRetry={() => retryGeneration(project.id, msg.generation!.id)}
                              onMediaLoad={scrollToBottom}
                            />
                          )}
                        </>
                      )}
                    </motion.div>
                  ))}
                </div>

                <footer className="overlay-footer">
                  <AnimatePresence initial={false}>
                    {draft.attachments.length > 0 && (
                      <motion.div
                        className="attachments-strip overlay-attachments-strip"
                        data-testid="overlay-attachments"
                        initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                        transition={macTransition(reducedMotion, { duration: 0.18, ease: MAC_EASE })}
                      >
                        <AnimatePresence mode="popLayout" initial={false}>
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
                        </AnimatePresence>
                      </motion.div>
                    )}
                  </AnimatePresence>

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
              </div>
            </LuminousFrame>
          </motion.div>

          <ConfirmDialog
            open={confirmDeleteOpen}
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
        </motion.div>
      )}
    </AnimatePresence>
  );
};
