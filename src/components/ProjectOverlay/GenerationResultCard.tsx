import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, RefreshCw, Sparkles, Square, XCircle } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { GeneratedAsset } from '../../types/project';
import { MAC_EASE, MAC_SPRING_PRESS, macTransition } from '../../utils/motion';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';

interface GenerationResultCardProps {
  asset: GeneratedAsset;
  paused?: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onMediaLoad?: () => void;
}

export const GenerationResultCard: React.FC<GenerationResultCardProps> = ({
  asset,
  paused = false,
  onCancel,
  onRetry,
  onMediaLoad,
}) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const reducedMotion = useAppStore(s => s.reducedMotion);

  return (
    <motion.div
      className="gen-result-wrapper"
      data-testid={`generation-card-${asset.id}`}
      initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={macTransition(reducedMotion, { duration: 0.28, ease: MAC_EASE })}
    >
      <LuminousFrame
        state={asset.state}
        radius="22px"
        variant="result"
        className="gen-result-card"
        showProcessingSurface
        paused={paused}
        testId={`generation-frame-${asset.state}`}
      >
        <div className="gen-result-inner">
          <div className="gen-result-stage">
            {(asset.state !== 'success' || !imageLoaded) && (
              <div className="gen-result-placeholder">
                {(asset.state === 'processing' || (asset.state === 'success' && !imageLoaded)) && (
                  <>
                    <Sparkles size={22} color="#2563eb" className="gen-processing-icon" />
                    <strong>
                      {asset.state === 'success'
                        ? 'Проявляем результат…'
                        : 'Создаём визуальный черновик…'}
                    </strong>
                    <span>{asset.stageLabel}</span>
                  </>
                )}

                {asset.state === 'error' && (
                  <>
                    <AlertCircle size={22} color="#e11d48" />
                    <strong>Не удалось завершить генерацию</strong>
                    <span>{asset.errorMessage || 'Смоделированная ошибка тестового адаптера'}</span>
                  </>
                )}

                {asset.state === 'cancelled' && (
                  <>
                    <XCircle size={22} color="#64748b" />
                    <strong>Генерация остановлена</strong>
                    <span>{asset.stageLabel}</span>
                  </>
                )}
              </div>
            )}

            <AnimatePresence initial={false}>
              {asset.state === 'success' && asset.imageUrl && (
                <motion.div
                  key="gen-image"
                  className="gen-result-img-wrap"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={macTransition(reducedMotion, { duration: 0.25, ease: MAC_EASE })}
                >
                  <img
                    src={asset.imageUrl}
                    alt={`Тестовый результат: ${asset.prompt}`}
                    className={`gen-result-img ${imageLoaded ? 'gen-result-img--loaded' : ''}`}
                    data-testid="generation-result-image"
                    onLoad={() => {
                      setImageLoaded(true);
                      onMediaLoad?.();
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="gen-result-meta">
            <span className="gen-badge-adapter">Тестовый адаптер · {asset.modelName}</span>

            {asset.state === 'processing' && (
              <motion.button
                type="button"
                className="gen-action-btn gen-action-btn--ghost"
                data-testid="cancel-generation-btn"
                whileTap={reducedMotion ? undefined : { scale: 0.95 }}
                transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                onClick={onCancel}
              >
                <Square size={12} />
                <span>Остановить</span>
              </motion.button>
            )}

            {(asset.state === 'error' || asset.state === 'cancelled') && (
              <motion.button
                type="button"
                className="gen-action-btn"
                data-testid="retry-generation-btn"
                whileTap={reducedMotion ? undefined : { scale: 0.95 }}
                transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                onClick={onRetry}
              >
                <RefreshCw size={12} />
                <span>Повторить</span>
              </motion.button>
            )}

            {asset.state === 'success' && <span className="gen-status-done">Готово</span>}
          </div>
        </div>
      </LuminousFrame>
    </motion.div>
  );
};
