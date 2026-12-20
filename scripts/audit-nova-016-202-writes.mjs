import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Analyze the separate instrumented pass, never run in a frame-time benchmark.
const directory = resolve(process.argv[2] ?? 'docs/audits/NOVA-016-202-QA/after');
const results = [];
for (const device of ['desktop', 'mobile', 'desktop-high', 'mobile-high']) {
  const report = JSON.parse(await readFile(resolve(directory, device, 'react.json'), 'utf8'));
  assert.equal(report.high, device.endsWith('-high'));
  assert.equal(report.fixtureSha256, 'bbaa1da956dfc846d30247fe65bcf21b988481113f339f96c3c5651b1d8d1a55');
  assert.equal(report.viewport.width, device.startsWith('mobile') ? 390 : 1440);
  const runs = report.runs.filter(run => !run.warmup);
  assert.deepEqual([...new Set(runs.map(run => run.cpu))].sort(), [1, 4]);
  for (const run of runs) {
    const writes = run.data.writes.filter(w => w.phase === 'parallel');
    assert(writes.length > 0 && writes.length <= 18);
    assert.equal(run.saved.successes, 3);
    assert(run.data.parallelPeak >= 3);
    const seen = new Set();
    const timeline = [];
    let prior = [];
    for (const w of writes) {
      assert(w.method === 'put' && w.requestSuccess >= w.at && w.complete >= w.requestSuccess && !w.abort);
      assert.equal(w.messages, 240 + w.changes.length);
      const signature = JSON.stringify([w.draft, w.changes]);
      assert(!seen.has(signature), 'Repeated projection requires full payload review');
      seen.add(signature);
      assert(Number.isSafeInteger(w.snapshotBytes) && w.snapshotBytes > 0);
      const changes = [];
      if (w.draft) changes.push(w.draft);
      for (const [i, state] of w.changes.entries()) {
        if (typeof state === 'string') {
          if (prior[i]) assert.equal(state, prior[i]);
          continue;
        }
        const [prompt, status, stage] = state;
        assert.equal(prompt, w.changes[i - 1]);
        if (prior[i]?.[1] === 'success') assert.equal(status, 'success');
        if (stage !== prior[i]?.[2]) changes.push([prompt, status, stage]);
      }
      timeline.push({ snapshotBytes: w.snapshotBytes, revision: w.revision, changes, elapsedMs: w.at - run.data.phases.parallel.start,
        requestMs: w.requestSuccess - w.at, completeMs: w.complete - w.at });
      prior = w.changes;
    }
    assert.equal(prior.length, 6);
    assert.equal(prior.filter(m => Array.isArray(m) && m[1] === 'success').length, 3);
    assert.equal(writes.at(-1).draft, undefined);
    assert.equal(run.saved.revision, writes.at(-1).revision);
    assert.equal(run.saved.messages, 246);
    results.push({ sha: report.sha, device, cpu: run.cpu, repeat: run.repeat, puts: writes.length,
      distinctPayloads: seen.size, totalBytes: writes.reduce((sum, w) => sum + w.snapshotBytes, 0), timeline });
  }
}
assert.equal(new Set(results.map(r => r.sha)).size, 1);
await writeFile(resolve(directory, 'writes.json'), JSON.stringify(results, null, 2) + '\n');
console.table(results.map(({ device, cpu, puts, distinctPayloads }) => ({ device, cpu, puts, distinctPayloads })));
