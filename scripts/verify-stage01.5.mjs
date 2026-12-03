import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5173/aihub/';
const OUT_DIR = path.resolve(process.cwd(), 'docs/stage01.5-artifacts');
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

async function launchBrowser() {
  const args = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'];
  try {
    return { browser: await chromium.launch({ headless: false, args }), headedGpu: true };
  } catch {
    return { browser: await chromium.launch({ headless: true, args }), headedGpu: false };
  }
}

async function captureScreenshotsAndVideos() {
  const { browser } = await launchBrowser();

  // 1. Desktop скриншоты + видео 1 (раскрытие, вкладки, закрытие X / Escape / клик вне, поверх проекта)
  const ctx1 = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: TMP_VIDEO_DIR, size: { width: 1280, height: 720 } },
  });
  const p1 = await ctx1.newPage();
  await p1.goto(BASE_URL, { waitUntil: 'networkidle' });
  await p1.waitForTimeout(450);

  await p1.screenshot({ path: path.join(OUT_DIR, '01-notch-collapsed-desktop.png') });
  await p1.screenshot({
    path: path.join(OUT_DIR, '02-notch-collapsed-closeup.png'),
    clip: { x: 470, y: 0, width: 500, height: 120 },
  });

  await p1.getByTestId('top-notch-trigger').click();
  await p1.waitForSelector('[data-testid="top-notch-panel"]');
  await p1.waitForTimeout(420);
  await p1.screenshot({ path: path.join(OUT_DIR, '03-notch-expanded-modes.png') });

  await p1.getByTestId('notch-tab-settings').click();
  await p1.waitForTimeout(340);
  await p1.screenshot({ path: path.join(OUT_DIR, '04-notch-expanded-settings.png') });

  // Закрываем разными способами: крестик, Escape, клик вне панели
  await p1.getByTestId('notch-close').click();
  await p1.waitForTimeout(500);

  await p1.getByTestId('top-notch-trigger').click();
  await p1.waitForTimeout(360);
  await p1.keyboard.press('Escape');
  await p1.waitForTimeout(500);

  await p1.getByTestId('top-notch-trigger').click();
  await p1.waitForTimeout(360);
  await p1.mouse.click(24, 220);
  await p1.waitForTimeout(500);

  // Открытие поверх рабочего окна проекта
  await p1.getByTestId('home-prompt-input').fill('Стеклянная оранжерея');
  await p1.getByTestId('home-submit-btn').click();
  await p1.waitForSelector('[data-testid="generation-result-image"]', { timeout: 12000 });
  await p1.getByTestId('top-notch-trigger').click();
  await p1.waitForSelector('[data-testid="top-notch-panel"]');
  await p1.waitForTimeout(400);
  await p1.screenshot({ path: path.join(OUT_DIR, '05-notch-over-project-overlay.png') });

  await p1.keyboard.press('Escape');
  await p1.waitForTimeout(500);

  const video1 = p1.video();
  await ctx1.close();
  if (video1) {
    fs.copyFileSync(await video1.path(), path.join(OUT_DIR, '01-notch-transitions-and-tabs.webm'));
  }

  // 2. Мобильный скриншот 390x844
  const ctxMob = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pMob = await ctxMob.newPage();
  await pMob.goto(BASE_URL, { waitUntil: 'networkidle' });
  await pMob.waitForTimeout(350);
  await pMob.screenshot({ path: path.join(OUT_DIR, '06-notch-mobile-390.png') });
  await ctxMob.close();

  await browser.close();
}

async function run30CycleNotchBenchmark(cpuRate, { recordVideo = false } = {}) {
  const { browser, headedGpu } = await launchBrowser();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...(recordVideo
      ? { recordVideo: { dir: TMP_VIDEO_DIR, size: { width: 1280, height: 720 } } }
      : {}),
  });
  const page = await context.newPage();
  const cdp = await page.context().newCDPSession(page);

  if (cpuRate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  }
  await cdp.send('Performance.enable');

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(350);

  const gpuRenderer = await page.evaluate(() => {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return 'No WebGL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch {
      return 'Unknown';
    }
  });

  await page.evaluate(() => {
    window.__notchPerf = {
      deltas: [],
      longTasks: [],
      running: true,
    };
    let prev = performance.now();
    const tick = ts => {
      window.__notchPerf.deltas.push(ts - prev);
      prev = ts;
      if (window.__notchPerf.running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    if (typeof PerformanceObserver !== 'undefined') {
      try {
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            window.__notchPerf.longTasks.push(e.duration);
          }
        }).observe({ entryTypes: ['longtask'] });
      } catch {}
    }
  });

  const cdpStart = await cdp.send('Performance.getMetrics');
  const mStart = Object.fromEntries(cdpStart.metrics.map(m => [m.name, m.value]));
  const tabs = ['modes', 'balance', 'settings', 'profile'];

  for (let i = 0; i < 30; i++) {
    await page.getByTestId('top-notch-trigger').click();
    await page.waitForSelector('[data-testid="top-notch-panel"]');
    await page.getByTestId(`notch-tab-${tabs[i % tabs.length]}`).click();
    await page.waitForTimeout(160);

    if (i % 3 === 0) {
      await page.getByTestId('notch-close').click();
    } else if (i % 3 === 1) {
      await page.keyboard.press('Escape');
    } else {
      await page.mouse.click(24, 220);
    }
    await page.waitForTimeout(430);
  }

  // Серия быстрых прерываний для видео (если включена запись)
  if (recordVideo) {
    for (let i = 0; i < 10; i++) {
      const closeBtn = page.getByTestId('notch-close');
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click({ force: true, timeout: 500 }).catch(() => {});
      } else {
        await page.getByTestId('top-notch-trigger').click({ force: true, timeout: 500 }).catch(() => {});
      }
      await page.waitForTimeout(55);
    }
    if (await page.getByTestId('notch-close').isVisible().catch(() => false)) {
      await page.getByTestId('notch-close').click({ force: true }).catch(() => {});
    }
    await page.waitForTimeout(480);
  }

  const cdpEnd = await cdp.send('Performance.getMetrics');
  const mEnd = Object.fromEntries(cdpEnd.metrics.map(m => [m.name, m.value]));

  const summary = await page.evaluate(() => {
    window.__notchPerf.running = false;
    const shell = document.querySelector('.app-shell');
    const trigger = document.querySelector('[data-testid="top-notch-trigger"]');
    const morph = document.querySelector('[data-testid="top-notch-morph"]');
    const rect = morph ? morph.getBoundingClientRect() : null;
    const cs = trigger ? getComputedStyle(trigger) : null;
    return {
      deltas: window.__notchPerf.deltas.slice(1),
      longTasks: window.__notchPerf.longTasks,
      finalPerfTier: shell?.getAttribute('data-perf-tier') ?? 'none',
      hairlineCount: document.querySelectorAll('.top-edge-hairline').length,
      panelCount: document.querySelectorAll('[data-testid="top-notch-panel"]').length,
      triggerOpacity: cs?.opacity ?? null,
      triggerVisibility: cs?.visibility ?? null,
      settledRect: rect
        ? {
            x: Number(rect.x.toFixed(2)),
            y: Number(rect.y.toFixed(2)),
            width: Number(rect.width.toFixed(2)),
            height: Number(rect.height.toFixed(2)),
          }
        : null,
    };
  });

  if (recordVideo) {
    const v = page.video();
    await context.close();
    if (v) {
      fs.copyFileSync(await v.path(), path.join(OUT_DIR, '02-notch-30-cycles-and-interrupts.webm'));
    }
  } else {
    await context.close();
  }
  await browser.close();

  const layoutCount = Math.round((mEnd.LayoutCount ?? 0) - (mStart.LayoutCount ?? 0));
  const layoutDurationMs = Number((((mEnd.LayoutDuration ?? 0) - (mStart.LayoutDuration ?? 0)) * 1000).toFixed(1));
  const recalcCount = Math.round((mEnd.RecalcStyleCount ?? 0) - (mStart.RecalcStyleCount ?? 0));

  return {
    cpuRate,
    headedGpu,
    gpuRenderer,
    cycles30: summarizeDeltas(summary.deltas),
    longTasksCount: summary.longTasks.length,
    longTasksMaxMs: summary.longTasks.length
      ? Number(Math.max(...summary.longTasks).toFixed(1))
      : 0,
    cdpLayoutCount: layoutCount,
    cdpLayoutDurationMs: layoutDurationMs,
    cdpRecalcStyleCount: recalcCount,
    jsHeapStartMB: Number(((mStart.JSHeapUsedSize ?? 0) / (1024 * 1024)).toFixed(2)),
    jsHeapEndMB: Number(((mEnd.JSHeapUsedSize ?? 0) / (1024 * 1024)).toFixed(2)),
    settledRect: summary.settledRect,
    hairlineCount: summary.hairlineCount,
    panelCountAfterClose: summary.panelCount,
    triggerOpacity: summary.triggerOpacity,
    triggerVisibility: summary.triggerVisibility,
    finalPerfTier: summary.finalPerfTier,
  };
}

async function main() {
  await captureScreenshotsAndVideos();
  const cpu1x = await run30CycleNotchBenchmark(1, { recordVideo: true });
  const cpu4x = await run30CycleNotchBenchmark(4, { recordVideo: false });

  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true });

  const report = {
    generatedAt: new Date().toISOString(),
    cpu1x,
    cpu4x,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
