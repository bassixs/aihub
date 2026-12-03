import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { useAppStore } from '../store/useAppStore';

describe('App — Plumar One Prototype', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      projects: [],
      activeProjectId: null,
      searchQuery: '',
      activeMode: 'one',
      topBarOpen: false,
      topBarSection: 'modes',
      reducedMotion: false,
      adapterOutcomeMode: 'success',
      stepDelayMs: 10,
    });
  });

  it('hides "Мои проекты" completely when there are zero projects', () => {
    render(<App />);
    expect(screen.getByText('Всё начинается с твоей идеи')).toBeInTheDocument();
    expect(screen.queryByTestId('projects-section')).not.toBeInTheDocument();
    expect(screen.queryByText('Мои проекты')).not.toBeInTheDocument();
    expect(screen.queryByTestId('projects-search-input')).not.toBeInTheDocument();
  });

  it('expands TopNotch and marks unavailable modes honestly as disabled', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('top-notch-trigger'));
    expect(screen.getByTestId('top-notch-panel')).toBeInTheDocument();
    expect(screen.getByTestId('mode-option-one')).toBeEnabled();
    expect(screen.getByTestId('mode-option-canvas')).toBeDisabled();
    expect(screen.getByTestId('mode-option-cut')).toBeDisabled();

    await user.click(screen.getByTestId('notch-tab-balance'));
    expect(screen.getByTestId('notch-balance-view')).toHaveTextContent('0 фр');
  });

  it('reports honest voice unavailability when SpeechRecognition is missing', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('voice-input-btn'));
    expect(screen.getByTestId('voice-status')).toHaveTextContent(/недоступен/i);
  });

  it('creates a project, shows floating overlay, renders ProjectsSection and filters search', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByTestId('home-prompt-input'), 'Неоновый закат в горах');
    await user.click(screen.getByTestId('home-submit-btn'));

    expect(screen.getByTestId('project-overlay')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('generation-result-image')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('overlay-close-btn'));
    expect(screen.queryByTestId('project-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('projects-section')).toBeInTheDocument();
    expect(screen.getByTestId('projects-count')).toHaveTextContent('1');

    const search = screen.getByTestId('projects-search-input');
    await user.type(search, 'несуществующий');
    expect(screen.getByTestId('projects-empty-search')).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'Неоновый');
    expect(screen.getByTestId('project-card-title')).toHaveTextContent('Неоновый закат в горах');
  });
});
