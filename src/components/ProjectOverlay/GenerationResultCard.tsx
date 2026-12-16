import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, RefreshCw, Sparkles, Square, XCircle } from 'lucide-react';
import { GeneratedAsset } from '../../types/project';
import { MAC_SPRING_PRESS, macTransition, useReducedDialogMotion } from '../../utils/motion';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';

interface GenerationResultCardProps {
  asset: GeneratedAsset;
  paused?: boolean;
  onCancel: () => void;
  onRetry: () => void;
}

export const GenerationResultCard: React.FC<GenerationResultCardProps> = ({
  asset,
  paused = false,
  onCancel,
  onRetry,
}) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const reducedMotion = useReducedDialogMotion();

  return (
    <div
      className="gen-result-wrapper"
      data-enter={reducedMotion ? undefined : true}
      data-testid={`generation-card-${asset.id}`}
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

            {asset.state === 'success' && asset.imageUrl && (
              <div className="gen-result-img-wrap" data-enter={reducedMotion ? undefined : true}>
                <img
                  src={asset.imageUrl}
                  alt={`Тестовый результат: ${asset.prompt}`}
                  className={`gen-result-img ${imageLoaded ? 'gen-result-img--loaded' : ''}`}
                  data-testid="generation-result-image"
                  onLoad={() => setImageLoaded(true)}
                />
              </div>
            )}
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
    </div>
  );
};
