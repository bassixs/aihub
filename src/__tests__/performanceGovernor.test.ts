import { afterEach, expect, it, vi } from 'vitest';
import { createOrganicGlowController } from '../utils/organicGlow';
import {
  getPerformanceTier, glowFrameStride, onPerformanceTierChange, recordFrameSample,
  resetPerformanceGovernor, setPerformanceTier,
} from '../utils/performanceGovernor';

afterEach(() => {
  vi.restoreAllMocks();
  resetPerformanceGovernor();
});

function clock() {
  let id = 0;
  let time = 0;
  const pending = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    pending.set(++id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(key => { pending.delete(key); });
  return {
    pending,
    frames(count: number, dt: number) {
      for (let i = 0; i < count; i++) {
        expect(pending.size).toBe(1);
        const [[key, run]] = pending;
        pending.delete(key);
        run(time += dt);
      }
    },
  };
}

function glow() {
  const orb = document.createElement('span');
  const controller = createOrganicGlowController({
    container: null, orbs: [orb], caustics: [], flows: [],
  }, 'idle', false);
  return { orb, controller };
}

it('samples lite without drawing and recovers three times on the same clock', () => {
  const { frames, pending } = clock();
  const { orb, controller } = glow();
  const tiers: string[] = [];
  const unsubscribe = onPerformanceTierChange(tier => tiers.push(tier));
  try {
    for (let n = 0; n < 3; n++) {
      frames(22, 65);
      expect(getPerformanceTier()).toBe('lite');
      const frozen = orb.style.cssText;
      frames(25, 65);
      expect(orb.style.cssText).toBe(frozen);
      frames(50, 16.67);
      expect(getPerformanceTier()).toBe('lite');
      frames(120, 16.67);
      expect(getPerformanceTier()).toBe('balanced');
      frames(120, 16.67);
      expect(getPerformanceTier()).toBe('high');
      expect(orb.style.cssText).not.toBe(frozen);
    }
    expect(tiers).toEqual(Array(3).fill(['balanced', 'lite', 'balanced', 'high']).flat());
  } finally {
    unsubscribe();
    controller.destroy();
  }
  expect(pending.size).toBe(0);
});

it('pauses in hidden documents and respects explicit and system motion preferences', () => {
  const { frames, pending } = clock();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.spyOn(window, 'matchMedia').mockReturnValue(media as MediaQueryList);
  const { controller } = glow();
  try {
    setPerformanceTier('lite');
    frames(1, 17);
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(pending.size).toBe(0);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    frames(1, 10000);
    controller.setReducedMotion(true);
    expect(pending.size).toBe(0);
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    controller.setReducedMotion(false);
    expect(pending.size).toBe(0);
    media.matches = false;
    media.dispatchEvent(new Event('change'));
    frames(1, 17);
    setPerformanceTier('balanced');
    expect(getPerformanceTier()).toBe('balanced');
    setPerformanceTier('high');
    expect(getPerformanceTier()).toBe('high');
  } finally {
    controller.destroy();
  }
});

it('ignores a tab gap and isolated slow frames without switching quality', () => {
  for (let i = 0; i < 300; i++) {
    recordFrameSample(i % 40 === 0 ? 80 : 16.67);
    recordFrameSample(2000);
    expect(getPerformanceTier()).toBe('high');
  }
});

it('restores full light cadence after sustained headroom or a manual override', () => {
  for (let i = 0; i < 40; i++) recordFrameSample(24);
  expect(glowFrameStride()).toBe(2);
  for (let i = 0; i < 220; i++) recordFrameSample(16.67);
  expect(glowFrameStride()).toBe(1);
  for (let i = 0; i < 40; i++) recordFrameSample(60);
  expect(glowFrameStride()).toBe(3);
  setPerformanceTier('high');
  expect(glowFrameStride()).toBe(1);
});

it('paces missed vsync beyond three slots and probes faster cadence after sustained headroom', () => {
  for (let i = 0; i < 180; i++) recordFrameSample(i % 3 === 0 ? 33.3 : 16.67);
  expect(glowFrameStride()).toBe(6);
  expect(getPerformanceTier()).toBe('high');
  for (let i = 0; i < 1000; i++) recordFrameSample(16.67);
  expect(glowFrameStride()).toBe(1);
});

it('restores live layers under recurring compositor pressure and updates hover immediately', () => {
  const { frames } = clock();
  const { controller, orb } = glow();
  try {
    frames(35, 65);
    expect(getPerformanceTier()).toBe('lite');
    frames(120, 16.67);
    expect(getPerformanceTier()).toBe('balanced');
    // At three slots or fewer, the renderer misses every third vsync.
    let missed = 0;
    for (let i = 0; i < 1200; i++) {
      const late = glowFrameStride() <= 3 && i % 3 === 0;
      if (late) missed++;
      frames(1, late ? 33.3 : 16.67);
      if (i >= 119) expect(getPerformanceTier()).toBe('high');
    }
    expect(missed).toBeGreaterThan(0);
    expect(getPerformanceTier()).toBe('high');
    const draw = vi.spyOn(orb.style, 'transform', 'set');
    controller.setState('hover');
    expect(draw).toHaveBeenCalledTimes(1);
    frames(60, 16.67);
    expect(draw.mock.calls.length).toBeGreaterThanOrEqual(11);
  } finally {
    controller.destroy();
  }
});

it('preserves elapsed motion at 50 Hz and distributes three groups across six slots', () => {
  const { frames } = clock();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const lights = [glow(), glow(), glow()];
  try {
    frames(1, 20);
    for (let i = 0; i < 40; i++) recordFrameSample(60);
    for (let i = 0; i < 130; i++) recordFrameSample(16.67);
    expect(glowFrameStride()).toBe(6);
    const draws = lights.map(({orb}) => vi.spyOn(orb.style, 'transform', 'set'));
    for (let i = 0; i < 6; i++) {
      frames(1, 20);
      expect(draws.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(Math.floor(i / 2) + 1);
    }
    // At frame 7 the first light has advanced six ticks since its last draw.
    frames(1, 20);
    const delayed = lights[0].orb.style.transform;
    setPerformanceTier('high');
    const reference = glow();
    try {
      frames(1, 16.67);
      frames(7, 20);
      expect(delayed).toBe(reference.orb.style.transform);
    } finally { reference.controller.destroy(); }
  } finally { lights.forEach(light => light.controller.destroy()); }
});

it('distinguishes an isolated hitch from sustained overload in live recovery samples', () => {
  setPerformanceTier('balanced');
  for (let i = 0; i < 180; i++) recordFrameSample(24);
  expect(getPerformanceTier()).toBe('balanced');
  for (let i = 0; i < 90; i++) recordFrameSample(i === 42 ? 110 : 16.67);
  expect(getPerformanceTier()).toBe('high');
});

it('spreads paced glow across visible frames while retaining every layer and full-rate high', () => {
  const { frames, pending } = clock();
  const lights = [glow(), glow(), glow(), glow()];
  try {
    lights[1].controller.setPaused(true);
    const draws = lights.map(({ orb }) => vi.spyOn(orb.style, 'transform', 'set'));
    for (let i = 0; i < 28; i++) recordFrameSample(28);
    expect(glowFrameStride()).toBe(3);
    const counts = () => draws.map(draw => draw.mock.calls.length);
    for (let i = 1; i <= 6; i++) {
      frames(1, 16.67);
      expect(counts().reduce((a, b) => a + b)).toBe(i);
    }
    expect(counts()).toEqual([2, 0, 2, 2]);
    lights[1].controller.setPaused(false);
    frames(3, 16.67);
    expect(counts()).toEqual([3, 1, 3, 3]);
    setPerformanceTier('high');
    frames(2, 16.67);
    expect(counts()).toEqual([5, 3, 5, 5]);
  } finally {
    for (const { controller } of lights) controller.destroy();
  }
  expect(pending.size).toBe(0);
});
