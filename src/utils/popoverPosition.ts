export interface PopoverLayout {
  top: number;
  left: number;
  maxHeight: number;
  width: number;
}

export interface CalcPopoverOptions {
  anchorRect: DOMRect;
  preferredWidth: number;
  estimatedHeight?: number;
  align?: 'left' | 'right';
  gap?: number;
  margin?: number;
}

/**
 * Рассчитывает безопасную позицию портальной всплывающей панели с учётом границ экрана,
 * автоматически переворачивая вверх/вниз и ограничивая maxHeight.
 */
export function calcPopoverPosition({
  anchorRect,
  preferredWidth,
  estimatedHeight = 420,
  align = 'left',
  gap = 10,
  margin = 12,
}: CalcPopoverOptions): PopoverLayout {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const width = Math.min(preferredWidth, Math.max(220, vw - margin * 2));

  let left = align === 'right' ? anchorRect.right - width : anchorRect.left;
  left = Math.max(margin, Math.min(left, vw - width - margin));

  const spaceBelow = vh - anchorRect.bottom - gap - margin;
  const spaceAbove = anchorRect.top - gap - margin;

  let top = anchorRect.bottom + gap;
  let maxHeight = Math.max(180, spaceBelow);

  if (spaceBelow < Math.min(estimatedHeight, 280) && spaceAbove > spaceBelow) {
    maxHeight = Math.max(180, spaceAbove);
    const usedHeight = Math.min(estimatedHeight, maxHeight);
    top = Math.max(margin, anchorRect.top - gap - usedHeight);
  } else {
    top = Math.min(top, vh - margin - Math.min(estimatedHeight, maxHeight));
    top = Math.max(margin, top);
  }

  return { top, left, maxHeight, width };
}
