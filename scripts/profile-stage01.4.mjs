import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const phaseIdx = process.argv.indexOf('--phase');
const phase = phaseIdx >= 0 ? process.argv[phaseIdx + 1] : 'after';
if (phase !== 'before' && phase !== 'after') {
  throw new Error(`Invalid --phase "${phase}". Expected "before" or "after".`);
}

const BASE_URL = 'http://127.0.0.1:5173/aihub/';
const OUT_DIR = path.resolve(process.cwd(), `docs/stage01.4-artifacts/${phase}`);
const TMP_VIDEO_DIR = path.join(OUT_DIR, '_tmp');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

function summarizeDeltas(deltas) {
  if (!deltas.length) {
    return { frames: 0, fpsAvg: 0, avgMs: 0, p95Ms: 0, maxMs: 0, dropped20: 0, dropped33: 0 };
  }
  const sorted = [...deltas].sort((a, b) => a - b);
  const avg = deltas.reduce((s, v) => s + v, 0) / deltas.length;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1];
  const max = sorted[sorted.length - 1];
  return {
    frames: deltas.length,
    fpsAvg: Number((1000 / Math.max(1, avg)).toFixed(1)),
    avgMs: Number(avg.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number(max.toFixed(2)),
    dropped20: deltas.filter(d => d > 20).length,
    dropped33: deltas.filter(d => d > 33.4).length,
  };
}

async function runBenchmark(cpuRate, { recordFluidVideo = false } = {}) {
  const launchArgs = [
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ];

  let browser;
  let headedGpu = true;
  try {
    browser = await chromium.launch({ headless: false, args: launchArgs });
  } catch {
    headedGpu = false;
    browser = await chromium.launch({ headless: true, args: launchArgs });
  }

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...(recordFluidVideo
      ? {
          recordVideo: {
            dir: TMP_VIDEO_DIR,
            size: { width: 1280, height: 720 },
          },
        }
      : {}),
  });

  const page = await context.newPage();
  const cdp = await page.context().newCDPSession(page);

  if (cpuRate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  }
  await cdp.send('Performance.enable');

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });

  const gpuInfo = await page.evaluate(() => {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return 'No WebGL context';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch {
      return 'Unknown renderer';
    }
  });

  // Создаём тестовый проект для 20 последовательных циклов открытия и закрытия карточки
  await page.getByTestId('home-prompt-input').fill('Бенчмарк плавности окон');
  await page.getByTestId('home-submit-btn').click();
  await page.waitForSelector('[data-testid="generation-result-image"]', { timeout: 12000 });
  await page.getByTestId('overlay-close-btn').click();
  await page.waitForTimeout(750);

  // Инструментируем сбор frameTime, активных rAF, Long Tasks и сегментов (1–5 против 16–20)
  await page.evaluate(() => {
    window.__perfProbe = {
      allDeltas: [],
      earlyDeltas: [],
      lateDeltas: [],
      longTasks: [],
      segment: 'early',
      maxRafCount: 0,
      rafCallsTotal: 0,
      pendingRafs: 0,
      running: true,
    };

    const origRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => {
      window.__perfProbe.rafCallsTotal += 1;
      window.__perfProbe.pendingRafs += 1;
      if (window.__perfProbe.pendingRafs > window.__perfProbe.maxRafCount) {
        window.__perfProbe.maxRafCount = window.__perfProbe.pendingRafs;
      }
      return origRaf(ts => {
        window.__perfProbe.pendingRafs = Math.max(0, window.__perfProbe.pendingRafs - 1);
        cb(ts);
      });
    };

    let prevTs = performance.now();
    const tick = ts => {
      const dt = ts - prevTs;
      prevTs = ts;
      window.__perfProbe.allDeltas.push(dt);
      if (window.__perfProbe.segment === 'early') window.__perfProbe.earlyDeltas.push(dt);
      if (window.__perfProbe.segment === 'late') window.__perfProbe.lateDeltas.push(dt);
      if (window.__perfProbe.running) origRaf(tick);
    };
    origRaf(tick);

    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const obs = new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            window.__perfProbe.longTasks.push(entry.duration);
          }
        });
        obs.observe({ entryTypes: ['longtask'] });
      } catch {}
    }
  });

  const beforeMetrics = (await cdp.send('Performance.getMetrics')).metrics;
  const startHeapMB = Number(
    ((beforeMetrics.find(m => m.name === 'JSHeapUsedSize')?.value ?? 0) / 1024 / 1024).toFixed(2)
  );

  // Записываем DevTools Performance Trace на первых 5 циклах + TopNotch + Popover
  const traceEvents = [];
  cdp.on('Tracing.dataCollected', ev => {
    traceEvents.push(...ev.value);
  });
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing,v8.execute',
  });

  for (let i = 0; i < 20; i++) {
    if (i === 5) {
      const traceDone = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
      await cdp.send('Tracing.end');
      await traceDone;
      await page.evaluate(() => {
        window.__perfProbe.segment = 'mid';
      });
    }
    if (i === 15) {
      await page.evaluate(() => {
        window.__perfProbe.segment = 'late';
      });
    }

    await page.getByTestId('project-open-btn').first().click();
    await page.waitForTimeout(580);

    if (i === 0) {
      await page.getByTestId('model-selector-btn').click();
      await page.waitForTimeout(340);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(320);
    }

    await page.getByTestId('overlay-close-btn').click();
    await page.waitForTimeout(680);
  }

  // Плюс раскрытие/сворачивание TopNotch
  await page.getByTestId('top-notch-trigger').click();
  await page.waitForTimeout(420);
  await page.getByTestId('notch-tab-settings').click();
  await page.waitForTimeout(320);
  await page.getByTestId('notch-close').click();
  await page.waitForTimeout(420);

  const afterMetrics = (await cdp.send('Performance.getMetrics')).metrics;
  const endHeapMB = Number(
    ((afterMetrics.find(m => m.name === 'JSHeapUsedSize')?.value ?? 0) / 1024 / 1024).toFixed(2)
  );

  const probe = await page.evaluate(() => {
    window.__perfProbe.running = false;
    return {
      allDeltas: window.__perfProbe.allDeltas.slice(3),
      earlyDeltas: window.__perfProbe.earlyDeltas.slice(3),
      lateDeltas: window.__perfProbe.lateDeltas,
      longTasks: window.__perfProbe.longTasks,
      maxRafCount: window.__perfProbe.maxRafCount,
      perfTierAttr: document.querySelector('.app-shell')?.getAttribute('data-perf-tier') ?? 'none',
    };
  });

  const video = recordFluidVideo ? page.video() : null;
  await context.close();
  if (video) {
    const src = await video.path();
    fs.copyFileSync(src, path.join(OUT_DIR, 'open-close-fluidity.webm'));
  }
  await browser.close();

  // Агрегируем статистику из DevTools Timeline (cycles 1..5)
  const timelineStats = {};
  for (const ev of traceEvents) {
    if (ev.ph === 'X' && ev.dur) {
      const k = ev.name;
      if (
        ['Layout', 'UpdateLayoutTree', 'Paint', 'CompositeLayers', 'RasterTask', 'FunctionCall', 'Commit'].includes(
          k
        )
      ) {
        if (!timelineStats[k]) timelineStats[k] = { count: 0, totalMs: 0, maxMs: 0 };
        const ms = ev.dur / 1000;
        timelineStats[k].count += 1;
        timelineStats[k].totalMs += ms;
        if (ms > timelineStats[k].maxMs) timelineStats[k].maxMs = ms;
      }
    }
  }
  for (const k of Object.keys(timelineStats)) {
    timelineStats[k].totalMs = Number(timelineStats[k].totalMs.toFixed(1));
    timelineStats[k].maxMs = Number(timelineStats[k].maxMs.toFixed(2));
  }

  // Сохраняем совместимый Chrome DevTools Performance Trace (откроется прямо в DevTools -> Performance -> Load profile)
  const tracePath = path.join(OUT_DIR, `devtools-trace-cpu${cpuRate}x.json`);
  fs.writeFileSync(tracePath, JSON.stringify({ traceEvents }));

  const metricDiff = name => {
    const a = afterMetrics.find(m => m.name === name)?.value ?? 0;
    const b = beforeMetrics.find(m => m.name === name)?.value ?? 0;
    return a - b;
  };

  return {
    phase,
    cpuRate,
    headedGpu,
    gpuRenderer: gpuInfo,
    overall20Cycles: summarizeDeltas(probe.allDeltas),
    cycles1to5: summarizeDeltas(probe.earlyDeltas),
    cycles16to20: summarizeDeltas(probe.lateDeltas),
    longTasksCount: probe.longTasks.length,
    longTasksMaxMs: Number(Math.max(0, ...probe.longTasks).toFixed(1)),
    maxConcurrentRafs: probe.maxRafCount,
    cdpLayoutCount: Math.round(metricDiff('LayoutCount')),
    cdpLayoutDurationMs: Number((metricDiff('LayoutDuration') * 1000).toFixed(1)),
    cdpRecalcStyleCount: Math.round(metricDiff('RecalcStyleCount')),
    cdpRecalcStyleDurationMs: Number((metricDiff('RecalcStyleDuration') * 1000).toFixed(1)),
    jsHeapStartMB: startHeapMB,
    jsHeapEndMB: endHeapMB,
    finalPerfTier: probe.perfTierAttr,
    traceCycles1to5Events: timelineStats,
  };
}

try {
  const cpu1x = await runBenchmark(1, { recordFluidVideo: true });
  const cpu4x = await runBenchmark(4, { recordFluidVideo: false });

  const report = {
    generatedAt: new Date().toISOString(),
    phase,
    cpu1x,
    cpu4x,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
