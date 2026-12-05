import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const directory = resolve(process.argv[2] ?? 'test-results/nova-016-202');
const read = async name => JSON.parse(await readFile(resolve(directory, name + '.json'), 'utf8'));

function stats(values) {
  const sorted = values.filter(value => value !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { median, min: sorted[0], max: sorted.at(-1), mad: medianOf(sorted.map(value => Math.abs(value - median))) };
}

function medianOf(input) {
  const sorted = [...input].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function aggregate(report, selectors) {
  return Object.fromEntries([1, 4].map(cpu => {
    const runs = report.runs.filter(run => run.cpu === cpu && !run.warmup);
    assert(runs.length >= 5, `Missing measured repeats at CPU ×${cpu} (${report.mode})`);
    assert(runs.every(run => run.data.parallelPeak >= 3 && run.saved.messages === 246));
    const phases = Object.keys(runs[0].metrics);
    return [cpu, {
      repeats: runs.length,
      peakConcurrent: runs.map(run => run.data.parallelPeak),
      results: Object.fromEntries(phases.map(phase => [
        phase,
        Object.fromEntries(Object.entries(selectors).map(([name, select]) => [
          name, stats(runs.map(run => select(run.metrics[phase]))),
        ])),
      ])),
      tierByRun: runs.map(({ data }) =>
        Object.fromEntries(Object.entries(data.phases).map(([phase, sample]) => [
          phase, [sample.startTier, sample.endTier],
        ]))),
    }];
  }));
}

const production = await read('production');
const react = await read('react');
const governor = await read('governor');
const trace = await read('trace-cpu4');
assert.equal(production.fixtureSha256, react.fixtureSha256);
assert.equal(production.sha, react.sha);
assert.equal(production.sha, governor.sha);
assert(governor.runs.length >= 3, 'Missing governor cycles');

const field = key => sample => sample[key];
const events = trace.traceEvents;
const tracePhases = {};
const eventNames = ['RunTask', 'FunctionCall', 'FireAnimationFrame', 'UpdateLayoutTree', 'Layout', 'PrePaint',
  'Paint', 'RasterTask', 'Commit', 'V8.GC_MC', 'MinorGC', 'MajorGC'];
for (const name of Object.keys(production.phaseMs)) {
  const start = events.find(event => event.name === `nova-202:${name}:start`);
  const end = events.find(event => event.name === `nova-202:${name}:end`);
  assert(start && end, `Missing User Timing marks for ${name}`);
  tracePhases[name] = Object.fromEntries(eventNames.map(label => {
    const phaseEvents = events.filter(event => event.name === label && event.ts >= start.ts && event.ts < end.ts &&
      (label === 'RasterTask' || (event.tid === start.tid && event.pid === start.pid)));
    return [label, { count: phaseEvents.length, totalMs: phaseEvents.reduce((sum, event) => sum + (event.dur ?? 0), 0) / 1000 }];
  }));
}

const output = {
  sha: production.sha,
  fixtureSha256: production.fixtureSha256,
  production: aggregate(production, Object.fromEntries(
    ['ms', 'fps', 'p95FrameMs', 'longTasks', 'longTaskMs', 'writes', 'requestsSucceeded',
      'transactionsCompleted', 'transactionsAborted', 'p95SaveMs'].map(key => [key, field(key)]),
  )),
  react: aggregate(react, Object.fromEntries(['ui', 'grid', 'history'].flatMap(region =>
    ['commits', 'renderMs'].map(key => [`${region}.${key}`, sample => sample.react[region][key]]),
  ))),
  tracePhases,
  governor: governor.runs.map(run => ({
    repeat: run.repeat,
    transitions: run.data.tiers.filter(event => event.phase).map(({ at, phase, tier }) => ({
      phase, tier, ms: at - run.data.phases[phase].start,
    })),
    recovery: run.metrics.recovery,
    recoveryEndTier: run.data.phases.recovery.endTier,
  })),
};
await writeFile(resolve(directory, 'summary.json'), JSON.stringify(output, null, 2) + '\n');
