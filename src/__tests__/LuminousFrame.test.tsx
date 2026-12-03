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

describe('LuminousFrame 2.0 (Stage 01.3 Unified Liquid Glass)', () => {
  beforeEach(() => {
    useAppStore.setState({ reducedMotion: false });
  });

  it.each(ALL_STATES)('renders state "%s" with 3 liquid orbs and 2 caustics', state => {
    const { container } = render(
      <LuminousFrame state={state} testId="lum-frame" showProcessingSurface>
        <div>Содержимое</div>
      </LuminousFrame>
    );

    const frame = screen.getByTestId('lum-frame');
    expect(frame).toHaveAttribute('data-luminous-state', state);
    expect(container.querySelectorAll('.luminous-orb')).toHaveLength(3);
    expect(container.querySelectorAll('.luminous-caustic')).toHaveLength(2);
  });

  it('renders unified liquid processing surface only in processing state', () => {
    const { container, rerender } = render(
      <LuminousFrame state="processing" variant="result" showProcessingSurface>
        <div>Генерация</div>
      </LuminousFrame>
    );
    expect(container.querySelector('.luminous-processing-surface')).toBeInTheDocument();
    expect(container.querySelector('.luminous-processing-halo')).toBeInTheDocument();
    expect(container.querySelector('.luminous-processing-wave')).toBeInTheDocument();

    rerender(
      <LuminousFrame state="success" variant="result" showProcessingSurface>
        <div>Готово</div>
      </LuminousFrame>
    );
    expect(container.querySelector('.luminous-processing-surface')).not.toBeInTheDocument();
  });

  it('animates DOM transforms via rAF with zero React re-renders per frame', () => {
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
        <LuminousFrame state="idle" testId="lum-probe">
          <span>Контент</span>
        </LuminousFrame>
      );
    };

    const { container } = render(<Probe />);
    expect(renderCount).toBe(1);
    expect(queuedCallbacks.length).toBeGreaterThan(0);

    const orb1 = container.querySelector('.luminous-orb--1') as HTMLElement;
    const initialTransform = orb1.style.transform;

    // Симулируем 10 кадров анимации
    for (let i = 1; i <= 10; i++) {
      const cb = queuedCallbacks.shift();
      cb?.(i * 48);
    }

    expect(renderCount).toBe(1);
    expect(orb1.style.transform).not.toBe('');
    expect(orb1.style.transform).not.toBe(initialTransform);

    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  });

  it('pauses continuous rAF loop when reducedMotion is enabled', () => {
    useAppStore.setState({ reducedMotion: true });
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    render(
      <LuminousFrame state="idle" testId="lum-reduced">
        <span>Статичный свет</span>
      </LuminousFrame>
    );

    expect(rafSpy).not.toHaveBeenCalled();
    rafSpy.mockRestore();
  });
});
