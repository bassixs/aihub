import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
  MAC_SPRING_POPOVER,
  MAC_SPRING_PRESS,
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

  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, topBarOpen);

  useEffect(() => {
    if (!topBarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setTopBarOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [topBarOpen, setTopBarOpen]);

  return (
    <>
      <div className="top-edge-hairline" aria-hidden="true" />
      <div className="top-edge-frost" aria-hidden="true" />

      <AnimatePresence>
        {topBarOpen && (
          <motion.div
            key="notch-backdrop"
            className="notch-dim-backdrop"
            data-testid="notch-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={macTransition(reducedMotion, { duration: 0.24, ease: MAC_EASE })}
            onClick={() => setTopBarOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <header className="top-notch-wrapper">
        <AnimatePresence initial={false}>
          {!topBarOpen ? (
            <motion.div
              key="notch-collapsed"
              className="notch-pill-shell"
              style={{ transformOrigin: 'top center' }}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
              transition={macTransition(reducedMotion, MAC_SPRING_POPOVER)}
            >
              <svg className="notch-fillet notch-fillet--left" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M0 0 H14 V14 C14 6 8 0 0 0 Z" fill="currentColor" />
              </svg>

              <motion.button
                type="button"
                className="top-notch-pill"
                data-testid="top-notch-trigger"
                aria-expanded="false"
                aria-label="Открыть верхнюю панель навигации"
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
                onClick={() => setTopBarOpen(true)}
              >
                <span>AIHub One</span>
              </motion.button>

              <svg className="notch-fillet notch-fillet--right" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M14 0 H0 V14 C0 6 6 0 14 0 Z" fill="currentColor" />
              </svg>
            </motion.div>
          ) : (
            <motion.div
              key="notch-expanded"
              className="notch-expanded-shell"
              style={{ transformOrigin: 'top center' }}
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.94 }}
              animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.94 }}
              transition={macTransition(reducedMotion, MAC_SPRING_POPOVER)}
            >
              <svg className="notch-fillet notch-fillet--left" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M0 0 H14 V14 C14 6 8 0 0 0 Z" fill="currentColor" />
              </svg>

              <div
                ref={panelRef}
                className="top-notch-panel"
                role="dialog"
                aria-modal="true"
                aria-label="Верхняя панель AIHub One"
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
                        {isActive && (
                          <motion.span
                            layoutId="notch-active-tab-pill"
                            className="notch-tab-pill-bg"
                            transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
                          />
                        )}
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
                  <AnimatePresence mode="wait" initial={false}>
                    {topBarSection === 'modes' && (
                      <motion.div
                        key="tab-modes"
                        className="notch-modes-bar"
                        role="group"
                        aria-label="Режимы платформы"
                        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={macTransition(reducedMotion, { duration: 0.16, ease: MAC_EASE })}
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
                              title={mode.available ? 'Текущий режим' : 'Недоступно в прототипе этапа 01'}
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
                      </motion.div>
                    )}

                    {topBarSection === 'balance' && (
                      <motion.div
                        key="tab-balance"
                        className="notch-info-box"
                        data-testid="notch-balance-view"
                        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={macTransition(reducedMotion, { duration: 0.16, ease: MAC_EASE })}
                      >
                        <div className="notch-stat-row">
                          <span>Текущий баланс</span>
                          <strong>0 фр</strong>
                        </div>
                        <p className="notch-note">
                          Биллинг не подключён. Запуски выполняются через тестовый адаптер без списания.
                        </p>
                      </motion.div>
                    )}

                    {topBarSection === 'settings' && (
                      <motion.div
                        key="tab-settings"
                        className="notch-info-box"
                        data-testid="notch-settings-view"
                        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={macTransition(reducedMotion, { duration: 0.16, ease: MAC_EASE })}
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
                                  {active && (
                                    <motion.span
                                      layoutId="notch-glow-seg"
                                      className="notch-seg-pill"
                                      transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
                                    />
                                  )}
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
                                  {active && (
                                    <motion.span
                                      layoutId="notch-motion-seg"
                                      className="notch-seg-pill"
                                      transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
                                    />
                                  )}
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
                                  {active && (
                                    <motion.span
                                      layoutId="notch-adapter-seg"
                                      className="notch-seg-pill"
                                      transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
                                    />
                                  )}
                                  <span className="notch-seg-label">{item.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {topBarSection === 'profile' && (
                      <motion.div
                        key="tab-profile"
                        className="notch-info-box"
                        data-testid="notch-profile-view"
                        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={macTransition(reducedMotion, { duration: 0.16, ease: MAC_EASE })}
                      >
                        <div className="notch-stat-row">
                          <span>Профиль</span>
                          <strong>Локальная среда</strong>
                        </div>
                        <p className="notch-note">
                          Проекты хранятся в localStorage, а медиавложения — в локальном IndexedDB.
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              <svg className="notch-fillet notch-fillet--right" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M14 0 H0 V14 C0 6 6 0 14 0 Z" fill="currentColor" />
              </svg>
            </motion.div>
          )}
        </AnimatePresence>
      </header>
    </>
  );
};
