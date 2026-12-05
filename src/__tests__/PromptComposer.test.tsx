import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PromptComposer } from '../components/PromptComposer/PromptComposer';
import { AI_MODELS } from '../data/models';
import * as mockAdapter from '../services/mockGenerationAdapter';
import { useAppStore } from '../store/useAppStore';

describe('NOVA-016-103 main composer creation rejection', () => {
  it.each([
    { action: 'home-submit-btn', modelId: 'nova-core-1', expectedPrompt: 'Город на рассвете' },
    { action: 'quick-action-video', modelId: 'seedance-2', expectedPrompt: 'Создать видео: Город на рассвете' },
  ])('keeps the input after $action is rejected and clears it after a successful retry', async ({
    action, modelId, expectedPrompt,
  }) => {
    useAppStore.setState({
      projects: [], activeProjectId: null, draftsByProjectId: {}, composerAttachments: [],
      topBarOpen: false, reducedMotion: true,
    });
    const adapter = vi.spyOn(mockAdapter, 'runMockGeneration').mockResolvedValue({
      assistantSummary: 'Готово', imageUrl: '/test.png', modelName: 'Тестовая модель',
    });
    const index = AI_MODELS.findIndex(model => model.id === modelId);
    expect(index).toBeGreaterThanOrEqual(0);
    const [model] = AI_MODELS.splice(index, 1);
    let restored = false;
    const restoreModel = () => {
      if (!restored) {
        AI_MODELS.splice(index, 0, model);
        restored = true;
      }
    };
    try {
      const user = userEvent.setup();
      render(<PromptComposer />);
      const input = screen.getByTestId('home-prompt-input');
      const submit = screen.getByTestId(action);
      await user.type(input, 'Город на рассвете');
      await user.upload(screen.getByTestId('home-file-input'),
        new File(['image'], 'sunrise.png', { type: 'image/png' }));
      const attachments = useAppStore.getState().composerAttachments;
      expect(attachments).toHaveLength(1);

      await user.click(submit);
      expect(input).toHaveValue('Город на рассвете');
      expect(within(screen.getByTestId('home-attachments')).getByText('sunrise.png')).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent(`Модель «${modelId}» недоступна`);
      expect(submit).toBeEnabled();
      expect(useAppStore.getState().projects).toHaveLength(0);
      expect(useAppStore.getState().activeProjectId).toBeNull();
      expect(useAppStore.getState().composerAttachments).toBe(attachments);
      expect(adapter).not.toHaveBeenCalled();

      restoreModel();
      await user.click(submit);
      const project = useAppStore.getState().projects[0];
      expect(project).toMatchObject({ modelId, initialPrompt: expectedPrompt });
      expect(project.messages[0]).toMatchObject({ text: expectedPrompt, attachments });
      expect(project.messages[1].generation).toMatchObject({ modelId, sourceAttachments: attachments });
      expect(adapter).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId, prompt: expectedPrompt, attachments }));
      expect(input).toHaveValue('');
      expect(useAppStore.getState().composerAttachments).toEqual([]);
      await waitFor(() => {
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        expect(screen.queryByTestId('home-attachments')).not.toBeInTheDocument();
      });
    } finally {
      restoreModel();
      adapter.mockRestore();
      act(() => useAppStore.setState({ projects: [], activeProjectId: null, composerAttachments: [] }));
    }
  });
});
