export interface SpatialRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const spatialElements = new Map<string, HTMLElement>();

/**
 * Регистрирует DOM-элемент (карточку проекта или центральный композер)
 * для точных FLIP/пространственных трансформаций окна проекта.
 */
export function registerSpatialElement(key: string, el: HTMLElement | null): void {
  if (el) {
    spatialElements.set(key, el);
  } else {
    spatialElements.delete(key);
  }
}

/**
 * Возвращает текущие экранные координаты элемента, если он смонтирован,
 * имеет ненулевые размеры и пересекается с видимой областью экрана.
 */
export function getSpatialRect(key: string): SpatialRect | null {
  const el = spatialElements.get(key);
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  // Запасной сценарий: если исходная карточка полностью уехала за пределы экрана
  if (r.bottom < -40 || r.top > vh + 40 || r.right < -40 || r.left > vw + 40) {
    return null;
  }

  return {
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
  };
}
