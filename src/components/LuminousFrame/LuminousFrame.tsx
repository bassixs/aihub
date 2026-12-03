import React from 'react';
import { LuminousState } from '../../types/project';

export interface LuminousFrameProps {
  state?: LuminousState;
  radius?: number | string;
  variant?: 'composer' | 'overlay' | 'result';
  className?: string;
  children: React.ReactNode;
  showProcessingSurface?: boolean;
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  testId?: string;
}

/**
 * LuminousFrame 2.0 — Переиспользуемая объёмная стеклянная рамка и поверхность.
 * Поддерживает 7 состояний (idle, hover, focus, processing, success, error, cancelled)
 * и три характера свечения (soft, plumar, vivid) через data-glow-variant на корневом контейнере.
 */
export const LuminousFrame: React.FC<LuminousFrameProps> = ({
  state = 'idle',
  radius = '28px',
  variant = 'composer',
  className = '',
  children,
  showProcessingSurface = false,
  onMouseEnter,
  onMouseLeave,
  testId,
}) => {
  const cssRadius = typeof radius === 'number' ? `${radius}px` : radius;
  const variantClass =
    variant === 'overlay'
      ? 'luminous-frame--overlay'
      : variant === 'result'
        ? 'luminous-frame--result'
        : '';

  return (
    <div
      className={`luminous-frame ${variantClass} ${className}`.trim()}
      data-luminous-state={state}
      data-testid={testId}
      style={{ '--luminous-radius': cssRadius } as React.CSSProperties}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="luminous-ambient" aria-hidden="true">
        <span className="luminous-orb luminous-orb--a" />
        <span className="luminous-orb luminous-orb--b" />
        <span className="luminous-orb luminous-orb--c" />
      </div>

      <span className="luminous-sheen-mask" aria-hidden="true">
        <span className="luminous-sheen-beam" />
        <span className="luminous-sheen-counter" />
      </span>

      <div className="luminous-content">
        <span className="luminous-inner-refract" aria-hidden="true" />
        {showProcessingSurface && state === 'processing' && (
          <div className="luminous-processing-surface" aria-hidden="true">
            <span className="luminous-processing-halo" />
            <span className="luminous-processing-wave" />
          </div>
        )}
        {children}
      </div>
    </div>
  );
};
