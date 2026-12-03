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

describe('LuminousFrame', () => {
  it.each(ALL_STATES)('renders state "%s" with matching data attribute', state => {
    render(
      <LuminousFrame state={state} testId="lum-frame" showProcessingSurface>
        <div>Содержимое</div>
      </LuminousFrame>
    );

    const frame = screen.getByTestId('lum-frame');
    expect(frame).toHaveAttribute('data-luminous-state', state);
  });

  it('renders processing shimmer surface only in processing state', () => {
    const { container, rerender } = render(
      <LuminousFrame state="processing" showProcessingSurface>
        <div>Генерация</div>
      </LuminousFrame>
    );
    expect(container.querySelector('.luminous-processing-surface')).toBeInTheDocument();

    rerender(
      <LuminousFrame state="success" showProcessingSurface>
        <div>Готово</div>
      </LuminousFrame>
    );
    expect(container.querySelector('.luminous-processing-surface')).not.toBeInTheDocument();
  });
});
