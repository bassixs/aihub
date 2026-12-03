import React, { useEffect, useRef, useState } from 'react';
import {
  Clapperboard,
  FileAudio,
  Film,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  Smile,
  WandSparkles,
  X,
} from 'lucide-react';
import { PROMPT_PLACEHOLDERS, QUICK_ACTIONS, QuickActionItem } from '../../data/placeholders';
import { LuminousState, MediaAttachment } from '../../types/project';
import {
  filesToAttachments,
  getSpeechRecognitionCtor,
  SpeechRecognitionLike,
} from '../../utils/fileAttachments';
import { useAppStore } from '../../store/useAppStore';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';

const QUICK_ICONS: Record<QuickActionItem['id'], React.ReactNode> = {
  video: <Film size={14} />,
  cartoon: <Smile size={14} />,
  image: <ImageIcon size={14} />,
  edit: <Pencil size={14} />,
};

export const PromptComposer: React.FC = () => {
  const createProject = useAppStore(s => s.createProject);

  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<MediaAttachment[]>([]);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string>('');
  const [isListening, setIsListening] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (isFocused || prompt.trim().length > 0) return;
    const id = window.setInterval(() => {
      setPlaceholderIdx(prev => (prev + 1) % PROMPT_PLACEHOLDERS.length);
    }, 3800);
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
    const next = await filesToAttachments(fileList);
    setAttachments(prev => [...prev, ...next].slice(0, 6));
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!prompt.trim() && attachments.length === 0) return;

    createProject({
      prompt: prompt.trim() || 'Работа с прикреплёнными материалами',
      attachments,
      modelId: 'aihub-core-1',
    });
    setPrompt('');
    setAttachments([]);
    setVoiceStatus('');
  };

  const handleQuickAction = (action: QuickActionItem) => {
    createProject({
      prompt: action.seedPrompt,
      modelId: action.defaultModelId,
      actionTag: action.id,
      title: action.label,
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

  return (
    <section className="home-hero" aria-label="Создание нового проекта">
      <h1 className="home-title">Всё начинается с твоей идеи</h1>

      <div className="composer-zone">
        <LuminousFrame
          state={frameState}
          radius="26px"
          testId="home-composer-frame"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          <form
            className="composer-card"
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
              <textarea
                className="composer-textarea"
                aria-label="Опишите вашу идею"
                data-testid="home-prompt-input"
                placeholder={PROMPT_PLACEHOLDERS[placeholderIdx]}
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

              <div className="composer-actions-right">
                <button
                  type="button"
                  className={`icon-circle-btn ${isListening ? 'icon-circle-btn--active' : ''}`}
                  aria-label="Голосовой ввод"
                  data-testid="voice-input-btn"
                  title="Голосовой ввод"
                  onClick={handleVoiceToggle}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>

                <button
                  type="submit"
                  className={`send-circle-btn ${canSubmit ? 'send-circle-btn--ready' : ''}`}
                  aria-label="Создать проект"
                  data-testid="home-submit-btn"
                  disabled={!canSubmit}
                >
                  <WandSparkles size={17} />
                </button>
              </div>
            </div>

            {attachments.length > 0 && (
              <div className="attachments-strip" data-testid="home-attachments">
                {attachments.map(att => (
                  <span key={att.id} className="attachment-chip">
                    {att.previewDataUrl ? (
                      <img src={att.previewDataUrl} alt="" className="attachment-thumb" />
                    ) : (
                      <span className="attachment-thumb" aria-hidden="true">
                        {att.kind === 'video' ? (
                          <Clapperboard size={14} />
                        ) : att.kind === 'audio' ? (
                          <FileAudio size={14} />
                        ) : (
                          <ImageIcon size={14} />
                        )}
                      </span>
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

            <div
              className={`composer-drop-footer ${isDragging ? 'composer-drop-footer--dragging' : ''}`}
            >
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
              <button
                type="button"
                className="attach-trigger"
                data-testid="home-attach-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={15} />
                <span>Прикрепить медиа</span>
              </button>
              <span className="drop-hint">
                {isDragging ? 'Отпустите файлы для прикрепления' : 'или перетащите файлы в поле'}
              </span>
            </div>
          </form>
        </LuminousFrame>

        <div className="voice-status-banner" role="status" aria-live="polite" data-testid="voice-status">
          {voiceStatus}
        </div>

        <div className="quick-actions" aria-label="Быстрые сценарии">
          {QUICK_ACTIONS.map(action => (
            <button
              key={action.id}
              type="button"
              className="quick-pill"
              data-testid={`quick-action-${action.id}`}
              onClick={() => handleQuickAction(action)}
            >
              {QUICK_ICONS[action.id]}
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
