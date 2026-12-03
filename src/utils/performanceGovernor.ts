export type PerformanceTier = 'high' | 'balanced' | 'lite';
export type PerformanceTierListener = (tier: PerformanceTier) => void;

const WINDOW_SIZE = 28;
const sampleBuffer: number[] = [];
const tierListeners = new Set<PerformanceTierListener>();
let currentTier: PerformanceTier = 'high';
let goodStreak = 0;

declare global {
  interface Window {
    __AIHUB_SET_PERF_TIER__?: (tier: PerformanceTier) => void;
  }
}

function applyTierToDom(tier: PerformanceTier) {
  if (typeof document === 'undefined') return;
  const root = document.querySelector<HTMLElement>('.app-shell');
  if (root && root.getAttribute('data-perf-tier') !== tier) {
    root.setAttribute('data-perf-tier', tier);
  }
}

function notifyTierChange(tier: PerformanceTier) {
  applyTierToDom(tier);
  for (const listener of tierListeners) {
    listener(tier);
  }
}

export function onPerformanceTierChange(listener: PerformanceTierListener): () => void {
  tierListeners.add(listener);
  return () => {
    tierListeners.delete(listener);
  };
}

export function getPerformanceTier(): PerformanceTier {
  return currentTier;
}

export function setPerformanceTier(tier: PerformanceTier): void {
  const prev = currentTier;
  sampleBuffer.length = 0;
  currentTier = tier;
  goodStreak = 0;
  if (prev !== tier) {
    notifyTierChange(tier);
  } else {
    applyTierToDom(tier);
  }
}

export function resetPerformanceGovernor(): void {
  const prev = currentTier;
  sampleBuffer.length = 0;
  currentTier = 'high';
  goodStreak = 0;
  if (prev !== 'high') {
    notifyTierChange('high');
  } else {
    applyTierToDom('high');
  }
}

if (typeof window !== 'undefined') {
  window.__AIHUB_SET_PERF_TIER__ = setPerformanceTier;
}

/**
 * Анализирует реальное время кадра без создания дополнительных rAF-циклов.
 * При устойчивом падении FPS автоматически снижает сложность фонового свечения,
 * оставляя пространственные анимации окон на максимальном приоритете.
 */
export function recordFrameSample(dtMs: number): PerformanceTier {
  // Игнорируем паузы переключения вкладок браузера
  if (dtMs <= 0 || dtMs > 250) {
    return currentTier;
  }

  sampleBuffer.push(dtMs);
  if (sampleBuffer.length > WINDOW_SIZE) {
    sampleBuffer.shift();
  }

  if (sampleBuffer.length < 12) {
    return currentTier;
  }

  let sum = 0;
  let over34 = 0;
  let over50 = 0;
  for (let i = 0; i < sampleBuffer.length; i++) {
    const v = sampleBuffer[i];
    sum += v;
    if (v > 34) over34 += 1;
    if (v > 50) over50 += 1;
  }
  const avg = sum / sampleBuffer.length;

  if (currentTier === 'high') {
    if (avg > 26 || over34 >= 6) {
      currentTier = 'balanced';
      goodStreak = 0;
      notifyTierChange(currentTier);
    }
  } else if (currentTier === 'balanced') {
    if (avg > 40 || over50 >= 7) {
      currentTier = 'lite';
      goodStreak = 0;
      notifyTierChange(currentTier);
    } else if (avg < 18.5 && over34 === 0) {
      goodStreak += 1;
      if (goodStreak >= 90) {
        currentTier = 'high';
        goodStreak = 0;
        notifyTierChange(currentTier);
      }
    } else {
      goodStreak = 0;
    }
  } else if (currentTier === 'lite') {
    if (avg < 22 && over34 <= 1) {
      goodStreak += 1;
      if (goodStreak >= 90) {
        currentTier = 'balanced';
        goodStreak = 0;
        notifyTierChange(currentTier);
      }
    } else {
      goodStreak = 0;
    }
  }

  return currentTier;
}
