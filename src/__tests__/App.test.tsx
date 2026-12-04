import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { useAppStore } from '../store/useAppStore';

describe('App — Stage 01.2 Unified Composer, Glow Presets & Regressions', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: true,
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

  it('hides "Мои проекты" completely when there are zero projects', () => {
    render(<App />);
    expect(screen.queryByTestId('projects-section')).not.toBeInTheDocument();
  });

  it('renders unified PromptComposer without divider strip and switches frame to focus', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);

    expect(container.querySelector('.composer-drop-footer')).not.toBeInTheDocument();
    expect(container.querySelector('.composer-toolbar')).toBeInTheDocument();

    const frame = screen.getByTestId('home-composer-frame');
    expect(frame).toHaveAttribute('data-luminous-state', 'idle');

    const textarea = screen.getByTestId('home-prompt-input');
    await user.click(textarea);
    expect(frame).toHaveAttribute('data-luminous-state', 'focus');
  });

  it('renders 3 selectable glow variants in TopNotch settings and compact horizontal mode pills', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('top-notch-trigger'));
    expect(screen.getByTestId('mode-option-one')).toBeInTheDocument();
    expect(screen.getByTestId('mode-option-canvas')).toBeDisabled();
    expect(screen.getByTestId('mode-option-cut')).toBeDisabled();

    await user.click(screen.getByTestId('notch-tab-settings'));
    expect(screen.getByTestId('glow-variant-soft')).toBeInTheDocument();
    expect(screen.getByTestId('glow-variant-plumar')).toBeInTheDocument();
    expect(screen.getByTestId('glow-variant-vivid')).toBeInTheDocument();

    await user.click(screen.getByTestId('glow-variant-soft'));
    expect(document.querySelector('.app-shell')).toHaveAttribute('data-glow-variant', 'soft');
  });

  it('V2-009: quick action preserves typed prompt and attached files', async () => {
    const user = userEvent.setup();
    render(<App />);

    const file = new File(['abc'], 'sample.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('home-file-input'), file);
    await user.type(screen.getByTestId('home-prompt-input'), 'Неоновый город');
    await user.click(screen.getByTestId('quick-action-video'));

    expect(screen.getByTestId('project-overlay')).toBeInTheDocument();
    expect(screen.getAllByText(/Создать видео: Неоновый город/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('sample.png')).toBeInTheDocument();
  });

  it('V2-005 & V2-010: requires confirmation before deleting project and respects Escape layering', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByTestId('home-prompt-input'), 'Тест удаления');
    await user.click(screen.getByTestId('home-submit-btn'));

    await waitFor(
      () => {
        expect(screen.getByTestId('generation-result-image')).toBeInTheDocument();
      },
      { timeout: 4000 }
    );

    // Открываем Popover, Escape должен закрыть сначала Popover, а не окно проекта
    await user.click(screen.getByTestId('model-selector-btn'));
    expect(screen.getByTestId('capabilities-popover')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('capabilities-popover')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('project-overlay')).toBeInTheDocument();

    // Удаление требует ConfirmDialog
    await user.click(screen.getByTestId('overlay-delete-btn'));
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();

    // Отмена сохраняет проект
    await user.click(screen.getByTestId('confirm-cancel-btn'));
    expect(useAppStore.getState().projects).toHaveLength(1);

    // Подтверждение удаляет проект
    await user.click(screen.getByTestId('overlay-delete-btn'));
    await user.click(screen.getByTestId('confirm-accept-btn'));
    expect(useAppStore.getState().projects).toHaveLength(0);
  });
});
