import type { Transition } from 'motion/react';

/**
 * Единая система motion-токенов в стилистике macOS / native optical UI.
 * Без избыточной упругости: точные сбалансированные пружины и плавное замедление.
 */

export const MAC_EASE = [0.22, 1, 0.36, 1] as const;
export const MAC_EASE_SNAPPY = [0.2, 0.9, 0.25, 1] as const;

/** Плавное раскрытие/закрытие отдельного окна проекта поверх среды */
export const MAC_SPRING_WINDOW: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 34,
  mass: 0.9,
};

/** Раскрытие меню, поповеров, TopNotch и модальных листов */
export const MAC_SPRING_POPOVER: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 36,
  mass: 0.72,
};

/** Микровзаимодействия: переключение пилюль (layoutId), появление чипов и карточек */
export const MAC_SPRING_MICRO: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 34,
  mass: 0.65,
};

/** Тактильный отклик нажатия и наведения */
export const MAC_SPRING_PRESS: Transition = {
  type: 'spring',
  stiffness: 600,
  damping: 32,
  mass: 0.5,
};

/** Возвращает мгновенный переход при reducedMotion, сохраняя отзывчивость интерфейса и тестов */
export function macTransition(reducedMotion: boolean, transition: Transition): Transition {
  if (reducedMotion) {
    return { duration: 0 };
  }
  return transition;
}
