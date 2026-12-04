import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  animate,
  AnimatePresence,
  type AnimationPlaybackControls,
  motion,
  useMotionValue,
  useTransform,
} from 'motion/react';
import {
  Clapperboard,
  Layers,
  Settings,
  Sparkles,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useAppStore } from '../../store/useAppStore';
import { AppMode, GlowVariant, TopBarSection } from '../../types/project';
import {
  MAC_EASE,
  MAC_SPRING_MICRO,
  MAC_SPRING_NOTCH,
  macTransition,
} from '../../utils/motion';

const MODES: Array<{
  id: AppMode;
  label: string;
  available: boolean;
  icon: React.ReactNode;
}> = [
  { id: 'one', label: 'One', available: true, icon: <Sparkles size={13} /> },
  { id: 'canvas', label: 'Canvas Pro', available: false, icon: <Layers size={13} /> },
  { id: 'cut', label: 'Cut', available: false, icon: <Clapperboard size={13} /> },
];

const TABS: Array<{ id: TopBarSection; label: string; icon: React.ReactNode }> = [
  { id: 'modes', label: 'Режимы', icon: <Sparkles size={12} /> },
  { id: 'balance', label: 'Баланс', icon: <Wallet size={12} /> },
  { id: 'settings', label: 'Настройки', icon: <Settings size={12} /> },
  { id: 'profile', label: 'Профиль', icon: <User size={12} /> },
];

const GLOW_OPTIONS: Array<{ id: GlowVariant; label: string }> = [
  { id: 'soft', label: 'Воздушный' },
  { id: 'plumar', label: 'Стекло' },
  { id: 'vivid', label: 'Насыщенный' },
];

const COLLAPSED_WIDTH = 134;
const COLLAPSED_HEIGHT = 28;
const COLLAPSED_RADIUS = 15;
const EXPANDED_RADIUS = 22;
const DEFAULT_PANEL_HEIGHT = 116;
const PILL_FADE = { duration: 0.14, ease: MAC_EASE };

function calcExpandedNotchWidth(): number {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const maxAllowed = vw <= 380 ? vw - 16 : vw - 40;
  return Math.max(268, Math.min(460, maxAllowed));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const TopNotch: React.FC = () => {
  const topBarOpen = useAppStore(s => s.topBarOpen);
  const topBarSection = useAppStore(s => s.topBarSection);
  const activeMode = useAppStore(s => s.activeMode);
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const glowVariant = useAppStore(s => s.glowVariant);
  const adapterOutcomeMode = useAppStore(s => s.adapterOutcomeMode);

  const setTopBarOpen = useAppStore(s => s.setTopBarOpen);
  const setTopBarSection = useAppStore(s => s.setTopBarSection);
  const setActiveMode = useAppStore(s => s.setActiveMode);
  const setReducedMotion = useAppStore(s => s.setReducedMotion);
  const setGlowVariant = useAppStore(s => s.setGlowVariant);
  const setAdapterOutcomeMode = useAppStore(s => s.setAdapterOutcomeMode);

  const [expandedWidth, setExpandedWidth] = useState<number>(() => calcExpandedNotchWidth());
  const [panelHeight, setPanelHeight] = useState<number>(DEFAULT_PANEL_HEIGHT);
  const [isClosing, setIsClosing] = useState(false);
  const [showClosingPanel, setShowClosingPanel] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, topBarOpen);

  const isShellExpandedBox = topBarOpen || isClosing;
  const isPanelMounted = topBarOpen || showClosingPanel;
  const baseW = isShellExpandedBox ? expandedWidth : COLLAPSED_WIDTH;
  const baseH = isShellExpandedBox ? panelHeight : COLLAPSED_HEIGHT;

  const baseWRef = useRef(baseW);
  const baseHRef = useRef(baseH);
  baseWRef.current = baseW;
  baseHRef.current = baseH;

  const scaleX = useMotionValue(1);
  const scaleY = useMotionValue(1);
  const triggerOpacity = useMotionValue(topBarOpen ? 0 : 1);
  const leftFilletX = useTransform(scaleX, sx => (baseWRef.current * (1 - sx)) / 2);
  const rightFilletX = useTransform(scaleX, sx => -(baseWRef.current * (1 - sx)) / 2);

  const lastVisualSizeRef = useRef({ w: COLLAPSED_WIDTH, h: COLLAPSED_HEIGHT });
  const prevTopBarOpenRef = useRef(false);
  const activeAnimsRef = useRef<AnimationPlaybackControls[]>([]);
  const panelHideTimerRef = useRef<number | null>(null);
  const closeFallbackTimerRef = useRef<number | null>(null);

  const stopActiveAnimations = useCallback(() => {
    for (const anim of activeAnimsRef.current) {
      anim.stop();
    }
    activeAnimsRef.current = [];
  }, []);

  const clearCloseTimers = useCallback(() => {
    if (panelHideTimerRef.current !== null) {
      window.clearTimeout(panelHideTimerRef.current);
      panelHideTimerRef.current = null;
    }
    if (closeFallbackTimerRef.current !== null) {
      window.clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }
  }, []);

  const settleClosedNow = useCallback(() => {
    stopActiveAnimations();
    clearCloseTimers();
    baseWRef.current = COLLAPSED_WIDTH;
    baseHRef.current = COLLAPSED_HEIGHT;
    scaleX.set(1);
    scaleY.set(1);
    triggerOpacity.jump(1);
    lastVisualSizeRef.current = { w: COLLAPSED_WIDTH, h: COLLAPSED_HEIGHT };
    setIsClosing(false);
    setShowClosingPanel(false);
    setIsAnimating(false);
  }, [clearCloseTimers, scaleX, scaleY, stopActiveAnimations, triggerOpacity]);

  useEffect(() => {
    const syncVisual = () => {
      lastVisualSizeRef.current = {
        w: baseWRef.current * scaleX.get(),
        h: baseHRef.current * scaleY.get(),
      };
    };
    const unsubX = scaleX.on('change', syncVisual);
    const unsubY = scaleY.on('change', syncVisual);
    return () => {
      unsubX();
      unsubY();
    };
  }, [scaleX, scaleY]);

  useEffect(() => {
    const onResize = () => setExpandedWidth(calcExpandedNotchWidth());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!topBarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setTopBarOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [topBarOpen, setTopBarOpen]);

  useLayoutEffect(() => {
    const prevOpen = prevTopBarOpenRef.current;
    prevTopBarOpenRef.current = topBarOpen;

    if (topBarOpen) {
      clearCloseTimers();
      const rawH = panelRef.current?.offsetHeight ?? 0;
      const measuredH = rawH > 0 ? Math.max(88, rawH) : panelHeight;

      if (!prevOpen) {
        stopActiveAnimations();
        triggerOpacity.jump(0);
        const { w: fromW, h: fromH } = lastVisualSizeRef.current;

        baseWRef.current = expandedWidth;
        baseHRef.current = measuredH;
        if (measuredH !== panelHeight) {
          setPanelHeight(measuredH);
        }
        setIsClosing(true);
        setShowClosingPanel(true);

        if (reducedMotion) {
          scaleX.set(1);
          scaleY.set(1);
          lastVisualSizeRef.current = { w: expandedWidth, h: measuredH };
          setIsAnimating(false);
          return;
        }

        const startSx = clamp(fromW / Math.max(1, expandedWidth), 0.12, 1);
        const startSy = clamp(fromH / Math.max(1, measuredH), 0.12, 1);
        scaleX.set(startSx);
        scaleY.set(startSy);
        lastVisualSizeRef.current = { w: fromW, h: fromH };
        setIsAnimating(true);

        const animX = animate(scaleX, 1, MAC_SPRING_NOTCH);
        const animY = animate(scaleY, 1, MAC_SPRING_NOTCH);
        activeAnimsRef.current = [animX, animY];

        Promise.all([animX.finished, animY.finished])
          .then(() => {
            if (useAppStore.getState().topBarOpen) {
              setIsAnimating(false);
            }
          })
          .catch(() => {});
        return;
      }

      if (measuredH !== baseHRef.current) {
        const prevVisualH = lastVisualSizeRef.current.h;
        baseHRef.current = measuredH;
        setPanelHeight(measuredH);

        if (reducedMotion) {
          scaleY.set(1);
          lastVisualSizeRef.current = { w: baseWRef.current * scaleX.get(), h: measuredH };
        } else {
          const startSy = clamp(prevVisualH / Math.max(1, measuredH), 0.25, 2.5);
          scaleY.set(startSy);
          setIsAnimating(true);
          const animY = animate(scaleY, 1, MAC_SPRING_MICRO);
          activeAnimsRef.current.push(animY);
          animY.finished
            .then(() => {
              if (useAppStore.getState().topBarOpen) {
                setIsAnimating(false);
              }
            })
            .catch(() => {});
        }
      }
      return;
    }

    // Закрытие или уборка после переключения в reducedMotion
    if (!prevOpen) {
      if (reducedMotion && (isClosing || showClosingPanel)) {
        settleClosedNow();
      }
      return;
    }

    if (reducedMotion) {
      settleClosedNow();
      return;
    }

    stopActiveAnimations();
    clearCloseTimers();

    setIsClosing(true);
    setShowClosingPanel(true);
    setIsAnimating(true);

    panelHideTimerRef.current = window.setTimeout(() => {
      if (!useAppStore.getState().topBarOpen) {
        setShowClosingPanel(false);
      }
    }, 110);

    const targetSx = COLLAPSED_WIDTH / Math.max(1, expandedWidth);
    const targetSy = COLLAPSED_HEIGHT / Math.max(1, baseHRef.current);

    // The trigger fade completes with the close, including when Chromium delays painting.
    const closingAnimations = [
      animate(scaleX, targetSx, MAC_SPRING_NOTCH),
      animate(scaleY, targetSy, MAC_SPRING_NOTCH),
    ];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      triggerOpacity.jump(1);
    } else {
      closingAnimations.push(animate(triggerOpacity, 1, PILL_FADE));
    }
    activeAnimsRef.current = closingAnimations;

    Promise.all(closingAnimations.map(animation => animation.finished))
      .then(() => {
        if (activeAnimsRef.current === closingAnimations && !useAppStore.getState().topBarOpen) {
          settleClosedNow();
        }
      })
      .catch(() => {});

    // Жёсткий страховочный сброс гарантирует отсутствие зависшего чёрного блока
    closeFallbackTimerRef.current = window.setTimeout(() => {
      if (!useAppStore.getState().topBarOpen) {
        settleClosedNow();
      }
    }, 400);
  }, [
    topBarOpen,
    topBarSection,
    expandedWidth,
    reducedMotion,
    panelHeight,
    isClosing,
    showClosingPanel,
    scaleX,
    scaleY,
    triggerOpacity,
    clearCloseTimers,
    settleClosedNow,
    stopActiveAnimations,
  ]);

  useEffect(() => {
    return () => {
      stopActiveAnimations();
      clearCloseTimers();
    };
  }, [clearCloseTimers, stopActiveAnimations]);

  let morphRadius = `0 0 ${COLLAPSED_RADIUS}px ${COLLAPSED_RADIUS}px`;
  if (topBarOpen) {
    morphRadius = `0 0 ${EXPANDED_RADIUS}px ${EXPANDED_RADIUS}px`;
  } else if (isClosing) {
    const targetSx = COLLAPSED_WIDTH / Math.max(1, expandedWidth);
    const targetSy = COLLAPSED_HEIGHT / Math.max(1, panelHeight);
    const rx = Math.round(COLLAPSED_RADIUS / Math.max(0.1, targetSx));
    const ry = Math.round(COLLAPSED_RADIUS / Math.max(0.1, targetSy));
    morphRadius = `0 0 ${rx}px ${rx}px / 0 0 ${ry}px ${ry}px`;
  }

  return (
    <>
      <div className="top-edge-frost" aria-hidden="true" />

      <AnimatePresence>
        {topBarOpen && (
          <motion.div
            key="notch-backdrop"
            className="notch-dim-backdrop"
            data-testid="notch-backdrop"
            style={{ pointerEvents: topBarOpen ? 'auto' : 'none' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={macTransition(reducedMotion, { duration: 0.2, ease: MAC_EASE })}
            onClick={() => setTopBarOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <header className={`top-notch-wrapper ${topBarOpen ? 'top-notch-wrapper--open' : ''}`}>
        <div
          className={`notch-unified-shell ${topBarOpen ? 'notch-unified-shell--open' : ''}`}
        >
          <motion.svg
            className="notch-fillet notch-fillet--left"
            viewBox="0 0 10 10"
            aria-hidden="true"
            style={{ x: leftFilletX }}
          >
            <path d="M0 0 H10 V10 C10 4.5 5.5 0 0 0 Z" fill="currentColor" />
          </motion.svg>

          <div className="top-notch-stage" style={{ width: baseW, height: baseH }}>
            {/* Масштабируемая GPU-оболочка: scaleX + scaleY без перерасчёта layout */}
            <motion.div
              className={[
                'top-notch-morph',
                topBarOpen ? 'top-notch-morph--expanded' : '',
                isAnimating ? 'top-notch-morph--animating' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-testid="top-notch-morph"
              style={{
                scaleX,
                scaleY,
                transformOrigin: 'top center',
                borderRadius: morphRadius,
                transition: !isShellExpandedBox ? 'none' : undefined,
              }}
            />

            <motion.button
              type="button"
              className={`top-notch-pill ${topBarOpen ? 'top-notch-pill--hidden' : ''}`}
              style={{ opacity: triggerOpacity }}
              data-testid="top-notch-trigger"
              aria-expanded={topBarOpen}
              aria-hidden={topBarOpen}
              tabIndex={topBarOpen ? -1 : 0}
              aria-label="Открыть верхнюю панель навигации"
              onClick={() => setTopBarOpen(true)}
            >
              <span>Nova One</span>
            </motion.button>

            {isPanelMounted && (
              <div
                ref={panelRef}
                className={`top-notch-panel ${!topBarOpen ? 'top-notch-panel--closing' : ''}`}
                style={{ width: expandedWidth }}
                role="dialog"
                aria-modal={topBarOpen}
                aria-label="Верхняя панель Nova One"
                data-testid="top-notch-panel"
                tabIndex={-1}
              >
                <nav className="notch-nav-row" aria-label="Разделы верхней панели">
                  {TABS.map(tab => {
                    const isActive = topBarSection === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        className={`notch-tab ${isActive ? 'notch-tab--active' : ''}`}
                        data-testid={`notch-tab-${tab.id}`}
                        onClick={() => setTopBarSection(tab.id)}
                      >
                        <span className="notch-tab-inner">
                          {tab.icon}
                          <span>{tab.label}</span>
                        </span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    className="notch-close-btn"
                    aria-label="Свернуть панель"
                    data-testid="notch-close"
                    onClick={() => setTopBarOpen(false)}
                  >
                    <X size={14} />
                  </button>
                </nav>

                <div className="notch-body">
                  {topBarSection === 'modes' && (
                    <div
                      key="tab-modes"
                      className="notch-modes-bar"
                      role="group"
                      aria-label="Режимы платформы"
                    >
                      {MODES.map(mode => {
                        const isActive = activeMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            disabled={!mode.available}
                            aria-disabled={!mode.available}
                            data-testid={`mode-option-${mode.id}`}
                            title={
                              mode.available
                                ? 'Текущий режим'
                                : 'Недоступно в прототипе этапа 01'
                            }
                            className={[
                              'notch-mode-pill',
                              isActive ? 'notch-mode-pill--active' : '',
                              !mode.available ? 'notch-mode-pill--disabled' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            onClick={() => {
                              if (mode.available) setActiveMode(mode.id);
                            }}
                          >
                            {mode.icon}
                            <span>{mode.label}</span>
                            {!mode.available && <span className="notch-soon-tag">скоро</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {topBarSection === 'balance' && (
                    <div
                      key="tab-balance"
                      className="notch-info-box"
                      data-testid="notch-balance-view"
                    >
                      <div className="notch-stat-row">
                        <span>Текущий баланс</span>
                        <strong>0 фр</strong>
                      </div>
                      <p className="notch-note">
                        Биллинг не подключён. Запуски выполняются через тестовый адаптер без списания.
                      </p>
                    </div>
                  )}

                  {topBarSection === 'settings' && (
                    <div
                      key="tab-settings"
                      className="notch-info-box"
                      data-testid="notch-settings-view"
                    >
                      <div className="notch-setting-row">
                        <div>
                          <div className="notch-setting-title">Характер свечения</div>
                          <div className="notch-setting-sub">LuminousFrame 2.0</div>
                        </div>
                        <div className="notch-segmented">
                          {GLOW_OPTIONS.map(opt => {
                            const active = glowVariant === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={active ? 'active' : ''}
                                data-testid={`glow-variant-${opt.id}`}
                                onClick={() => setGlowVariant(opt.id)}
                              >
                                <span className="notch-seg-label">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="notch-setting-row">
                        <div>
                          <div className="notch-setting-title">Анимации</div>
                          <div className="notch-setting-sub">Учёт prefers-reduced-motion</div>
                        </div>
                        <div className="notch-segmented">
                          {[
                            { id: false, label: 'Обычно' },
                            { id: true, label: 'Минимум' },
                          ].map(item => {
                            const active = reducedMotion === item.id;
                            return (
                              <button
                                key={item.label}
                                type="button"
                                className={active ? 'active' : ''}
                                onClick={() => setReducedMotion(item.id)}
                              >
                                <span className="notch-seg-label">{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="notch-setting-row">
                        <div>
                          <div className="notch-setting-title">Тестовый адаптер</div>
                          <div className="notch-setting-sub">Сценарий ответа</div>
                        </div>
                        <div className="notch-segmented">
                          {[
                            { id: 'success' as const, label: 'Успех' },
                            { id: 'error' as const, label: 'Ошибка' },
                          ].map(item => {
                            const active = adapterOutcomeMode === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className={active ? 'active' : ''}
                                data-testid={`adapter-mode-${item.id}`}
                                onClick={() => setAdapterOutcomeMode(item.id)}
                              >
                                <span className="notch-seg-label">{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {topBarSection === 'profile' && (
                    <div
                      key="tab-profile"
                      className="notch-info-box"
                      data-testid="notch-profile-view"
                    >
                      <div className="notch-stat-row">
                        <span>Профиль</span>
                        <strong>Локальная среда</strong>
                      </div>
                      <p className="notch-note">
                        Проекты хранятся в localStorage, а медиавложения — в локальном IndexedDB.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <motion.svg
            className="notch-fillet notch-fillet--right"
            viewBox="0 0 10 10"
            aria-hidden="true"
            style={{ x: rightFilletX }}
          >
            <path d="M10 0 H0 V10 C0 4.5 4.5 0 10 0 Z" fill="currentColor" />
          </motion.svg>
        </div>
      </header>
    </>
  );
};
