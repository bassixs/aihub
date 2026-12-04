import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { TopNotch } from '../components/TopNotch/TopNotch';
import { useAppStore } from '../store/useAppStore';
import { resetPerformanceGovernor, setPerformanceTier } from '../utils/performanceGovernor';

describe('TopNotch — Stage 01.5 Notch Polish & Motion Stability', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPerformanceGovernor();
    useAppStore.setState({
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: false,
      glowVariant: 'plumar',
      adapterOutcomeMode: 'success',
      projects: [],
      draftsByProjectId: {},
      activeProjectId: null,
      searchQuery: '',
      storageWarning: null,
      storageStatus: 'ready',
    });
  });

  afterEach(() => {
    resetPerformanceGovernor();
  });

  it('removes top horizontal hairline bar and renders compact rounded central pill with Nova One', () => {
    const { container } = render(<TopNotch />);

    expect(container.querySelector('.top-edge-hairline')).not.toBeInTheDocument();

    const trigger = screen.getByTestId('top-notch-trigger');
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveTextContent('Nova One');
    expect(trigger).not.toHaveClass('top-notch-pill--hidden');
    expect(screen.queryByTestId('top-notch-panel')).not.toBeInTheDocument();

    const stage = container.querySelector<HTMLElement>('.top-notch-stage');
    expect(stage?.style.width).toBe('134px');
    expect(stage?.style.height).toBe('28px');

    const morph = screen.getByTestId('top-notch-morph');
    expect(morph.style.borderRadius).toBe('0 0 15px 15px');
  });

  it('completes 35 consecutive open/close cycles across tabs and close triggers without stuck black block', async () => {
    const user = userEvent.setup();
    const { container } = render(<TopNotch />);
    const tabs: Array<'modes' | 'balance' | 'settings' | 'profile'> = [
      'modes',
      'balance',
      'settings',
      'profile',
    ];

    for (let i = 0; i < 35; i++) {
      await user.click(screen.getByTestId('top-notch-trigger'));
      const panel = await screen.findByTestId('top-notch-panel');
      expect(panel).toBeInTheDocument();

      const nextTab = tabs[i % tabs.length];
      await user.click(screen.getByTestId(`notch-tab-${nextTab}`));

      if (i % 3 === 0) {
        await user.click(screen.getByTestId('notch-close'));
      } else if (i % 3 === 1) {
        await user.click(screen.getByTestId('notch-backdrop'));
      } else {
        await user.keyboard('{Escape}');
      }

      await waitFor(
        () => {
          expect(screen.queryByTestId('top-notch-panel')).not.toBeInTheDocument();
          const stage = container.querySelector<HTMLElement>('.top-notch-stage');
          expect(stage?.style.width).toBe('134px');
          expect(stage?.style.height).toBe('28px');
        },
        { timeout: 1200 }
      );
      expect(screen.getByTestId('top-notch-trigger')).not.toHaveClass('top-notch-pill--hidden');
    }
  }, 30_000);

  it('closes TopNotch first on Escape and outside click when opened over ProjectOverlay', async () => {
    const user = userEvent.setup();
    useAppStore.setState({ reducedMotion: true });
    render(<App />);

    await user.type(screen.getByTestId('home-prompt-input'), 'Стеклянный купол');
    await user.click(screen.getByTestId('home-submit-btn'));
    expect(screen.getByTestId('project-overlay')).toBeInTheDocument();

    // Открываем чёлку поверх рабочего окна и закрываем через Escape
    await user.click(screen.getByTestId('top-notch-trigger'));
    expect(screen.getByTestId('top-notch-panel')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByTestId('top-notch-panel')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('project-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('top-notch-trigger')).not.toHaveClass('top-notch-pill--hidden');

    // Повторное открытие и закрытие кликом вне панели сохраняет проект открытым
    await user.click(screen.getByTestId('top-notch-trigger'));
    expect(screen.getByTestId('top-notch-panel')).toBeInTheDocument();
    await user.click(screen.getByTestId('notch-backdrop'));

    await waitFor(() => {
      expect(screen.queryByTestId('top-notch-panel')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('project-overlay')).toBeInTheDocument();
  });

  it('maintains collapsed size and Nova One label across high, balanced, lite tiers and reduced-motion', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);

    for (const tier of ['high', 'balanced', 'lite'] as const) {
      act(() => {
        setPerformanceTier(tier);
      });
      expect(container.querySelector('.app-shell')).toHaveAttribute('data-perf-tier', tier);

      await user.click(screen.getByTestId('top-notch-trigger'));
      await user.click(screen.getByTestId('notch-tab-settings'));
      await user.click(screen.getByRole('button', { name: 'Минимум' }));
      await user.click(screen.getByTestId('notch-close'));

      await waitFor(() => {
        expect(screen.queryByTestId('top-notch-panel')).not.toBeInTheDocument();
      });

      const stage = container.querySelector<HTMLElement>('.top-notch-stage');
      expect(stage?.style.width).toBe('134px');
      expect(stage?.style.height).toBe('28px');
      expect(screen.getByTestId('top-notch-trigger')).not.toHaveClass('top-notch-pill--hidden');
      expect(screen.getByTestId('top-notch-trigger')).toHaveTextContent('Nova One');

      // Возвращаем обычный режим анимации для следующего цикла
      await user.click(screen.getByTestId('top-notch-trigger'));
      await user.click(screen.getByTestId('notch-tab-settings'));
      await user.click(screen.getByRole('button', { name: 'Обычно' }));
      await user.click(screen.getByTestId('notch-close'));

      await waitFor(() => {
        expect(screen.queryByTestId('top-notch-panel')).not.toBeInTheDocument();
      });
    }
  });
});
