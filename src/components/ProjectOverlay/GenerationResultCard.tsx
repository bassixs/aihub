import React, { useState } from 'react';
import { AlertCircle, RefreshCw, Sparkles, Square, XCircle } from 'lucide-react';
import { GeneratedAsset } from '../../types/project';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';

interface GenerationResultCardProps {
  asset: GeneratedAsset;
  onCancel: () => void;
  onRetry: () => void;
  onMediaLoad?: () => void;
}

export const GenerationResultCard: React.FC<GenerationResultCardProps> = ({
  asset,
  onCancel,
  onRetry,
  onMediaLoad,
}) => {
  const [imageLoaded, setImageLoaded] = useState(false);

  return (
    <div className="gen-result-wrapper" data-testid={`generation-card-${asset.id}`}>
      <LuminousFrame
        state={asset.state}
        radius="22px"
        variant="result"
        className="gen-result-card"
        showProcessingSurface
        testId={`generation-frame-${asset.state}`}
      >
        <div className="gen-result-inner">
          <div className="gen-result-stage">
            {asset.state === 'success' && asset.imageUrl ? (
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
            ) : (
              <div className="gen-result-placeholder">
                {asset.state === 'processing' && (
                  <>
                    <Sparkles size={22} color="#2563eb" />
                    <strong>Создаём визуальный черновик…</strong>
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
          </div>

          <div className="gen-result-meta">
            <span className="gen-badge-adapter">Тестовый адаптер · {asset.modelName}</span>

            {asset.state === 'processing' && (
              <button
                type="button"
                className="gen-action-btn gen-action-btn--ghost"
                data-testid="cancel-generation-btn"
                onClick={onCancel}
              >
                <Square size={12} />
                <span>Остановить</span>
              </button>
            )}

            {(asset.state === 'error' || asset.state === 'cancelled') && (
              <button
                type="button"
                className="gen-action-btn"
                data-testid="retry-generation-btn"
                onClick={onRetry}
              >
                <RefreshCw size={12} />
                <span>Повторить</span>
              </button>
            )}

            {asset.state === 'success' && (
              <span className="gen-status-done">Готово</span>
            )}
          </div>
        </div>
      </LuminousFrame>
    </div>
  );
};
