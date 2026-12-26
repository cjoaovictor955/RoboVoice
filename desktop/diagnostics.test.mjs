import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { diagnosticTools, runDiagnostic } from './diagnostics.mjs';

const binary = process.env.RV_DIAGNOSTIC_TOOL || fileURLToPath(new URL('./native/build/rvtool.exe', import.meta.url));
const sample = {
  peakDb: -12, rmsDb: -15, noiseDb: -65, clipFraction: 0, vad: 1, freqHz: 440, snrDb: 50,
  outPeakDb: -12, outRmsDb: -15, gateGainDb: 0, limiterGainDb: 0, zeroCrossingHz: 440,
  pcm: 'PRIVATE_AUDIO', other: 'PRIVATE_CONTENT',
};

test('schemas and strict validation reject incorrect arguments before invoking the DSP', async () => {
  assert.equal(diagnosticTools.length, 12);
  assert.equal(new Set(diagnosticTools.map(tool => tool.name)).size, 12);
  let calls = 0;
  const deps = { analyze: () => calls++, benchmark: () => calls++ };
  for (const tool of diagnosticTools) {
    assert.equal(tool.inputSchema.additionalProperties, false);
    for (const input of [null, [], 'wrong', { file: 'arbitrary' }, JSON.parse('{"__proto__":{}}')]) {
      await assert.rejects(runDiagnostic(tool.name, input, deps), /inválidos/);
    }
    for (const [key, spec] of Object.entries(tool.inputSchema.properties)) {
      for (const value of [spec.minimum - 1, spec.maximum + 1, spec.default + .5, NaN, Infinity, '3', null]) {
        await assert.rejects(runDiagnostic(tool.name, { [key]: value }, deps), /limites/);
      }
    }
  }
  await assert.rejects(runDiagnostic('studio_unknown', {}, deps), /inválidos/);
  assert.equal(calls, 0);
});

test('system data excludes identity and event-loop metrics are measured locally', async () => {
  const sys = await runDiagnostic('studio_system', {});
  assert.deepEqual(Object.keys(sys).sort(), ['arch', 'node', 'parallelism', 'platform', 'uptimeSec']);
  assert.ok(sys.parallelism > 0);
  const mem = await runDiagnostic('studio_memory', {});
  assert.ok(mem.rssMiB > 0 && mem.totalMiB >= mem.freeMiB && mem.heapTotalMiB >= mem.heapUsedMiB);
  const loop = await runDiagnostic('studio_event_loop', { durationMs: 100 });
  assert.ok(loop.samples > 0 && loop.durationMs >= 100);
  assert.ok(loop.maxDelayMs >= loop.p95DelayMs && loop.p95DelayMs >= 0);
  assert.ok(loop.utilizationPct >= 0 && loop.utilizationPct <= 100);
});

test('PCM is bounded, deterministic, local and never returned', async () => {
  const chunks = [];
  const deps = { analyze(config, pcm) {
    assert.equal(config.rate, 96000);
    assert.ok(Buffer.isBuffer(pcm) && pcm.length === 192000);
    chunks.push(pcm);
    return sample;
  } };
  for (const name of ['frequency_sweep', 'gain', 'gate', 'limiter', 'clipping', 'noise', 'regression']) {
    const result = await runDiagnostic('studio_' + name, { rate: 96000 }, deps);
    const json = JSON.stringify(result);
    assert.ok(Buffer.byteLength(json) < 12000);
    assert.doesNotMatch(json, /PRIVATE|pcm/);
    if (name === 'regression') {
      assert.equal(result.ok, false);
      assert.equal(result.checks.gain, false);
      assert.equal(result.checks.limiter, false);
    } else assert.ok(result.rows.length >= 3);
  }
  chunks.length = 0;
  await runDiagnostic('studio_noise', { rate: 96000 }, deps);
  await runDiagnostic('studio_noise', { rate: 96000 }, deps);
  assert.ok(chunks[0].every(x => x === 0));
  assert.ok(chunks[1].some(x => x !== 0));
  assert.deepEqual(chunks[2], chunks[6]);
  const clipping = [];
  await runDiagnostic('studio_clipping', { rate: 8000 }, {
    analyze(_, pcm) {
      let clipped = 0;
      for (let i = 0; i < pcm.length; i += 2) {
        const x = pcm.readInt16LE(i);
        if (x === 32767 || x === -32768) clipped++;
      }
      clipping.push(clipped);
      return sample;
    },
  });
  assert.equal(clipping[0], 0);
  assert.ok(clipping[1] > 0 && clipping[2] > clipping[1]);
});

test('batch computes the median and hides provider details on failure', async () => {
  const times = [10, 30, 20, 4];
  const result = await runDiagnostic('studio_batch_benchmark', { runs: 4 }, {
    benchmark(args) {
      assert.deepEqual(args, { rate: 48000, seconds: 3 });
      return { elapsedMs: times.shift(), speedup: 2, cpuPct: 50, extra: 'PRIVATE' };
    },
  });
  assert.equal(result.medianMs, 15);
  assert.equal(result.maxMs, 30);
  assert.equal(result.minMs, 4);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  for (const analyze of [() => ({ ...sample, rmsDb: NaN }), () => { throw new Error('PRIVATE'); }]) {
    await assert.rejects(runDiagnostic('studio_gain', {}, { analyze }), { message: 'Não foi possível concluir o diagnóstico local.' });
  }
});

test('deadline ends an unresponsive request and stops the remaining batch', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  let finish;
  const job = runDiagnostic('studio_gain', {}, {
    analyze() { calls++; return new Promise(resolve => { finish = resolve; }); },
  });
  t.mock.timers.tick(10000);
  await assert.rejects(job, /esgotado/);
  finish(sample);
  await Promise.resolve();
  assert.equal(calls, 1);
});

test('integrity detects changed, missing, unexpected and unsafe paths without listing any', async () => {
  const original = process.cwd();
  const root = mkdtempSync(path.join(tmpdir(), 'rv-diagnostics-'));
  try {
    process.chdir(root);
    mkdirSync('runtime/panel', { recursive: true });
    mkdirSync('dist/client', { recursive: true });
    const inventory = {};
    for (const name of ['RoboVoice.exe', 'RoboVoice-MCP.exe', 'runtime/node.exe', 'runtime/rvtool.exe',
      'runtime/rvdsp.dll', 'runtime/studio.cjs', 'runtime/panel/index.html', 'dist/client/index.html']) {
      writeFileSync(name, 'fixture');
      inventory[name] = createHash('sha256').update('fixture').digest('hex');
    }
    const check = async map => {
      writeFileSync('runtime/integrity.json', JSON.stringify(map));
      return runDiagnostic('studio_integrity', {});
    };
    writeFileSync('runtime/lock.json', 'not part of inventory');
    assert.deepEqual(await check(inventory), {
      ok: true, expected: 8, checked: 8, missing: 0, changed: 0, unexpected: 0, invalid: 0,
    });
    unlinkSync('RoboVoice.exe');
    writeFileSync('runtime/node.exe', 'changed');
    writeFileSync('private.txt', 'extra');
    assert.deepEqual(await check(inventory), {
      ok: false, expected: 8, checked: 7, missing: 1, changed: 1, unexpected: 1, invalid: 0,
    });
    for (const name of ['../file', '/absolute', 'C:/path', 'folder\\..\\bad', 'NUL', 'runtime/lock.json']) {
      const result = await check({ ...inventory, [name]: inventory['RoboVoice.exe'] });
      assert.equal(result.invalid, 1);
      assert.equal(result.checked, 0);
    }
  } finally {
    process.chdir(original);
    rmSync(root, { recursive: true });
  }
});

test('real rvtool and rvdsp exercise microphone-free reference levels', {
  skip: !existsSync(binary) && !process.env.RV_DIAGNOSTIC_TOOL && 'Build desktop/native first for native integration',
}, async () => {
  function run(args, keys, input) {
    const output = execFileSync(binary, args.map(String), { input, windowsHide: true, timeout: 5000 });
    assert.equal(output.length, keys.length * 4 + (input?.length || 0));
    return Object.fromEntries(keys.map((key, i) => [key, output.readFloatLE(i * 4)]));
  }
  const deps = {
    analyze(c, pcm) {
      return run(['analyze', c.rate, c.gainDb ?? 0, c.gateDb ?? -50, c.highpassHz, c.lowpassHz ?? 0,
        c.limiterDb ?? -1, c.gateReductionDb, 8], Object.keys(sample).slice(0, 12), pcm);
    },
    benchmark(c) { return run(['bench', c.rate, c.seconds], ['elapsedMs', 'speedup', 'cpuPct', 'checksum']); },
  };
  for (const rate of [8000, 44100, 48000, 96000]) {
    const result = await runDiagnostic('studio_regression', { rate }, deps);
    assert.equal(result.ok, true, JSON.stringify(result.checks));
  }
  const check = async name => (await runDiagnostic('studio_' + name, {}, deps)).rows;
  const sweep = await check('frequency_sweep');
  assert.ok(sweep[0].deltaDb < -12 && sweep.at(-1).deltaDb < -12);
  assert.ok(Math.abs(sweep.find(row => row.hz === 1000).deltaDb) < 1);
  assert.ok((await check('gain')).every(row => Math.abs(row.errorDb) < .1));
  assert.ok((await check('gate'))[0].gateGainDb < -20);
  assert.ok((await check('noise'))[0].rmsDb <= -100);
  assert.ok((await check('clipping')).at(-1).clipFraction > .6);
  assert.ok((await check('limiter')).every(row => Math.abs(row.outPeakDb - row.limiterDb) < .1));
  assert.ok((await check('batch_benchmark')).every(row => row.elapsedMs > 0));
});
