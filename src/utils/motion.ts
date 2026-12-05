import { useSyncExternalStore } from 'react';
import type { Transition } from 'motion/react';
import { useAppStore } from '../store/useAppStore';

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

function subscribeToMotionPreference(update: () => void) {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

function systemReducesMotion() {
  return window.matchMedia(reducedMotionQuery).matches;
}

// «Минимум» always reduces motion. «Обычно» follows the operating system.
export function useReducedDialogMotion() {
  const minimum = useAppStore(state => state.reducedMotion);
  const system = useSyncExternalStore(subscribeToMotionPreference, systemReducesMotion, () => false);
  return minimum || system;
}

/**
 * Пространственная система motion-токенов (Stage 01.3 — Spatial Motion).
 * Пружинная физика с естественным ускорением/замедлением и контролируемой упругостью:
 * большие окна (~480–580 мс), нотч и поповеры (~260–340 мс), микровзаимодействия (~150–210 мс).
 */

export const MAC_EASE = [0.22, 1, 0.36, 1] as const;
export const MAC_EASE_SNAPPY = [0.2, 0.9, 0.25, 1] as const;

/** Пространственная трансформация окна проекта (карточка <-> рабочее окно, композер -> окно) */
export const MAC_SPRING_SPATIAL_WINDOW: Transition = {
  type: 'spring',
  stiffness: 220,
  damping: 27,
  mass: 0.94,
};

/** Обратная совместимость имени для вспомогательных окон */
export const MAC_SPRING_WINDOW = MAC_SPRING_SPATIAL_WINDOW;

/** Физическое раскрытие и складывание верхней панели TopNotch */
export const MAC_SPRING_NOTCH: Transition = {
  type: 'spring',
  stiffness: 330,
  damping: 31,
  mass: 0.84,
};

/** Вырастание меню и поповеров из точки вызова (без чрезмерной упругости) */
export const MAC_SPRING_MENU: Transition = {
  type: 'spring',
  stiffness: 410,
  damping: 33,
  mass: 0.72,
};

export const MAC_SPRING_POPOVER = MAC_SPRING_MENU;

/** Микровзаимодействия: вложения, вкладки, сетка проектов, смена высоты */
export const MAC_SPRING_MICRO: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 34,
  mass: 0.65,
};

/** Тактильный отклик нажатия и наведения */
export const MAC_SPRING_PRESS: Transition = {
  type: 'spring',
  stiffness: 580,
  damping: 32,
  mass: 0.5,
};

/** Возвращает мгновенный переход при reducedMotion */
export function macTransition(reducedMotion: boolean, transition: Transition): Transition {
  if (reducedMotion) {
    return { duration: 0 };
  }
  return transition;
}
