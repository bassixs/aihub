import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { useAppStore } from '../store/useAppStore';

describe('App — Stage 01.1 Design Polish & Regression Suite', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      projects: [],
      activeProjectId: null,
      draftsByProjectId: {},
      searchQuery: '',
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: true,
      glowVariant: 'plumar',
      adapterOutcomeMode: 'success',
      stepDelayMs: 10,
      storageWarning: null,
    });
  });

  it('hides "Мои проекты" completely when there are zero projects', () => {
    render(<App />);
    expect(screen.getByText('Всё начинается с твоей идеи')).toBeInTheDocument();
    expect(screen.queryByTestId('projects-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-status')).not.toBeInTheDocument();
  });

  it('renders 3 selectable glow variants in TopNotch settings and compact horizontal mode pills', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('top-notch-trigger'));
    expect(screen.getByTestId('mode-option-one')).toBeEnabled();
    expect(screen.getByTestId('mode-option-canvas')).toBeDisabled();
    expect(screen.getByTestId('mode-option-cut')).toBeDisabled();

    await user.click(screen.getByTestId('notch-tab-settings'));
    await user.click(screen.getByTestId('glow-variant-vivid'));
    expect(document.querySelector('.app-shell')).toHaveAttribute('data-glow-variant', 'vivid');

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

    await waitFor(() => {
      expect(screen.getByTestId('generation-result-image')).toBeInTheDocument();
    });

    // Открываем Popover, Escape должен закрыть сначала Popover, а не окно проекта
    await user.click(screen.getByTestId('model-selector-btn'));
    expect(screen.getByTestId('capabilities-popover')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('capabilities-popover')).not.toBeInTheDocument();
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
