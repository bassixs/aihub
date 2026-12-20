export type PerformanceTier = 'high' | 'balanced' | 'lite';
export type PerformanceTierListener = (tier: PerformanceTier) => void;

const WINDOW_SIZE = 28;
const sampleBuffer: number[] = [];
const recoverySamples: number[] = [];
const RECOVERY_SIZE = 90;
const tierListeners = new Set<PerformanceTierListener>();
let currentTier: PerformanceTier = 'high';
let goodStreak = 0;
let strainedFrames = 0;
// Separate the decorative update rate from the set of visible layers.
// On a missed frame budget restore all layers before probing full cadence.
let stride = 1;
let headroom = 0;
let pacedSamples = 0;
// At 60 Hz each visible light still advances at least every 100 ms.
// The clock and input handling remain at display cadence.
const MAX_STRIDE = 6;

export function glowFrameStride(): number {
  return stride;
}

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
  recoverySamples.length = 0;
  stride = 1;
  headroom = 0;
  pacedSamples = 0;
  currentTier = tier;
  strainedFrames = 0;
  goodStreak = 0;
  if (prev !== tier) {
    notifyTierChange(tier);
  } else {
    applyTierToDom(tier);
  }
}

export function resetPerformanceGovernor(): void {
  setPerformanceTier('high');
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
  let onTime = 0;
  for (let i = 0; i < sampleBuffer.length; i++) {
    const v = sampleBuffer[i];
    sum += v;
    if (v > 34) over34 += 1;
    if (v > 50) over50 += 1;
    if (v < 18) onTime += 1;
  }
  const avg = sum / sampleBuffer.length;

  // Back off only the slow decorative drift when the renderer misses
  // vsync. Interactive motion and the set of light layers are independent.
  if (currentTier === 'lite') {
    // Resume gently. Samples taken with static lights do not establish
    // how much compositing headroom we have with live layers.
    stride = Math.max(stride, 3);
    pacedSamples = headroom = 0;
  } else if (avg > 20 || (avg > 17.6 && sampleBuffer.length === WINDOW_SIZE)) {
    const previousStride = stride;
    stride = Math.max(stride, avg > 25 ? 3 : 2);
    // Wait a full sampling window after each change. Otherwise the same
    // late frame gets charged to each successive cadence.
    if (previousStride !== stride || onTime < WINDOW_SIZE / 2) {
      pacedSamples = 0;
    } else if (++pacedSamples >= WINDOW_SIZE) {
      stride = Math.min(MAX_STRIDE, stride + 1);
      pacedSamples = 0;
    }
    headroom = 0;
  } else {
    pacedSamples = 0;
    headroom = avg < 17.4 ? headroom + 1 : 0;
    if (headroom >= 180) {
      stride = Math.max(1, stride - 1);
      headroom = 0;
    }
  }

  if (currentTier === 'high') {
    // Immediately shed layers on sustained heavy load. For borderline
    // pressure let pacing settle before changing the set of layers again.
    strainedFrames = avg > 32 || over34 >= 8 ? strainedFrames + 1 : 0;
    if (avg > 40 || over50 >= 7 || strainedFrames >= WINDOW_SIZE) {
      strainedFrames = 0;
      currentTier = 'balanced';
      recoverySamples.length = 0;
      goodStreak = 0;
      notifyTierChange(currentTier);
    }
  } else if (currentTier === 'balanced') {
    if (avg > 40 || over50 >= 7) {
      currentTier = 'lite';
      goodStreak = 0;
      notifyTierChange(currentTier);
    } else {
      // Check 90 actual live samples as well as the most recent window.
      // Restarting a 90-frame streak on every overlapping 28-frame
      // window counts an isolated compositing hitch up to 28 times.
      recoverySamples.push(dtMs);
      if (recoverySamples.length > RECOVERY_SIZE) recoverySamples.shift();
      if (recoverySamples.length === RECOVERY_SIZE && avg < 20 && over34 <= 1 &&
          recoverySamples.reduce((total, ms) => total + ms, 0) < 20 * RECOVERY_SIZE &&
          recoverySamples.filter(ms => ms > 34).length <= Math.floor(RECOVERY_SIZE / WINDOW_SIZE)) {
        currentTier = 'high';
        notifyTierChange(currentTier);
      }
    }
  } else if (currentTier === 'lite') {
    if (avg < 22 && over34 <= 1) {
      goodStreak += 1;
      if (goodStreak >= RECOVERY_SIZE) {
        currentTier = 'balanced';
        recoverySamples.length = 0;
        stride = MAX_STRIDE;
        goodStreak = 0;
        notifyTierChange(currentTier);
      }
    } else {
      goodStreak = 0;
    }
  }

  return currentTier;
}
