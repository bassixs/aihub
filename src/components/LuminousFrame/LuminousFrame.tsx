import React from 'react';
import { LuminousState } from '../../types/project';

export interface LuminousFrameProps {
  state?: LuminousState;
  radius?: number | string;
  className?: string;
  children: React.ReactNode;
  showProcessingSurface?: boolean;
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  testId?: string;
}

/**
 * Переиспользуемая светящаяся стеклянная рамка и переливающаяся поверхность.
 * Поддерживает все 7 состояний (idle, hover, focus, processing, success, error, cancelled)
 * без использования радужных вращающихся градиентов.
 */
export const LuminousFrame: React.FC<LuminousFrameProps> = ({
  state = 'idle',
  radius = '26px',
  className = '',
  children,
  showProcessingSurface = false,
  onMouseEnter,
  onMouseLeave,
  testId,
}) => {
  const cssRadius = typeof radius === 'number' ? `${radius}px` : radius;

  return (
    <div
      className={`luminous-frame ${className}`.trim()}
      data-luminous-state={state}
      data-testid={testId}
      style={{ '--luminous-radius': cssRadius } as React.CSSProperties}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <span className="luminous-ambient" aria-hidden="true" />
      <span className="luminous-sheen-mask" aria-hidden="true">
        <span className="luminous-sheen-beam" />
      </span>
      <div className="luminous-content">
        {showProcessingSurface && state === 'processing' && (
          <div className="luminous-processing-surface" aria-hidden="true" />
        )}
        {children}
      </div>
    </div>
  );
};
