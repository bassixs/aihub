import { vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LuminousFrame } from '../components/LuminousFrame/LuminousFrame';
import { useAppStore } from '../store/useAppStore';
import { LuminousState } from '../types/project';

const ALL_STATES: LuminousState[] = [
  'idle',
  'hover',
  'focus',
  'processing',
  'success',
  'error',
  'cancelled',
];

describe('LuminousFrame 2.0 (Stage 01.4 Zero-Blur & Shared Scheduler)', () => {
  beforeEach(() => {
    useAppStore.setState({ reducedMotion: false });
  });

  it.each(ALL_STATES)('renders state "%s" with 2 liquid orbs and 1 caustic bezel veil', state => {
    const { container } = render(
      <LuminousFrame state={state} testId="lum-frame" showProcessingSurface>
        <div>Содержимое</div>
      </LuminousFrame>
    );

    const frame = screen.getByTestId('lum-frame');
    expect(frame).toHaveAttribute('data-luminous-state', state);
    expect(container.querySelectorAll('.luminous-orb')).toHaveLength(2);
    expect(container.querySelectorAll('.luminous-caustic')).toHaveLength(1);
  });

  it('renders unified liquid processing surface only in processing state', () => {
    const { container, rerender } = render(
      <LuminousFrame state="processing" variant="result" showProcessingSurface>
        <div>Генерация</div>
      </LuminousFrame>
    );
    expect(container.querySelector('.luminous-processing-surface')).toBeInTheDocument();
    expect(container.querySelector('.luminous-processing-wave')).toBeInTheDocument();

    rerender(
      <LuminousFrame state="success" variant="result" showProcessingSurface>
        <div>Готово</div>
      </LuminousFrame>
    );
    expect(container.querySelector('.luminous-processing-surface')).not.toBeInTheDocument();
  });

  it('shares a single rAF loop across multiple mounted LuminousFrame instances with zero React re-renders', () => {
    const queuedCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      queuedCallbacks.push(cb);
      return queuedCallbacks.length;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    let renderCount = 0;
    const Probe = () => {
      renderCount += 1;
      return (
        <>
          <LuminousFrame state="idle" testId="lum-probe-1">
            <span>Кадр 1</span>
          </LuminousFrame>
          <LuminousFrame state="processing" testId="lum-probe-2" showProcessingSurface>
            <span>Кадр 2</span>
          </LuminousFrame>
          <LuminousFrame state="focus" testId="lum-probe-3">
            <span>Кадр 3</span>
          </LuminousFrame>
        </>
      );
    };

    const { container } = render(<Probe />);
    expect(renderCount).toBe(1);
    // Один общий rAF на все 3 смонтированных рамки
    expect(queuedCallbacks).toHaveLength(1);

    const orb1 = container.querySelector('.luminous-orb--1') as HTMLElement;
    const initialTransform = orb1.style.transform;

    for (let i = 1; i <= 8; i++) {
      const cb = queuedCallbacks.shift();
      cb?.(i * 16.7);
    }

    expect(renderCount).toBe(1);
    expect(orb1.style.transform).not.toBe('');
    expect(orb1.style.transform).not.toBe(initialTransform);

    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  });

  it('stops shared rAF when all frames are paused or reducedMotion is enabled', () => {
    const queuedCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      queuedCallbacks.push(cb);
      return queuedCallbacks.length;
    });

    const { rerender } = render(
      <LuminousFrame state="idle" paused={true} testId="lum-paused">
        <span>Пауза</span>
      </LuminousFrame>
    );
    expect(queuedCallbacks).toHaveLength(0);

    useAppStore.setState({ reducedMotion: true });
    rerender(
      <LuminousFrame state="idle" paused={false} testId="lum-paused">
        <span>Reduced</span>
      </LuminousFrame>
    );
    expect(queuedCallbacks).toHaveLength(0);

    rafSpy.mockRestore();
  });
});
