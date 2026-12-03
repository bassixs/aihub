import React from 'react';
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
import { ModelTier } from '../../types/project';

interface CapabilitiesPopoverProps {
  tier: ModelTier;
  selectedModelId: string;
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
  tier,
  selectedModelId,
  onSelectTier,
  onSelectModel,
  onClose,
}) => {
  return (
    <div
      className="capabilities-popover"
      role="dialog"
      aria-label="Возможности AIHub и выбор модели"
      data-testid="capabilities-popover"
    >
      <p className="popover-kicker">Возможности среды</p>

      <div className="tier-switch" role="tablist" aria-label="Уровень возможностей">
        <button
          type="button"
          role="tab"
          aria-selected={tier === 'lite'}
          className={tier === 'lite' ? 'active' : ''}
          data-testid="tier-tab-lite"
          onClick={() => onSelectTier('lite')}
        >
          Lite
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tier === 'ultra'}
          className={tier === 'ultra' ? 'active' : ''}
          data-testid="tier-tab-ultra"
          onClick={() => onSelectTier('ultra')}
        >
          Ultra
        </button>
      </div>

      <div className="cap-list">
        {TIER_CAPABILITIES.map(cap => {
          const enabled = cap.availableIn.includes(tier);
          return (
            <div key={cap.id} className={`cap-item ${!enabled ? 'cap-item--locked' : ''}`}>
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
        <p className="popover-kicker">Модель для проекта</p>
        <div className="popover-models-chips">
          {AI_MODELS.map(model => (
            <button
              key={model.id}
              type="button"
              className={`popover-model-chip ${selectedModelId === model.id ? 'active' : ''}`}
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
          Демо-прототип: подписка не активна, генерация выполняется локальным тестовым адаптером.
        </p>
        <button type="button" className="cap-footer-cta" onClick={onClose}>
          Закрыть сравнение
        </button>
      </div>
    </div>
  );
};
