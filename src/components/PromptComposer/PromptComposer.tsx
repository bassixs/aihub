import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Film,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  Smile,
  WandSparkles,
} from 'lucide-react';
import { PROMPT_PLACEHOLDERS, QUICK_ACTIONS, QuickActionItem } from '../../data/placeholders';
import { LuminousState } from '../../types/project';
import {
  filesToAttachments,
  getSpeechRecognitionCtor,
  SpeechRecognitionLike,
} from '../../utils/fileAttachments';
import { MAC_EASE, MAC_SPRING_MICRO, MAC_SPRING_PRESS, macTransition } from '../../utils/motion';
import { registerSpatialElement } from '../../utils/spatialRegistry';
import { useAppStore } from '../../store/useAppStore';
import { AttachmentChip } from '../AttachmentChip/AttachmentChip';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';

const QUICK_ICONS: Record<QuickActionItem['id'], React.ReactNode> = {
  video: <Film size={14} />,
  cartoon: <Smile size={14} />,
  image: <ImageIcon size={14} />,
  edit: <Pencil size={14} />,
};

export const PromptComposer: React.FC = () => {
  const createProject = useAppStore(s => s.createProject);
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const composerMorphed = useAppStore(s => s.composerMorphed);
  const isOccluded = useAppStore(s => Boolean(s.activeProjectId) || s.topBarOpen);

  const [prompt, setPrompt] = useState('');
  const attachments = useAppStore(s => s.composerAttachments);
  const setAttachments = useAppStore(s => s.setComposerAttachments);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string>('');
  const [creationError, setCreationError] = useState('');
  const [attachmentNotice, setAttachmentNotice] = useState('');
  const [isListening, setIsListening] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const setComposerSpatialRef = useCallback((el: HTMLDivElement | null) => {
    registerSpatialElement('composer', el);
  }, []);

  const syncTextareaHeight = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(168, Math.max(54, ta.scrollHeight))}px`;
  }, []);

  useEffect(() => {
    syncTextareaHeight();
  }, [prompt, syncTextareaHeight]);

  useEffect(() => {
    if (isFocused || prompt.trim().length > 0) return;
    const id = window.setInterval(() => {
      setPlaceholderIdx(prev => (prev + 1) % PROMPT_PLACEHOLDERS.length);
    }, 3600);
    return () => window.clearInterval(id);
  }, [isFocused, prompt]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const frameState: LuminousState = isFocused || isDragging ? 'focus' : isHovered ? 'hover' : 'idle';

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const current = () => useAppStore.getState().composerAttachments;
    setAttachmentNotice(await filesToAttachments(fileList, 'home', current, next => {
      setAttachments([...current(), ...next]);
    }));
  };

  const submitProject = (params: Parameters<typeof createProject>[0]) => {
    const result = createProject(params);
    if (typeof result !== 'string') {
      setCreationError(`Модель «${result.modelId}» недоступна. Повторите отправку или выберите другой сценарий.`);
      return;
    }
    setPrompt('');
    setAttachments([]);
    setVoiceStatus('');
    setCreationError('');
    setAttachmentNotice('');
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim() && attachments.length === 0) return;

    submitProject({
      prompt: prompt.trim() || 'Работа с прикреплёнными материалами',
      attachments,
    });
  };

  // V2-009: сохраняет уже введённый текст и прикреплённые медиа при клике на быстрые действия
  const handleQuickAction = (action: QuickActionItem) => {
    const userText = prompt.trim();
    const finalPrompt = userText ? `${action.label}: ${userText}` : action.seedPrompt;

    submitProject({
      prompt: finalPrompt,
      attachments,
      modelId: action.defaultModelId,
      actionTag: action.id,
      title: userText ? undefined : action.label,
    });
  };

  const handleVoiceToggle = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setVoiceStatus('Голосовой ввод остановлен');
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      setVoiceStatus('Голосовой ввод недоступен в этом браузере (нет SpeechRecognition API)');
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = 'ru-RU';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = event => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setPrompt(prev => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
          setVoiceStatus('Фраза добавлена');
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        setVoiceStatus('Не удалось распознать речь — проверьте доступ к микрофону');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
      setVoiceStatus('Слушаю… говорите на русском языке');
    } catch {
      setIsListening(false);
      setVoiceStatus('Голосовой ввод недоступен в текущей среде');
    }
  };

  const canSubmit = prompt.trim().length > 0 || attachments.length > 0;
  const activePlaceholder = PROMPT_PLACEHOLDERS[placeholderIdx];

  return (
    <section className="home-hero" aria-label="Создание нового проекта">
      <h1 className="home-title">Всё начинается с твоей идеи</h1>

      <div className="composer-zone">
        <motion.div
          ref={setComposerSpatialRef}
          className="composer-spatial-anchor"
          animate={{
            opacity: composerMorphed ? 0.16 : 1,
            scale: composerMorphed ? 0.985 : 1,
          }}
          transition={macTransition(reducedMotion, { duration: 0.28, ease: MAC_EASE })}
        >
          <LuminousFrame
            state={frameState}
            radius="28px"
            variant="composer"
            paused={isOccluded}
            testId="home-composer-frame"
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
          >
            <form
              className={`composer-card ${isDragging ? 'composer-card--dragging' : ''}`}
              data-testid="home-composer-card"
              onSubmit={handleSubmit}
              onDragOver={e => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setIsDragging(false);
                }
              }}
              onDrop={e => {
                e.preventDefault();
                setIsDragging(false);
                void handleFiles(e.dataTransfer.files);
              }}
            >
              <div className="composer-input-wrap">
                <div className="composer-textarea-shell">
                  {prompt.length === 0 && (
                    <div className="composer-placeholder-overlay" aria-hidden="true">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span
                          key={activePlaceholder}
                          className="composer-placeholder-text"
                          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                          transition={macTransition(reducedMotion, { duration: 0.26, ease: MAC_EASE })}
                        >
                          {activePlaceholder}
                        </motion.span>
                      </AnimatePresence>
                    </div>
                  )}

                  <textarea
                    ref={textareaRef}
                    className="composer-textarea"
                    aria-label="Опишите вашу идею"
                    data-testid="home-prompt-input"
                    placeholder={activePlaceholder}
                    value={prompt}
                    rows={2}
                    onFocus={() => setIsFocused(true)}
                    onBlur={() => setIsFocused(false)}
                    onChange={e => setPrompt(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                  />
                </div>
              </div>

              <AnimatePresence initial={false}>
                {attachments.length > 0 && (
                  <motion.div
                    className="attachments-strip"
                    data-testid="home-attachments"
                    initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                    transition={macTransition(reducedMotion, { duration: 0.2, ease: MAC_EASE })}
                  >
                    <AnimatePresence mode="popLayout" initial={false}>
                      {attachments.map(att => (
                        <AttachmentChip
                          key={att.id}
                          attachment={att}
                          onRemove={() => {
                            setAttachments(useAppStore.getState().composerAttachments.filter(x => x.id !== att.id));
                            setAttachmentNotice('');
                          }}
                        />
                      ))}
                    </AnimatePresence>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="composer-toolbar">
                <div className="composer-toolbar-left">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*"
                    hidden
                    data-testid="home-file-input"
                    onChange={e => {
                      void handleFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <motion.button
                    type="button"
                    className="attach-trigger"
                    data-testid="home-attach-btn"
                    whileHover={reducedMotion ? undefined : { y: -0.5 }}
                    whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip size={15} className="attach-trigger-icon" />
                    <span>Прикрепить медиа</span>
                  </motion.button>

                  <span className="drop-hint">
                    {isDragging ? 'Отпустите файлы для прикрепления' : 'или перетащите в поле'}
                  </span>
                </div>

                <div className="composer-actions-right">
                  <motion.button
                    type="button"
                    className={`icon-circle-btn ${isListening ? 'icon-circle-btn--active' : ''}`}
                    aria-label="Голосовой ввод"
                    data-testid="voice-input-btn"
                    title="Голосовой ввод"
                    whileHover={reducedMotion ? undefined : { scale: 1.04 }}
                    whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                    onClick={handleVoiceToggle}
                  >
                    {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                  </motion.button>

                  <motion.button
                    type="submit"
                    className={`send-circle-btn ${canSubmit ? 'send-circle-btn--ready' : ''}`}
                    aria-label="Создать проект"
                    data-testid="home-submit-btn"
                    disabled={!canSubmit}
                    whileHover={canSubmit && !reducedMotion ? { scale: 1.05, y: -1 } : undefined}
                    whileTap={canSubmit && !reducedMotion ? { scale: 0.94 } : undefined}
                    transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                  >
                    <WandSparkles size={16} className="send-wand-icon" />
                  </motion.button>
                </div>
              </div>
            </form>
          </LuminousFrame>
        </motion.div>

        <AnimatePresence>
          {(creationError || attachmentNotice || voiceStatus) && (
            <motion.div
              className="voice-status-banner"
              role={creationError ? 'alert' : 'status'}
              data-testid={creationError ? 'home-creation-error' : attachmentNotice ? 'home-attachment-notice' : 'voice-status'}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={macTransition(reducedMotion, { duration: 0.2, ease: MAC_EASE })}
            >
              {creationError || attachmentNotice || voiceStatus}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="quick-actions" aria-label="Быстрые сценарии">
          {QUICK_ACTIONS.map((action, index) => (
            <motion.button
              key={action.id}
              type="button"
              className="quick-pill"
              data-testid={`quick-action-${action.id}`}
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={reducedMotion ? undefined : { y: -1.5 }}
              whileTap={reducedMotion ? undefined : { scale: 0.97 }}
              transition={macTransition(reducedMotion, {
                ...MAC_SPRING_MICRO,
                delay: reducedMotion ? 0 : index * 0.035,
              })}
              onClick={() => handleQuickAction(action)}
            >
              <span className="quick-pill-icon">{QUICK_ICONS[action.id]}</span>
              <span>{action.label}</span>
            </motion.button>
          ))}
        </div>
      </div>
    </section>
  );
};
