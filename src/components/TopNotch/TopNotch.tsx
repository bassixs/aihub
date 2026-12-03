import React, { useEffect, useRef } from 'react';
import {
  ChevronDown,
  Clapperboard,
  Layers,
  Settings,
  Sparkles,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { AppMode, TopBarSection } from '../../types/project';

const MODES: Array<{
  id: AppMode;
  title: string;
  desc: string;
  available: boolean;
  icon: React.ReactNode;
}> = [
  {
    id: 'one',
    title: 'AIHub One',
    desc: 'Единая среда: диалог и генерация контента',
    available: true,
    icon: <Sparkles size={14} />,
  },
  {
    id: 'canvas',
    title: 'Canvas Pro',
    desc: 'Нодовый редактор пайплайнов',
    available: false,
    icon: <Layers size={14} />,
  },
  {
    id: 'cut',
    title: 'Cut',
    desc: 'Видеомонтаж и таймлайн',
    available: false,
    icon: <Clapperboard size={14} />,
  },
];

const TABS: Array<{ id: TopBarSection; label: string; icon: React.ReactNode }> = [
  { id: 'modes', label: 'Режимы', icon: <Sparkles size={13} /> },
  { id: 'balance', label: 'Баланс', icon: <Wallet size={13} /> },
  { id: 'settings', label: 'Настройки', icon: <Settings size={13} /> },
  { id: 'profile', label: 'Профиль', icon: <User size={13} /> },
];

export const TopNotch: React.FC = () => {
  const topBarOpen = useAppStore(s => s.topBarOpen);
  const topBarSection = useAppStore(s => s.topBarSection);
  const activeMode = useAppStore(s => s.activeMode);
  const reducedMotion = useAppStore(s => s.reducedMotion);
  const adapterOutcomeMode = useAppStore(s => s.adapterOutcomeMode);

  const setTopBarOpen = useAppStore(s => s.setTopBarOpen);
  const setTopBarSection = useAppStore(s => s.setTopBarSection);
  const setActiveMode = useAppStore(s => s.setActiveMode);
  const setReducedMotion = useAppStore(s => s.setReducedMotion);
  const setAdapterOutcomeMode = useAppStore(s => s.setAdapterOutcomeMode);

  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!topBarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTopBarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [topBarOpen, setTopBarOpen]);

  return (
    <>
      {topBarOpen && (
        <div
          className="notch-dim-backdrop"
          data-testid="notch-backdrop"
          onClick={() => setTopBarOpen(false)}
          aria-hidden="true"
        />
      )}

      <header className="top-notch-wrapper" ref={wrapperRef}>
        {!topBarOpen ? (
          <button
            type="button"
            className="top-notch-pill"
            data-testid="top-notch-trigger"
            aria-expanded="false"
            aria-label="Открыть верхнюю панель навигации"
            onClick={() => setTopBarOpen(true)}
          >
            <span className="top-notch-dot" aria-hidden="true" />
            <span>AIHub One</span>
            <ChevronDown size={14} opacity={0.75} />
          </button>
        ) : (
          <div
            className="top-notch-panel"
            role="region"
            aria-label="Верхняя панель AIHub One"
            data-testid="top-notch-panel"
          >
            <nav className="notch-nav-row" aria-label="Разделы верхней панели">
              {TABS.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  className={`notch-tab ${topBarSection === tab.id ? 'notch-tab--active' : ''}`}
                  data-testid={`notch-tab-${tab.id}`}
                  onClick={() => setTopBarSection(tab.id)}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
              <button
                type="button"
                className="notch-close-btn"
                aria-label="Свернуть панель"
                data-testid="notch-close"
                onClick={() => setTopBarOpen(false)}
              >
                <X size={15} />
              </button>
            </nav>

            <div className="notch-body">
              {topBarSection === 'modes' && (
                <div className="notch-modes-grid">
                  {MODES.map(mode => {
                    const isActive = activeMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={!mode.available}
                        aria-disabled={!mode.available}
                        data-testid={`mode-option-${mode.id}`}
                        className={[
                          'notch-mode-card',
                          isActive ? 'notch-mode-card--active' : '',
                          !mode.available ? 'notch-mode-card--disabled' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => {
                          if (mode.available) setActiveMode(mode.id);
                        }}
                      >
                        <div className="notch-mode-head">
                          <span className="notch-mode-title">
                            {mode.icon}
                            <span>{mode.title}</span>
                          </span>
                          {!mode.available && <span className="notch-mode-badge">Скоро</span>}
                        </div>
                        <span className="notch-mode-desc">
                          {mode.available ? mode.desc : `${mode.desc} · недоступно на этапе прототипа`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {topBarSection === 'balance' && (
                <div className="notch-info-box" data-testid="notch-balance-view">
                  <div className="notch-stat-row">
                    <span>Текущий баланс</span>
                    <strong>0 фр</strong>
                  </div>
                  <p className="notch-note">
                    Биллинг и пополнение пока не подключены. На текущем этапе все запуски идут через
                    локальный тестовый адаптер без списания средств.
                  </p>
                </div>
              )}

              {topBarSection === 'settings' && (
                <div className="notch-info-box" data-testid="notch-settings-view">
                  <div className="notch-setting-row">
                    <div>
                      <div className="notch-setting-title">Снижение анимаций</div>
                      <div className="notch-setting-sub">Отключает непрерывные переливы стекла</div>
                    </div>
                    <div className="notch-segmented">
                      <button
                        type="button"
                        className={!reducedMotion ? 'active' : ''}
                        onClick={() => setReducedMotion(false)}
                      >
                        Обычно
                      </button>
                      <button
                        type="button"
                        className={reducedMotion ? 'active' : ''}
                        onClick={() => setReducedMotion(true)}
                      >
                        Минимум
                      </button>
                    </div>
                  </div>

                  <div className="notch-setting-row">
                    <div>
                      <div className="notch-setting-title">Сценарий тестового адаптера</div>
                      <div className="notch-setting-sub">Для демонстрации состояний генерации</div>
                    </div>
                    <div className="notch-segmented">
                      <button
                        type="button"
                        className={adapterOutcomeMode === 'success' ? 'active' : ''}
                        data-testid="adapter-mode-success"
                        onClick={() => setAdapterOutcomeMode('success')}
                      >
                        Успех
                      </button>
                      <button
                        type="button"
                        className={adapterOutcomeMode === 'error' ? 'active' : ''}
                        data-testid="adapter-mode-error"
                        onClick={() => setAdapterOutcomeMode('error')}
                      >
                        Ошибка
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {topBarSection === 'profile' && (
                <div className="notch-info-box" data-testid="notch-profile-view">
                  <div className="notch-stat-row">
                    <span>Рабочая среда</span>
                    <strong>Локальный профиль</strong>
                  </div>
                  <p className="notch-note">
                    Проекты сохраняются в вашем браузере (`localStorage`). Серверная авторизация и
                    облачная синхронизация будут добавлены на следующем этапе.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </header>
    </>
  );
};
