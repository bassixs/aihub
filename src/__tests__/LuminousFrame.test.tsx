import { render, screen } from '@testing-library/react';
import { LuminousFrame } from '../components/LuminousFrame/LuminousFrame';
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

describe('LuminousFrame 2.0', () => {
  it.each(ALL_STATES)('renders state "%s" with matching data attribute and multi-orb ambient', state => {
    const { container } = render(
      <LuminousFrame state={state} testId="lum-frame" showProcessingSurface>
        <div>Содержимое</div>
      </LuminousFrame>
    );

    const frame = screen.getByTestId('lum-frame');
    expect(frame).toHaveAttribute('data-luminous-state', state);
    expect(container.querySelectorAll('.luminous-orb')).toHaveLength(3);
  });

  it('renders full-surface optical flow only in processing state', () => {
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
});
