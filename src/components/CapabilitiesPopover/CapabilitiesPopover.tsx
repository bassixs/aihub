import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  Brain,
  Check,
  Film,
  Image as ImageIcon,
  Mic,
  ScanFace,
  Users,
} from 'lucide-react';
import { AI_MODELS, TIER_CAPABILITIES, TierCapability } from '../../data/models';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { ModelTier } from '../../types/project';
import { MAC_SPRING_MENU, MAC_SPRING_MICRO, macTransition, useReducedDialogMotion } from '../../utils/motion';
import { calcPopoverPosition, PopoverLayout } from '../../utils/popoverPosition';

interface CapabilitiesPopoverProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  tier: ModelTier;
  selectedModelId: string | undefined;
  onSelectTier: (tier: ModelTier) => void;
  onSelectModel: (modelId: string) => void;
  onClose: () => void;
}

const CAP_ICON: Record<TierCapability['icon'], React.ReactNode> = {
  brain: <Brain size={14} />,
  image: <ImageIcon size={14} />,
  film: <Film size={14} />,
  check: <Check size={14} />,
  audio: <AudioLines size={14} />,
  mic: <Mic size={14} />,
  users: <Users size={14} />,
  scan: <ScanFace size={14} />,
};

export const CapabilitiesPopover: React.FC<CapabilitiesPopoverProps> = ({
  open,
  anchorRef,
  tier,
  selectedModelId,
  onSelectTier,
  onSelectModel,
  onClose,
}) => {
  const reducedMotion = useReducedDialogMotion();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<PopoverLayout>({
    top: 72,
    left: 24,
    maxHeight: 460,
    width: 344,
    placement: 'bottom',
    transformOrigin: '80px 0px',
  });

  useFocusTrap(popoverRef, open, {
    layer: 'popover',
    onEscape: onClose,
    returnFocus: () => anchorRef.current,
  });

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      setLayout(
        calcPopoverPosition({
          anchorRect: rect,
          preferredWidth: 344,
          estimatedHeight: 470,
          align: 'left',
          gap: 10,
          margin: 12,
        })
      );
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open, anchorRef, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          className="capabilities-popover"
          role="dialog"
          aria-label="Возможности и выбор модели"
          data-testid="capabilities-popover"
          tabIndex={-1}
          style={{
            top: `${layout.top}px`,
            left: `${layout.left}px`,
            width: `${layout.width}px`,
            maxHeight: `${layout.maxHeight}px`,
            transformOrigin: layout.transformOrigin,
          }}
          initial={
            reducedMotion
              ? { opacity: 0 }
              : {
                  opacity: 0,
                  scale: 0.82,
                  y: layout.placement === 'bottom' ? -6 : 6,
                }
          }
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
          exit={
            reducedMotion
              ? { opacity: 0 }
              : {
                  opacity: 0,
                  scale: 0.82,
                  y: layout.placement === 'bottom' ? -5 : 5,
                }
          }
          transition={macTransition(reducedMotion, MAC_SPRING_MENU)}
        >
          <div className="tier-switch" role="tablist" aria-label="Планируемый тариф">
            {(['lite', 'ultra'] as ModelTier[]).map(t => {
              const active = tier === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={active ? 'active' : ''}
                  data-testid={`tier-tab-${t}`}
                  onClick={() => onSelectTier(t)}
                >
                  {active && (
                    <motion.span
                      layoutId="capabilities-tier-pill"
                      className="tier-switch-pill"
                      transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
                    />
                  )}
                  <span className="tier-switch-label">
                    {t === 'lite' ? 'Lite · превью' : 'Ultra · превью'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="cap-list">
            {TIER_CAPABILITIES.map(cap => {
              const inTier = cap.availableIn.includes(tier);
              return (
                <div key={cap.id} className={`cap-item ${!inTier ? 'cap-item--locked' : ''}`}>
                  <span className="cap-icon" aria-hidden="true">
                    {CAP_ICON[cap.icon]}
                  </span>
                  <div>
                    <div className="cap-title">{cap.title}</div>
                    <div className="cap-desc">{cap.description}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="popover-models-section">
            <p className="popover-kicker">Модель тестового адаптера</p>
            <div className="popover-models-chips">
              {AI_MODELS.map(model => (
                <button
                  key={model.id}
                  type="button"
                  className={`popover-model-chip ${selectedModelId === model.id ? 'active' : ''}`}
                  aria-pressed={selectedModelId === model.id}
                  data-testid={`select-model-${model.id}`}
                  onClick={() => {
                    onSelectModel(model.id);
                    onClose();
                  }}
                >
                  <span>{model.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="cap-footer">
            <p className="cap-footer-note">
              Сравнение будущих тарифов. Биллинг и серверные модели пока не подключены.
            </p>
            <button type="button" className="cap-footer-cta" onClick={onClose}>
              Готово
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
