import React, { useEffect, useRef } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { LuminousState } from '../../types/project';
import { createOrganicGlowController, OrganicGlowController } from '../../utils/organicGlow';

export interface LuminousFrameProps {
  state?: LuminousState;
  radius?: number | string;
  variant?: 'composer' | 'overlay' | 'result';
  className?: string;
  children: React.ReactNode;
  showProcessingSurface?: boolean;
  paused?: boolean;
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  testId?: string;
}

/**
 * LuminousFrame 2.0 (Stage 01.4 — Zero-Blur Liquid Glass).
 * Использует готовые многоступенчатые радиальные градиенты (без затратных CSS filter: blur),
 * единый общий rAF-планировщик и авто-паузу при скрытии/перекрытии/анимации окна.
 */
export const LuminousFrame: React.FC<LuminousFrameProps> = ({
  state = 'idle',
  radius = '28px',
  variant = 'composer',
  className = '',
  children,
  showProcessingSurface = false,
  paused = false,
  onMouseEnter,
  onMouseLeave,
  testId,
}) => {
  const reducedMotion = useAppStore(s => s.reducedMotion);

  const frameRef = useRef<HTMLDivElement>(null);
  const orbRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const causticRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const flowRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const controllerRef = useRef<OrganicGlowController | null>(null);

  useEffect(() => {
    const controller = createOrganicGlowController(
      {
        container: frameRef.current,
        orbs: orbRefs.current,
        caustics: causticRefs.current,
        flows: flowRefs.current,
      },
      state,
      reducedMotion,
      paused
    );
    controllerRef.current = controller;
    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setState(state);
  }, [state]);

  useEffect(() => {
    controllerRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    controllerRef.current?.setPaused(paused);
  }, [paused]);

  const showSurface = showProcessingSurface && state === 'processing';

  useEffect(() => {
    controllerRef.current?.setFlows(showSurface ? flowRefs.current : []);
  }, [showSurface]);

  const cssRadius = typeof radius === 'number' ? `${radius}px` : radius;
  const variantClass =
    variant === 'overlay'
      ? 'luminous-frame--overlay'
      : variant === 'result'
        ? 'luminous-frame--result'
        : '';

  return (
    <div
      ref={frameRef}
      className={`luminous-frame ${variantClass} ${className}`.trim()}
      data-luminous-state={state}
      data-testid={testId}
      style={{ '--luminous-radius': cssRadius } as React.CSSProperties}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="luminous-ambient" aria-hidden="true">
        {[0, 1].map(idx => (
          <span
            key={idx}
            ref={el => {
              orbRefs.current[idx] = el;
            }}
            className={`luminous-orb luminous-orb--${idx + 1}`}
          />
        ))}
      </div>

      <span className="luminous-sheen-mask" aria-hidden="true">
        <span
          ref={el => {
            causticRefs.current[0] = el;
          }}
          className="luminous-caustic luminous-caustic--1"
        />
      </span>

      <div className="luminous-content">
        <span className="luminous-inner-refract" aria-hidden="true" />
        {showSurface && (
          <div className="luminous-processing-surface" aria-hidden="true">
            <span
              ref={el => {
                flowRefs.current[0] = el;
              }}
              className="luminous-processing-wave"
            />
          </div>
        )}
        {children}
      </div>
    </div>
  );
};
