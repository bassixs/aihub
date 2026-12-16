import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Analyze the separate instrumented pass, never run in a frame-time benchmark.
const directory = resolve(process.argv[2] ?? 'docs/audits/NOVA-016-202-recovery/after');
const results = [];
for (const device of ['desktop', 'mobile']) {
  const report = JSON.parse(await readFile(resolve(directory, device, 'react.json'), 'utf8'));
  for (const run of report.runs.filter(run => !run.warmup)) {
    const writes = run.data.writes.filter(w => w.phase === 'parallel');
    const seen = new Set();
    const timeline = [];
    let prior = [];
    for (const w of writes) {
      assert(w.method === 'put' && w.requestSuccess >= w.at && w.complete >= w.requestSuccess && !w.abort);
      assert.equal(w.messages, 240 + w.changes.length);
      const signature = JSON.stringify([w.draft, w.changes]);
      seen.add(signature);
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
      timeline.push({ revision: w.revision, changes, elapsedMs: w.at - run.data.phases.parallel.start,
        requestMs: w.requestSuccess - w.at, completeMs: w.complete - w.at });
      prior = w.changes;
    }
    assert.equal(prior.length, 6);
    assert.equal(prior.filter(m => Array.isArray(m) && m[1] === 'success').length, 3);
    assert.equal(writes.at(-1).draft, undefined);
    assert.equal(run.saved.revision, writes.at(-1).revision);
    assert.equal(run.saved.messages, 246);
    results.push({ sha: report.sha, device, cpu: run.cpu, repeat: run.repeat, puts: writes.length,
      distinctPayloads: seen.size, timeline });
  }
}
assert.equal(new Set(results.map(r => r.sha)).size, 1);
await writeFile(resolve(directory, 'writes.json'), JSON.stringify(results, null, 2) + '\n');
console.table(results.map(({ device, cpu, puts, distinctPayloads }) => ({ device, cpu, puts, distinctPayloads })));
