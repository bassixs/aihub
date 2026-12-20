import { LuminousState } from '../types/project';
import { getPerformanceTier, onPerformanceTierChange, recordFrameSample, glowFrameStride } from './performanceGovernor';

/**
 * C2-гладкий одномерный шум (Stage 01.4 — Zero-Blur, Unified Single-rAF Scheduler).
 * Обновляет все активные экземпляры LuminousFrame через единый общий цикл requestAnimationFrame,
 * с автоматической паузой при перекрытии/скрытии и адаптивным троттлингом сложности.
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
  processing: { speed: 0.6, intensity: 1.24, travel: 1.22, rate: 3.6 },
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

// 2 сверхшироких взаимно перекрывающихся поля внешней ауры (без CSS blur)
const ORB_PROFILES: LayerProfile[] = [
  { seed: 11.7, freq: 0.88, rangeX: 12, rangeY: 9, baseScale: 1.03, morphAmp: 0.1, baseOpacity: 0.88, opacityAmp: 0.12, rotAmp: 12 },
  { seed: 29.3, freq: 1.04, rangeX: 13, rangeY: 10, baseScale: 1.02, morphAmp: 0.11, baseOpacity: 0.84, opacityAmp: 0.13, rotAmp: 14 },
];

// 1 широкая мягкая вуаль вдоль стеклянной грани
const CAUSTIC_PROFILE: LayerProfile = {
  seed: 112.5,
  freq: 0.84,
  rangeX: 14,
  rangeY: 8,
  baseScale: 1.03,
  morphAmp: 0.09,
  baseOpacity: 0.74,
  opacityAmp: 0.14,
  rotAmp: 9,
};

// 1 цельная внутренняя вуаль матового стекла при генерации
const FLOW_PROFILE: LayerProfile = {
  seed: 201.3,
  freq: 0.9,
  rangeX: 15,
  rangeY: 10,
  baseScale: 1.05,
  morphAmp: 0.1,
  baseOpacity: 0.82,
  opacityAmp: 0.12,
  rotAmp: 9,
};

export interface OrganicGlowTargets {
  container: HTMLElement | null;
  orbs: Array<HTMLElement | null>;
  caustics: Array<HTMLElement | null>;
  flows: Array<HTMLElement | null>;
}

export interface OrganicGlowController {
  setState: (state: LuminousState) => void;
  setReducedMotion: (reduced: boolean) => void;
  setPaused: (paused: boolean) => void;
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

interface GlowInstance {
  elapsed: number;
  step: (dtSec: number, staticMode: boolean) => void;
  isActive: () => boolean;
}

// Единый планировщик: максимум 1 активный requestAnimationFrame на всё приложение
const activeInstances = new Set<GlowInstance>();
let sharedRafId: number | null = null;
let sharedLastTs: number | null = null;
let frameIndex = 0;
let visibilityBound = false;

function hasAnyActiveInstance(): boolean {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return false;
  }
  for (const inst of activeInstances) {
    if (inst.isActive()) return true;
  }
  return false;
}

function stopSharedLoop() {
  if (sharedRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(sharedRafId);
  }
  sharedRafId = null;
  sharedLastTs = null;
  frameIndex = 0;
  for (const instance of activeInstances) instance.elapsed = 0;
}

function sharedTick(ts: number) {
  if (!hasAnyActiveInstance()) {
    stopSharedLoop();
    return;
  }

  const rawDtMs = sharedLastTs === null ? 16.67 : ts - sharedLastTs;
  sharedLastTs = ts;
  const tier = recordFrameSample(rawDtMs);
  const dtSec = clamp(rawDtMs / 1000, 0.001, 0.05);

  // The tier listener freezes the current pose on entry to lite.
  // Keep the single clock running so the governor can observe recovery.
  if (tier !== 'lite') {
    // Update the layers of one frame together, but stagger independent
    // frames. Otherwise the overlay and all visible results invalidate
    // the same compositor frame even when the governor paces the glow.
    const stride = Math.max(glowFrameStride(), tier === 'balanced' ? 2 : 1);
    const slot = frameIndex++ % stride;
    let activeCount = 0;
    if (stride > 1) {
      for (const inst of activeInstances) if (inst.isActive()) activeCount++;
    }
    let visibleIndex = 0;
    for (const inst of activeInstances) {
      if (!inst.isActive()) {
        inst.elapsed = 0;
        continue;
      }
      inst.elapsed += dtSec;
      // Spread the visible groups across the entire cycle. Three groups
      // in six slots should paint on 0, 2, 4 rather than 0, 1, 2.
      const index = visibleIndex++;
      const assigned = stride > 1 && activeCount < stride
        ? Math.floor(index * stride / activeCount) : index % stride;
      if (assigned !== slot) continue;
      // Each tick is already capped at 50 ms. A second cap here would
      // discard 20 ms of motion on every sixth frame of a 50 Hz display.
      inst.step(inst.elapsed, false);
      inst.elapsed = 0;
    }
  }

  if (typeof requestAnimationFrame === 'function') {
    sharedRafId = requestAnimationFrame(sharedTick);
  }
}

function ensureSharedLoop() {
  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        ensureSharedLoop();
      } else {
        stopSharedLoop();
      }
    });
    onPerformanceTierChange(tier => {
      if (tier === 'lite') {
        frameIndex = 0;
        for (const inst of activeInstances) inst.elapsed = 0;
      }
      ensureSharedLoop();
    });
  }

  if (!hasAnyActiveInstance()) {
    stopSharedLoop();
    return;
  }

  if (sharedRafId === null && typeof requestAnimationFrame === 'function') {
    sharedLastTs = null;
    sharedRafId = requestAnimationFrame(sharedTick);
  }
}

export function createOrganicGlowController(
  targets: OrganicGlowTargets,
  initialState: LuminousState,
  initialReducedMotion: boolean,
  initialPaused = false
): OrganicGlowController {
  let currentState: LuminousState = initialState;
  let reducedMotion = initialReducedMotion;
  let paused = initialPaused;
  let flows = targets.flows;
  let isVisible = true;
  let isDestroyed = false;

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

  const renderStep = (dtSec: number, forceStatic = false) => {
    const useStatic = forceStatic || isReducedActive();
    const target = STATE_PHYSICS[currentState];
    const smoothFactor = useStatic ? 1 : 1 - Math.exp(-dtSec * target.rate);

    curSpeed += (target.speed - curSpeed) * smoothFactor;
    curIntensity += (target.intensity - curIntensity) * smoothFactor;
    curTravel += (target.travel - curTravel) * smoothFactor;

    if (!useStatic) {
      phase += dtSec * curSpeed;
    }

    const activePhase = useStatic ? 12.4 : phase;
    const travel = useStatic ? 0.3 : curTravel;

    for (let i = 0; i < targets.orbs.length; i++) {
      applyLayer(targets.orbs[i], ORB_PROFILES[i % ORB_PROFILES.length], activePhase, travel, curIntensity);
    }
    for (let i = 0; i < targets.caustics.length; i++) {
      applyLayer(targets.caustics[i], CAUSTIC_PROFILE, activePhase * 1.1, travel, curIntensity);
    }
    for (let i = 0; i < flows.length; i++) {
      applyLayer(flows[i], FLOW_PROFILE, activePhase * 1.15, travel, curIntensity);
    }
  };

  const instance: GlowInstance = {
    elapsed: 0,
    step: renderStep,
    isActive: () => !isDestroyed && !paused && isVisible && !isReducedActive(),
  };

  activeInstances.add(instance);

  let io: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined' && targets.container) {
    io = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (!entry) return;
        isVisible = entry.isIntersecting;
        ensureSharedLoop();
      },
      { threshold: 0.02 }
    );
    io.observe(targets.container);
  }

  const onMqlChange = () => {
    renderStep(0.016, isReducedActive() || getPerformanceTier() === 'lite');
    ensureSharedLoop();
  };
  mql?.addEventListener?.('change', onMqlChange);

  renderStep(0.016, isReducedActive() || getPerformanceTier() === 'lite');
  ensureSharedLoop();

  return {
    setState(next: LuminousState) {
      if (currentState === next) return;
      currentState = next;
      if (isReducedActive() || paused || getPerformanceTier() === 'lite') {
        renderStep(0.016, true);
      } else if (isVisible) {
        // A hover or input change must not wait for the next drift slot.
        renderStep(instance.elapsed || 0.016);
        instance.elapsed = 0;
      }
    },
    setReducedMotion(next: boolean) {
      if (next === reducedMotion) return;
      reducedMotion = next;
      renderStep(0.016, isReducedActive() || getPerformanceTier() === 'lite');
      ensureSharedLoop();
    },
    setPaused(nextPaused: boolean) {
      if (paused === nextPaused) return;
      paused = nextPaused;
      ensureSharedLoop();
    },
    setFlows(nextFlows: Array<HTMLElement | null>) {
      flows = nextFlows;
      if (nextFlows.some(Boolean)) {
        renderStep(0.016, isReducedActive() || getPerformanceTier() === 'lite');
      }
    },
    destroy() {
      isDestroyed = true;
      activeInstances.delete(instance);
      io?.disconnect();
      mql?.removeEventListener?.('change', onMqlChange);
      ensureSharedLoop();
    },
  };
}
