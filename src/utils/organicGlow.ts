import { LuminousState } from '../types/project';

/**
 * C2-гладкий одномерный двух-октавный шум (несоизмеримые частоты).
 * Формирует непрерывное апериодическое перетекание единой стеклянной среды без пятен и скачков.
 */
function hashFloat(n: number, seed: number): number {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123;
  return (x - Math.floor(x)) * 2 - 1;
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function smoothNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = quintic(f);
  const a = hashFloat(i, seed);
  const b = hashFloat(i + 1, seed);
  return a + (b - a) * u;
}

export function fbmNoise1D(t: number, seed: number): number {
  const oct1 = smoothNoise1D(t, seed);
  const oct2 = smoothNoise1D(t * 1.6180339 + 19.41, seed + 17.3);
  return oct1 * 0.72 + oct2 * 0.28;
}

interface StatePhysics {
  speed: number;
  intensity: number;
  travel: number;
  rate: number;
}

const STATE_PHYSICS: Record<LuminousState, StatePhysics> = {
  idle: { speed: 0.22, intensity: 0.88, travel: 1.0, rate: 2.2 },
  hover: { speed: 0.3, intensity: 1.02, travel: 1.08, rate: 4.0 },
  focus: { speed: 0.36, intensity: 1.14, travel: 1.14, rate: 4.4 },
  processing: { speed: 0.62, intensity: 1.24, travel: 1.24, rate: 3.6 },
  success: { speed: 0.14, intensity: 0.44, travel: 0.72, rate: 2.0 },
  error: { speed: 0.12, intensity: 0.7, travel: 0.62, rate: 3.2 },
  cancelled: { speed: 0.08, intensity: 0.24, travel: 0.48, rate: 2.6 },
};

interface LayerProfile {
  seed: number;
  freq: number;
  rangeX: number;
  rangeY: number;
  baseScale: number;
  morphAmp: number;
  baseOpacity: number;
  opacityAmp: number;
  rotAmp: number;
}

// 3 сверхшироких взаимно перекрывающихся поля внешней ауры (без отдельных кругов)
const ORB_PROFILES: LayerProfile[] = [
  { seed: 11.7, freq: 0.88, rangeX: 14, rangeY: 10, baseScale: 1.04, morphAmp: 0.12, baseOpacity: 0.86, opacityAmp: 0.14, rotAmp: 14 },
  { seed: 29.3, freq: 1.04, rangeX: 16, rangeY: 12, baseScale: 1.02, morphAmp: 0.13, baseOpacity: 0.82, opacityAmp: 0.15, rotAmp: 16 },
  { seed: 53.9, freq: 0.76, rangeX: 15, rangeY: 11, baseScale: 1.05, morphAmp: 0.11, baseOpacity: 0.78, opacityAmp: 0.14, rotAmp: 12 },
];

// 2 широкие низкоконтрастные вуали вдоль стеклянной грани
const CAUSTIC_PROFILES: LayerProfile[] = [
  { seed: 112.5, freq: 0.82, rangeX: 16, rangeY: 9, baseScale: 1.04, morphAmp: 0.1, baseOpacity: 0.72, opacityAmp: 0.16, rotAmp: 10 },
  { seed: 149.2, freq: 1.01, rangeX: 15, rangeY: 10, baseScale: 1.02, morphAmp: 0.1, baseOpacity: 0.68, opacityAmp: 0.16, rotAmp: 12 },
];

// 2 сверхшироких плавных вуали внутри матового стекла при генерации (та же природа, без белых пятен)
const FLOW_PROFILES: LayerProfile[] = [
  { seed: 201.3, freq: 0.92, rangeX: 18, rangeY: 12, baseScale: 1.06, morphAmp: 0.12, baseOpacity: 0.84, opacityAmp: 0.14, rotAmp: 10 },
  { seed: 237.8, freq: 0.78, rangeX: 16, rangeY: 14, baseScale: 1.04, morphAmp: 0.12, baseOpacity: 0.78, opacityAmp: 0.14, rotAmp: 12 },
];

export interface OrganicGlowTargets {
  container: HTMLElement | null;
  orbs: Array<HTMLElement | null>;
  caustics: Array<HTMLElement | null>;
  flows: Array<HTMLElement | null>;
}

export interface OrganicGlowController {
  setState: (state: LuminousState) => void;
  setReducedMotion: (reduced: boolean) => void;
  setFlows: (flows: Array<HTMLElement | null>) => void;
  destroy: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyLayer(
  el: HTMLElement | null,
  profile: LayerProfile,
  phase: number,
  travel: number,
  intensity: number
) {
  if (!el) return;
  const p = phase * profile.freq;
  const dx = fbmNoise1D(p, profile.seed) * profile.rangeX * travel;
  const dy = fbmNoise1D(p * 1.13 + 31.7, profile.seed + 5.1) * profile.rangeY * travel;
  const sx = profile.baseScale + fbmNoise1D(p * 0.79 + 63.2, profile.seed + 11.3) * profile.morphAmp;
  const sy = profile.baseScale + fbmNoise1D(p * 0.89 + 94.8, profile.seed + 19.7) * profile.morphAmp;
  const rot = fbmNoise1D(p * 0.67 + 41.3, profile.seed + 27.9) * profile.rotAmp;
  const alphaRaw =
    (profile.baseOpacity + fbmNoise1D(p * 1.17 + 17.5, profile.seed + 33.4) * profile.opacityAmp) *
    intensity;

  el.style.transform = `translate3d(${dx.toFixed(2)}%, ${dy.toFixed(2)}%, 0) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
  el.style.opacity = clamp(alphaRaw, 0.12, 1).toFixed(3);
}

/**
 * Запускает цикл requestAnimationFrame для жидкого оптического света без перерисовок React.
 */
export function createOrganicGlowController(
  targets: OrganicGlowTargets,
  initialState: LuminousState,
  initialReducedMotion: boolean
): OrganicGlowController {
  let currentState: LuminousState = initialState;
  let reducedMotion = initialReducedMotion;
  let flows = targets.flows;
  let isVisible = true;
  let isDestroyed = false;
  let rafId: number | null = null;
  let lastTs: number | null = null;

  let phase = Math.random() * 60 + 8;

  const initPhys = STATE_PHYSICS[initialState];
  let curSpeed = initPhys.speed;
  let curIntensity = initPhys.intensity;
  let curTravel = initPhys.travel;

  const mql =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  const isReducedActive = () => reducedMotion || Boolean(mql?.matches);

  const renderStaticOrStep = (dt: number) => {
    const target = STATE_PHYSICS[currentState];
    const smoothFactor = isReducedActive() ? 1 : 1 - Math.exp(-dt * target.rate);

    curSpeed += (target.speed - curSpeed) * smoothFactor;
    curIntensity += (target.intensity - curIntensity) * smoothFactor;
    curTravel += (target.travel - curTravel) * smoothFactor;

    if (!isReducedActive()) {
      phase += dt * curSpeed;
    }

    const staticPhase = isReducedActive() ? 12.4 : phase;
    const travel = isReducedActive() ? 0.3 : curTravel;

    for (let i = 0; i < targets.orbs.length; i++) {
      applyLayer(targets.orbs[i], ORB_PROFILES[i % ORB_PROFILES.length], staticPhase, travel, curIntensity);
    }
    for (let i = 0; i < targets.caustics.length; i++) {
      applyLayer(
        targets.caustics[i],
        CAUSTIC_PROFILES[i % CAUSTIC_PROFILES.length],
        staticPhase * 1.1,
        travel,
        curIntensity
      );
    }
    for (let i = 0; i < flows.length; i++) {
      applyLayer(flows[i], FLOW_PROFILES[i % FLOW_PROFILES.length], staticPhase * 1.15, travel, curIntensity);
    }
  };

  const stopLoop = () => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    lastTs = null;
  };

  const tick = (ts: number) => {
    if (isDestroyed) return;
    if (isReducedActive() || !isVisible || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
      stopLoop();
      return;
    }

    const dt = lastTs === null ? 0.016 : clamp((ts - lastTs) / 1000, 0.001, 0.05);
    lastTs = ts;
    renderStaticOrStep(dt);

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(tick);
    }
  };

  const startLoopIfNeeded = () => {
    if (isDestroyed) return;
    if (isReducedActive() || !isVisible) {
      renderStaticOrStep(0.016);
      stopLoop();
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      stopLoop();
      return;
    }
    if (rafId === null && typeof requestAnimationFrame === 'function') {
      lastTs = null;
      rafId = requestAnimationFrame(tick);
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      startLoopIfNeeded();
    } else {
      stopLoop();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  let io: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined' && targets.container) {
    io = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (!entry) return;
        isVisible = entry.isIntersecting;
        if (isVisible) {
          startLoopIfNeeded();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.02 }
    );
    io.observe(targets.container);
  }

  const onMqlChange = () => {
    startLoopIfNeeded();
  };
  mql?.addEventListener?.('change', onMqlChange);

  renderStaticOrStep(0.016);
  startLoopIfNeeded();

  return {
    setState(next: LuminousState) {
      currentState = next;
      if (isReducedActive()) {
        renderStaticOrStep(0.016);
      }
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
      startLoopIfNeeded();
    },
    setFlows(nextFlows: Array<HTMLElement | null>) {
      flows = nextFlows;
      if (nextFlows.some(Boolean)) {
        renderStaticOrStep(0.016);
      }
    },
    destroy() {
      isDestroyed = true;
      stopLoop();
      io?.disconnect();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      mql?.removeEventListener?.('change', onMqlChange);
    },
  };
}
