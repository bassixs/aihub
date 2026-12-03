import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useAppStore } from '../../store/useAppStore';
import { MAC_EASE, MAC_SPRING_POPOVER, macTransition } from '../../utils/motion';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Удалить',
  cancelLabel = 'Отмена',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onCancel]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="confirm-backdrop"
          data-testid="confirm-dialog-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={macTransition(reducedMotion, { duration: 0.18, ease: MAC_EASE })}
          onClick={e => {
            if (e.target === e.currentTarget) onCancel();
          }}
        >
          <motion.div
            ref={dialogRef}
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            data-testid="confirm-dialog"
            tabIndex={-1}
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.93, y: 6 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 4 }}
            transition={macTransition(reducedMotion, MAC_SPRING_POPOVER)}
          >
            <div className="confirm-head">
              <span className="confirm-icon" aria-hidden="true">
                <AlertTriangle size={18} />
              </span>
              <h3 id="confirm-dialog-title">{title}</h3>
            </div>
            <p className="confirm-desc">{description}</p>
            <div className="confirm-actions">
              <button
                type="button"
                className="confirm-btn confirm-btn--ghost"
                data-testid="confirm-cancel-btn"
                onClick={onCancel}
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                className={`confirm-btn ${danger ? 'confirm-btn--danger' : 'confirm-btn--primary'}`}
                data-testid="confirm-accept-btn"
                onClick={onConfirm}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
