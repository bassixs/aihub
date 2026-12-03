import React from 'react';
import { AlertCircle, RefreshCw, Sparkles, Square, XCircle } from 'lucide-react';
import { GeneratedAsset } from '../../types/project';
import { LuminousFrame } from '../LuminousFrame/LuminousFrame';

interface GenerationResultCardProps {
  asset: GeneratedAsset;
  onCancel: () => void;
  onRetry: () => void;
}

export const GenerationResultCard: React.FC<GenerationResultCardProps> = ({
  asset,
  onCancel,
  onRetry,
}) => {
  return (
    <div className="gen-result-wrapper" data-testid={`generation-card-${asset.id}`}>
      <LuminousFrame
        state={asset.state}
        radius="20px"
        className="gen-result-card"
        showProcessingSurface
        testId={`generation-frame-${asset.state}`}
      >
        <div className="gen-result-inner">
          {asset.state === 'success' && asset.imageUrl ? (
            <img
              src={asset.imageUrl}
              alt={`Тестовый результат: ${asset.prompt}`}
              className="gen-result-img"
              data-testid="generation-result-image"
            />
          ) : (
            <div className="gen-result-stage">
              {asset.state === 'processing' && (
                <>
                  <Sparkles size={22} color="#2563eb" />
                  <strong style={{ fontSize: 14 }}>Создаём визуальный черновик…</strong>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {asset.stageLabel} ({asset.progress}%)
                  </span>
                </>
              )}

              {asset.state === 'error' && (
                <>
                  <AlertCircle size={22} color="#e11d48" />
                  <strong style={{ fontSize: 14 }}>Не удалось завершить генерацию</strong>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {asset.errorMessage || 'Смоделированная ошибка тестового адаптера'}
                  </span>
                </>
              )}

              {asset.state === 'cancelled' && (
                <>
                  <XCircle size={22} color="#64748b" />
                  <strong style={{ fontSize: 14 }}>Генерация остановлена</strong>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {asset.stageLabel}
                  </span>
                </>
              )}
            </div>
          )}

          <div className="gen-result-meta">
            <span className="gen-badge-adapter">
              Тестовый адаптер · {asset.modelName}
            </span>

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
              <span style={{ fontSize: 11.5, color: 'var(--status-success)', fontWeight: 600 }}>
                Готово
              </span>
            )}
          </div>
        </div>
      </LuminousFrame>
    </div>
  );
};
