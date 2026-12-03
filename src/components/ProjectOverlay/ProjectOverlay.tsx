import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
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
import { useAppStore } from '../../store/useAppStore';
import { LuminousState, MediaAttachment } from '../../types/project';
import {
  filesToAttachments,
  getSpeechRecognitionCtor,
  SpeechRecognitionLike,
} from '../../utils/fileAttachments';
import { CapabilitiesPopover } from '../CapabilitiesPopover/CapabilitiesPopover';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';
import { GenerationResultCard } from './GenerationResultCard';

export const ProjectOverlay: React.FC = () => {
  const activeProjectId = useAppStore(s => s.activeProjectId);
  const projects = useAppStore(s => s.projects);
  const adapterOutcomeMode = useAppStore(s => s.adapterOutcomeMode);

  const closeProject = useAppStore(s => s.closeProject);
  const renameProject = useAppStore(s => s.renameProject);
  const deleteProject = useAppStore(s => s.deleteProject);
  const setProjectModel = useAppStore(s => s.setProjectModel);
  const setProjectTier = useAppStore(s => s.setProjectTier);
  const setAdapterOutcomeMode = useAppStore(s => s.setAdapterOutcomeMode);
  const sendMessageInProject = useAppStore(s => s.sendMessageInProject);
  const cancelGeneration = useAppStore(s => s.cancelGeneration);
  const retryGeneration = useAppStore(s => s.retryGeneration);

  const project = projects.find(p => p.id === activeProjectId) ?? null;

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<MediaAttachment[]>([]);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [voiceHint, setVoiceHint] = useState('');
  const [isListening, setIsListening] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const modelSelectorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!project) return;
    setPopoverOpen(false);
    setIsEditingTitle(false);
  }, [project?.id]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [project?.messages.length]);

  useEffect(() => {
    if (!project) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (popoverOpen) setPopoverOpen(false);
        else if (isEditingTitle) setIsEditingTitle(false);
        else closeProject();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (popoverOpen && !modelSelectorRef.current?.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [project, popoverOpen, isEditingTitle, closeProject]);

  useEffect(() => {
    return () => recognitionRef.current?.stop();
  }, []);

  if (!project) return null;

  const currentModel = AI_MODELS.find(m => m.id === project.modelId) ?? AI_MODELS[0];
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
    if (!input.trim() && attachments.length === 0) return;

    sendMessageInProject({
      projectId: project.id,
      prompt: input.trim() || 'Прикреплённые материалы для обработки',
      attachments,
    });
    setInput('');
    setAttachments([]);
    setVoiceHint('');
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const next = await filesToAttachments(fileList);
    setAttachments(prev => [...prev, ...next].slice(0, 6));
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
        if (text) setInput(prev => (prev.trim() ? `${prev.trim()} ${text}` : text));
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

  return (
    <div
      className="project-overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Проект: ${project.title}`}
      data-testid="project-overlay-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) closeProject();
      }}
    >
      <LuminousFrame
        state={overlayGlowState}
        radius="28px"
        className="project-overlay-frame"
        testId="project-overlay-frame"
      >
        <div className="project-overlay-surface" data-testid="project-overlay">
          <div className="overlay-top-notch" aria-hidden="true">
            ONE
          </div>

          <header className="overlay-header">
            <div className="overlay-header-left">
              <div className="overlay-dots">
                <button
                  type="button"
                  className="overlay-dot-btn overlay-dot-btn--close"
                  aria-label="Закрыть окно проекта"
                  data-testid="overlay-close-btn"
                  onClick={closeProject}
                />
                <button
                  type="button"
                  className="overlay-dot-btn"
                  aria-label="Вернуться на главный экран"
                  onClick={closeProject}
                />
              </div>

              <button
                type="button"
                className="overlay-tool-btn"
                aria-label="Назад к списку"
                onClick={closeProject}
              >
                <ArrowLeft size={16} />
              </button>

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
                  title="Нажмите, чтобы переименовать"
                  onClick={() => {
                    setTitleDraft(project.title);
                    setIsEditingTitle(true);
                  }}
                >
                  <span>{project.title}</span>
                  <Pencil size={12} opacity={0.45} />
                </button>
              )}

              <div className="model-selector-wrap" ref={modelSelectorRef}>
                <button
                  type="button"
                  className="model-pill-btn"
                  aria-expanded={popoverOpen}
                  data-testid="model-selector-btn"
                  onClick={() => setPopoverOpen(prev => !prev)}
                >
                  <Brain size={15} />
                  <span>{currentModel.name}</span>
                  <span className="model-status-dot" aria-hidden="true" />
                  <ChevronDown size={13} opacity={0.6} />
                </button>

                {popoverOpen && (
                  <CapabilitiesPopover
                    tier={project.tier}
                    selectedModelId={project.modelId}
                    onSelectTier={tier => setProjectTier(project.id, tier)}
                    onSelectModel={modelId => setProjectModel(project.id, modelId)}
                    onClose={() => setPopoverOpen(false)}
                  />
                )}
              </div>
            </div>

            <div className="overlay-header-right">
              <button
                type="button"
                className="overlay-tool-btn"
                data-testid="toggle-adapter-outcome-btn"
                title={`Тестовый адаптер: сейчас «${adapterOutcomeMode === 'success' ? 'Успех' : 'Ошибка'}». Нажмите для смены`}
                aria-label="Переключить сценарий тестового адаптера"
                onClick={() =>
                  setAdapterOutcomeMode(adapterOutcomeMode === 'success' ? 'error' : 'success')
                }
              >
                <FlaskConical
                  size={15}
                  color={adapterOutcomeMode === 'error' ? '#e11d48' : undefined}
                />
              </button>

              <button
                type="button"
                className="overlay-tool-btn"
                aria-label="Удалить проект"
                title="Удалить проект"
                data-testid="overlay-delete-btn"
                onClick={() => deleteProject(project.id)}
              >
                <Trash2 size={15} />
              </button>

              <span className="overlay-balance-pill" title="Демо-баланс">
                0 фр
              </span>
            </div>
          </header>

          <div className="overlay-workspace" data-testid="overlay-workspace">
            {project.messages.map(msg => (
              <div
                key={msg.id}
                className={`chat-row ${msg.role === 'user' ? 'chat-row--user' : 'chat-row--assistant'}`}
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
                          <span key={att.id} className="attachment-chip">
                            {att.previewDataUrl && (
                              <img src={att.previewDataUrl} alt="" className="attachment-thumb" />
                            )}
                            <span className="attachment-name">{att.name}</span>
                          </span>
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
                      />
                    )}
                  </>
                )}
              </div>
            ))}
            <div ref={streamEndRef} />
          </div>

          <footer className="overlay-footer">
            {attachments.length > 0 && (
              <div className="attachments-strip" style={{ padding: '0 0 8px', background: 'transparent' }}>
                {attachments.map(att => (
                  <span key={att.id} className="attachment-chip">
                    {att.previewDataUrl && (
                      <img src={att.previewDataUrl} alt="" className="attachment-thumb" />
                    )}
                    <span className="attachment-name">{att.name}</span>
                    <button
                      type="button"
                      className="attachment-remove"
                      aria-label={`Удалить ${att.name}`}
                      onClick={() => setAttachments(prev => prev.filter(x => x.id !== att.id))}
                    >
                      <X size={12} />
                    </button>
                  </span>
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

              <button
                type="button"
                className="icon-circle-btn"
                aria-label="Прикрепить файл"
                data-testid="overlay-attach-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={18} />
              </button>

              <input
                type="text"
                className="overlay-composer-input"
                placeholder="Скажите, что нужно создать или изменить — сцену, кадр, свет…"
                aria-label="Уточнение для помощника"
                data-testid="overlay-prompt-input"
                value={input}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onChange={e => setInput(e.target.value)}
              />

              <button
                type="button"
                className={`icon-circle-btn ${isListening ? 'icon-circle-btn--active' : ''}`}
                aria-label="Голосовой ввод"
                onClick={handleVoiceToggle}
              >
                {isListening ? <MicOff size={17} /> : <Mic size={17} />}
              </button>

              <button
                type="submit"
                className={`send-circle-btn ${input.trim() || attachments.length > 0 ? 'send-circle-btn--ready' : ''}`}
                aria-label="Отправить запрос"
                data-testid="overlay-send-btn"
                disabled={!input.trim() && attachments.length === 0}
              >
                <ArrowUp size={17} />
              </button>
            </form>

            <div className="demo-adapter-pill">
              <span>
                Режим прототипа: генерация выполняется через локальный тестовый адаптер (
                {adapterOutcomeMode === 'success' ? 'сценарий: успех' : 'сценарий: ошибка'}){voiceHint ? ` · ${voiceHint}` : ''}
              </span>
            </div>
          </footer>
        </div>
      </LuminousFrame>
    </div>
  );
};
