// Isolated Chromium trace. Run after npm run build, never for acceptance numbers.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const speed = process.argv.includes('--native') ? 1 : 4;
assert(process.env.NOVA_HIGH !== '1' && process.env.NOVA_MOBILE !== '1', 'Desktop auto mode required');
const out = resolve(speed === 1 ? 'test-results/202-layers-native' : 'test-results/202-layers');
await mkdir(out, { recursive: true });
let runner = await readFile('scripts/profile-nova-016-202.mjs', 'utf8');
function replace(from, to) {
  assert.equal(runner.split(from).length, 2, from);
  runner = runner.replace(from, to);
}

function watchLights() {
  const nodes = [...document.querySelectorAll('.project-overlay-frame .luminous-orb, .project-overlay-frame .luminous-caustic')];
  const last = new Map(nodes.map(el => [el, el.style.transform]));
  const groups = [...new Set(nodes.map(el => el.closest('.luminous-frame')))];
  const labels = new Map(nodes.map(el => {
    const group = el.closest('.luminous-frame');
    const id = group.classList.contains('luminous-frame--overlay') ? 'O' : 'R' + groups.indexOf(group);
    const layer = el.classList.contains('luminous-caustic') ? 'C' : el.classList.contains('luminous-orb--1') ? 'A' : 'B';
    return [el, id + layer];
  }));
  const observer = new MutationObserver(records => {
    const updates = [];
    for (const { target } of records) {
      if (target.style.transform === last.get(target)) continue;
      last.set(target, target.style.transform);
      updates.push(labels.get(target));
    }
    if (updates.length) performance.mark('layer:' + updates.join('+'));
  });
  for (const node of nodes) observer.observe(node, { attributes: true, attributeFilter: ['style'] });
}

// Keep the full application, fixture, three concurrent requests and all phase
// timings. Only the diagnostic copy runs one warmup, a control and a trace.
replace("for (const cpu of mode === 'trace' ? [4] : mode === 'governor' ? [1] : [1, 4])", `for (const cpu of [${speed}])`);
replace('async function workload(page)', 'async function workload(page, cdp, capture)');
replace('await workload(page);', 'await workload(page, cdp, repeat === 2);');
replace('disabled-by-default-v8.cpu_profiler', 'viz,cc,gpu');
replace("  await waitForPhase(page, 'recovery', phaseMs.recovery, async () => {});", `
  const finish = capture ? await startTrace(cdp) : null;
  if (capture) await page.evaluate(${watchLights.toString()});
  await waitForPhase(page, 'recovery', phaseMs.recovery, async () => {});
  if (finish) await writeFile(resolve(output, 'trace.json'), await finish());`);
replace('function sampleFrame(time) {', `function sampleFrame(time) {
    if (phase === 'recovery' && window.__traceLights) performance.mark('frame:' + time);`);
replace('const nodes = [...document.querySelectorAll', 'window.__traceLights = true; const nodes = [...document.querySelectorAll');
const path = resolve(out, 'run.mjs');
await writeFile(path, runner);
if (!process.argv.includes('--reuse')) {
  process.argv.splice(2, 2, 'production', out);
  process.env.NOVA_PROFILE_REPEATS = '2';
  await import(pathToFileURL(path));
}

// Keep the raw CDP stream local. Only relative timestamps and synthetic layer
// labels are exported. No DrawFrame is attributed solely by nearest timestamp.
const events = JSON.parse(await readFile(resolve(out, 'trace.json'), 'utf8')).traceEvents.sort((a,b) => a.ts-b.ts);
const report = JSON.parse(await readFile(resolve(out, 'production.json'), 'utf8'));
assert.equal(report.runs.length, 3);
assert(report.runs.every(run => run.cpu === speed && run.data.parallelPeak >= 3));
const frames = events.filter(e => e.name.startsWith('frame:'));
const rows = frames.map(({ name, ts }, index) => {
  const end = frames[index+1]?.ts ?? Infinity;
  const time = Number(name.slice(6));
  const interval = index ? time - Number(frames[index-1].name.slice(6)) : 0;
  const row = { index, dt: +interval.toFixed(1), at: (ts - frames[0].ts)/1000 };
  for (const e of events) {
    if (e.ts < ts || e.ts >= end) continue;
    if (e.name.startsWith('layer:')) row.layers = e.name.slice(6);
  }
  return row;
});
const first = rows.find(row => row.layers?.startsWith('O'));
assert(first);
const label = {
  'Paint': 'paint', 'ProxyImpl::Commit': 'commit',
  'DirectRenderer::DrawFrame': 'draw', 'Display::DrawAndSwap': 'composite',
};
const layers = events.filter(e => e.name.startsWith('layer:'));
for (const [i, layer] of layers.entries()) {
  const frame = frames.findLastIndex(e => e.ts <= layer.ts);
  if (frame < 0) continue;
  const row = rows[frame];
  row.slot = (frame-first.index+6*frames.length)%6;
  row.mark = (layer.ts-frames[0].ts)/1000;
  const end = layers[i+1]?.ts ?? frames.at(-1).ts;
  for (const e of events) {
    if (e.ts < layer.ts || e.ts >= end || e.ph !== 'X' || !Object.hasOwn(label,e.name)) continue;
    (row[label[e.name]] ??= []).push([(e.ts-layer.ts)/1000,e.dur/1000]);
  }
}
const runs = report.runs.map(({data,metrics,repeat}) => ({
  repeat, tier: data.phases.recovery.startTier,
  changes: data.tiers.filter(t=>t.phase==='recovery').map(t=>[t.tier,Math.round(t.at-data.phases.recovery.start)]),
  frames: data.phases.recovery.frames.map(x=>+x.toFixed(1)), metrics: metrics.recovery,
}));
assert.deepEqual(rows.slice(1).map(row=>row.dt),runs[2].frames);
const {sha,chromium,node,cpu,fixtureSha256} = report;
await writeFile(resolve(out,'layers.json'), JSON.stringify({sha,chromium,node,cpu,speed,fixtureSha256,runs,rows},null,2)+'\n');
