export type PerformanceTier = 'high' | 'balanced' | 'lite';

const WINDOW_SIZE = 28;
const sampleBuffer: number[] = [];
let currentTier: PerformanceTier = 'high';
let goodStreak = 0;

function applyTierToDom(tier: PerformanceTier) {
  if (typeof document === 'undefined') return;
  const root = document.querySelector<HTMLElement>('.app-shell');
  if (root && root.getAttribute('data-perf-tier') !== tier) {
    root.setAttribute('data-perf-tier', tier);
  }
}

export function getPerformanceTier(): PerformanceTier {
  return currentTier;
}

export function resetPerformanceGovernor(): void {
  sampleBuffer.length = 0;
  currentTier = 'high';
  goodStreak = 0;
  applyTierToDom('high');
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
      applyTierToDom(currentTier);
    }
  } else if (currentTier === 'balanced') {
    if (avg > 40 || over50 >= 7) {
      currentTier = 'lite';
      goodStreak = 0;
      applyTierToDom(currentTier);
    } else if (avg < 18.5 && over34 === 0) {
      goodStreak += 1;
      if (goodStreak >= 90) {
        currentTier = 'high';
        goodStreak = 0;
        applyTierToDom(currentTier);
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
        applyTierToDom(currentTier);
      }
    } else {
      goodStreak = 0;
    }
  }

  return currentTier;
}
