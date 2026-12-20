import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const directory = resolve(process.argv[2] ?? 'docs/audits/NOVA-016-202-phase-2');
// Reuse the immutable paired baseline for follow-up measurements.
const baseline = resolve(process.argv[3] ?? directory);
const read = async name => {
  const root = name.startsWith('before/') ? baseline : directory;
  return JSON.parse(await readFile(resolve(root, name + '.json'), 'utf8'));
};

function stats(samples) {
  const values = samples.filter(Number.isFinite);
  if (!values.length) return null;
  const medianOf = list => {
    list.sort((a, b) => a - b);
    const i = list.length >> 1;
    return list.length % 2 ? list[i] : (list[i - 1] + list[i]) / 2;
  };
  const median = medianOf(values);
  return { median, min: values[0], max: values.at(-1), mad: medianOf(values.map(x => Math.abs(x - median))) };
}

const summary = {};
const checks = [];
const check = (name, value, limit, pass = value <= limit) => checks.push({ name, value, limit, pass });
let reference;
for (const revision of ['before', 'after']) {
  const result = summary[revision] = {};
  for (const series of ['production', 'high', 'react', 'highReact']) {
    const react = series.toLowerCase().includes('react');
    const report = await read(revision + '/' + series + '/' + (react ? 'react' : 'production'));
    const { node, cpu, osRelease, chromium, headless, viewport, fixtureSha256, phaseMs, gpu } = report;
    const platform = { node, cpu, osRelease, chromium, headless, viewport, fixtureSha256, phaseMs, renderer: gpu.devices[0].deviceString };
    reference ??= platform;
    assert.deepEqual(platform, reference);
    assert.equal(report.high, series.startsWith('high'));
    result.sha ??= report.sha;
    assert.equal(result.sha, report.sha);
    const groups = result[series] = { rejected: report.rejected?.length ?? 0 };
    if (revision === 'after') assert.equal(groups.rejected, 0);
    for (const speed of [1, 4]) {
      const runs = report.runs.filter(run => run.cpu === speed && !run.warmup);
      assert.equal(runs.length, 5);
      assert.equal(report.runs.filter(run => run.cpu === speed && run.warmup).length, 1);
      const group = groups[speed] = {
        peak: runs.map(run => run.data.parallelPeak),
        switchMs: stats(runs.map(run => run.data.switchEnd - run.data.switchStart)),
      };
      for (const run of runs) {
        assert(run.data.parallelPeak >= 3 && run.saved.messages === 246 && run.saved.successes === 3);
        if (report.high) assert(run.data.tiers.every(event => event.tier === 'high'));
        for (const phase of Object.keys(phaseMs)) {
          const m = run.metrics[phase];
          assert.equal(m.transactionsAborted, 0);
          assert.equal(m.writes, m.puts + m.adds);
          assert.equal(m.writes, m.requestsSucceeded);
          assert.equal(m.writes, m.transactionsCompleted);
          if (phase !== 'parallel') assert.equal(m.writes, 0);
        }
      }
      for (const phase of Object.keys(runs[0].metrics)) {
        const metrics = runs.map(run => run.metrics[phase]);
        const fields = group[phase] = {};
        for (const key of Object.keys(metrics[0]).filter(key => key !== 'react')) {
          fields[key] = stats(metrics.map(m => m[key]));
        }
        if (react) for (const region of ['ui', 'history', 'grid']) {
          for (const key of ['commits', 'renderMs']) {
            fields[region + '.' + key] = stats(metrics.map(m => m.react[region][key]));
          }
        }
      }
    }
  }
}

const { before, after } = summary;
// NOVA-DEC-012 applies only to the approved three-request fixture.
const approvedFixture = reference.fixtureSha256 === 'bbaa1da956dfc846d30247fe65bcf21b988481113f339f96c3c5651b1d8d1a55';
for (const speed of [1, 4]) {
  for (const series of ['production', 'high']) {
    for (const phase of Object.keys(reference.phaseMs)) {
      const name = series + ' x' + speed + ' ' + phase;
      const base = before[series][speed][phase];
      const next = after[series][speed][phase];
      const floor = 0.95 * base.fps.median;
      check(name + ' fps >=', next.fps.median, floor, next.fps.median >= floor);
      check(name + ' p95', next.p95FrameMs.median, 1.05 * base.p95FrameMs.median);
    }
    const writes = after[series][speed].parallel.writes;
    if (approvedFixture) {
      check(series + ' x' + speed + ' max writes', writes.max, 18);
    } else {
      check(series + ' x' + speed + ' writes', writes.median, speed === 1 ? 16 : 14);
    }
  }
  for (const series of ['react', 'highReact']) {
    const next = after[series][speed];
    const label = series + ' x' + speed;
    if (approvedFixture) check(label + ' max writes', next.parallel.writes.max, 18);
    check(label + ' grid commits', next.parallel['grid.commits'].median, 4);
    check(label + ' history ms', next.parallel['history.renderMs'].median,
      0.7 * before[series][speed].parallel['history.renderMs'].median);
    check(label + ' draft commits', next.draft['history.commits'].max, 0);
  }
}
const auto = after.production[4];
for (const [phase, limit, priorMin] of [['grid', 80, 83.3], ['history', 50, 50.1], ['parallel', 90, 116.6]]) {
  const value = auto[phase].p95FrameMs.median;
  check(phase + ' absolute', value, limit);
  const min = Math.min(before.production[4][phase].p95FrameMs.min, priorMin);
  check(phase + ' below baseline min', value, min, value < min);
}
check('parallel -22%', auto.parallel.p95FrameMs.median, 116.7 * 0.78);
check('long tasks', auto.parallel.longTasks.median, 14);
check('long tasks ms', auto.parallel.longTaskMs.median, 1250);
const high = after.high[4].parallel.p95FrameMs.median;
check('high -20%', high, before.high[4].parallel.p95FrameMs.median * 0.8);
const best = before.high[4].parallel.p95FrameMs.min;
check('high below min', high, best, high < best);

const adaptation = [];
for (const series of ['governor', 'continuous']) {
  const report = await read('after/' + series + '/governor');
  assert.equal(report.sha, after.sha);
  for (const { data } of report.runs) {
    data.releases.forEach((release, i) => {
      const suffix = series === 'continuous' ? i + 1 : '';
      const pressure = data.phases['pressure' + suffix];
      const recovery = data.phases['recovery' + suffix];
      const events = data.tiers.filter(t => t.at >= pressure.start && t.at <= recovery.end);
      const load = events.filter(t => t.at < release);
      const rest = events.filter(t => t.at >= release);
      const lite = load.find(t => t.tier === 'lite');
      const balanced = rest.find(t => t.tier === 'balanced');
      const high = rest.find(t => t.tier === 'high');
      const cycle = { series, initial: pressure.startTier, load: load.map(t => t.tier), rest: rest.map(t => t.tier),
        liteMs: lite ? lite.at - pressure.start : null, balancedMs: balanced ? balanced.at - release : null,
        highMs: high ? high.at - release : null };
      adaptation.push(cycle);
      check('cycle ' + adaptation.length, cycle, 'high → balanced → lite ≤1500 → balanced ≤3000 → high ≤5000',
        cycle.initial === 'high' && cycle.load.join() === 'balanced,lite' && cycle.rest.join() === 'balanced,high' &&
        cycle.liteMs <= 1500 && cycle.balancedMs <= 3000 && cycle.highMs <= 5000);
    });
  }
}
assert.equal(adaptation.length, 6);
await writeFile(resolve(directory, 'comparison.json'), JSON.stringify({ reference, summary, checks, adaptation }, null, 2) + '\n');
console.table(checks.filter(c => !c.pass));
if (checks.some(c => !c.pass)) process.exitCode = 1;
