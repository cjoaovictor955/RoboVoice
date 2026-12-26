import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { availableParallelism, freemem, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';

const integer = (minimum, maximum, value) => ({ type: 'integer', minimum, maximum, default: value });
const rate = integer(8000, 96000, 48000);
const tool = (name, description, properties = {}) => ({
  name: 'studio_' + name, description,
  inputSchema: { type: 'object', properties, additionalProperties: false },
});

export const diagnosticTools = [
  tool('system', 'Plataforma, arquitetura e paralelismo disponíveis. Sem dados de identidade.'),
  tool('memory', 'Memória física e uso do processo local em MiB.'),
  tool('event_loop', 'Atraso dos temporizadores e ocupação do servidor local.', { durationMs: integer(100, 1500, 250) }),
  tool('frequency_sweep', 'Resposta em dB dos filtros de 200 Hz e 3 kHz com tons sintéticos.', { rate }),
  tool('gain', 'Ganho aplicado e erro de nível com um tom de referência.', { rate }),
  tool('noise', 'Mede ruído branco sintético em três níveis e silêncio digital.', { rate }),
  tool('clipping', 'Compara a saturação de entrada em três amplitudes sintéticas.', { rate }),
  tool('gate', 'Mede a atenuação do gate acima e abaixo do limiar de −45 dBFS.', { rate }),
  tool('limiter', 'Compara o pico de saída com três tetos do limitador.', { rate }),
  tool('batch_benchmark', 'Repete o benchmark nativo e calcula a mediana. O percentual mede tempo relativo ao áudio.', {
    rate, seconds: integer(1, 10, 3), runs: integer(2, 5, 3),
  }),
  tool('regression', 'Verifica silêncio, frequência, ganho, gate, limitador e saturação contra referências fixas.', { rate }),
  tool('integrity', 'Compara os arquivos da distribuição com o inventário SHA-256 local. Retorna apenas contagens e sucesso.'),
];

function validate(name, args) {
  const schema = diagnosticTools.find(t => t.name === name)?.inputSchema;
  if (!schema || !args || typeof args !== 'object' || Array.isArray(args)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(args))
      || Object.keys(args).some(key => !Object.hasOwn(schema.properties, key))) {
    throw new Error('Diagnóstico ou parâmetros inválidos.');
  }
  return Object.fromEntries(Object.entries(schema.properties).map(([key, spec]) => {
    const value = Object.hasOwn(args, key) ? args[key] : spec.default;
    if (!Number.isInteger(value) || value < spec.minimum || value > spec.maximum) {
      throw new Error('Valor fora dos limites do diagnóstico.');
    }
    return [key, value];
  }));
}

const round = n => Math.round(n * 1e5) / 1e5;
const mib = n => round(n / 1048576);
function memory() {
  const { rss, heapTotal, heapUsed, external, arrayBuffers } = process.memoryUsage();
  return {
    totalMiB: mib(totalmem()), freeMiB: mib(freemem()), rssMiB: mib(rss), heapTotalMiB: mib(heapTotal),
    heapUsedMiB: mib(heapUsed), externalMiB: mib(external), arrayBuffersMiB: mib(arrayBuffers),
  };
}

async function eventLoop(durationMs, signal) {
  const start = performance.now();
  const baseline = performance.eventLoopUtilization();
  const delays = [];
  do {
    const before = performance.now();
    await wait(10, undefined, { signal });
    delays.push(Math.max(0, performance.now() - before - 10));
  } while (performance.now() - start < durationMs);
  delays.sort((a, b) => a - b);
  return {
    durationMs: round(performance.now() - start), samples: delays.length,
    utilizationPct: round(performance.eventLoopUtilization(baseline).utilization * 100),
    p95DelayMs: round(delays[Math.ceil(delays.length * .95) - 1]), maxDelayMs: round(delays.at(-1)),
  };
}

// Only these numbers can cross the MCP boundary, never the PCM or provider metadata.
function measurements(data, keys) {
  return Object.fromEntries(keys.map(key => {
    if (!Number.isFinite(data?.[key])) throw new Error('Medição inválida.');
    return [key, round(data[key])];
  }));
}

function signalPcm(rate, peakDb, hz) {
  const pcm = Buffer.alloc(rate * 2);
  const peak = 32768 * 10 ** (peakDb / 20);
  let seed = 8731;
  for (let i = 0; i < rate; i++) {
    // Repeat the same deterministic broadband signal at each test level.
    if (!hz) seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = hz ? Math.sin(2 * Math.PI * hz * i / rate) : seed / 2147483648 - 1;
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(peak * x))), i * 2);
  }
  return pcm;
}

const measurementsKeys = ['rmsDb', 'peakDb', 'outPeakDb', 'outRmsDb', 'noiseDb', 'snrDb',
  'clipFraction', 'gateGainDb', 'limiterGainDb', 'vad', 'zeroCrossingHz'];
async function audioTest(name, rate, analyze, signal) {
  const rows = [];
  async function probe(peakDb, config = {}, hz = 440) {
    signal.throwIfAborted();
    const data = await analyze({ rate, highpassHz: 0, gateReductionDb: 0, ...config }, signalPcm(rate, peakDb, hz));
    const result = measurements(data, measurementsKeys);
    return { ...result, deltaDb: round(result.outRmsDb - result.rmsDb) };
  }
  switch (name) {
    case 'studio_frequency_sweep':
      for (const hz of [60, 100, 200, 440, 1000, 2000, 3000, 3500, 6000, 10000, 16000]) {
        if (hz <= rate * .45) rows.push({ hz, ...await probe(-18, { highpassHz: 200, lowpassHz: 3000 }, hz) });
      }
      break;
    case 'studio_gain':
      for (const gainDb of [-12, 0, 6, 12]) {
        const sample = await probe(-24, { gainDb });
        rows.push({ gainDb, ...sample, errorDb: round(sample.deltaDb - gainDb) });
      }
      break;
    case 'studio_noise':
      for (const levelDb of [null, -60, -40, -20]) {
        rows.push({ levelDb, ...await probe(levelDb ?? -Infinity, {}, 0) });
      }
      break;
    case 'studio_clipping':
      for (const levelDb of [-6, 1, 6]) rows.push({ levelDb, ...await probe(levelDb) });
      break;
    case 'studio_gate':
      for (const levelDb of [-65, -52, -38, -20]) {
        rows.push({ levelDb, ...await probe(levelDb, { gateDb: -45, gateReductionDb: 24 }) });
      }
      break;
    case 'studio_limiter':
      for (const limiterDb of [-12, -6, -1]) {
        const sample = await probe(-3, { gainDb: 12, limiterDb });
        rows.push({ limiterDb, ...sample, overshootDb: round(Math.max(0, sample.outPeakDb - limiterDb)) });
      }
      break;
    case 'studio_regression': {
      const silence = await probe(-Infinity);
      const tone = await probe(-24, { gainDb: 6 });
      const quiet = await probe(-65, { gateDb: -45, gateReductionDb: 24 });
      const loud = await probe(6, { limiterDb: -6 });
      const checks = {
        silence: silence.outPeakDb <= -100 && silence.vad === 0,
        frequency: Math.abs(tone.zeroCrossingHz - 440) <= 1,
        gain: Math.abs(tone.deltaDb - 6) <= .1,
        gate: Math.abs(quiet.gateGainDb + 24) < .2,
        limiter: Math.abs(loud.outPeakDb + 6) <= .1,
        clipping: loud.clipFraction > .6 && loud.clipFraction < .75 && tone.clipFraction === 0,
      };
      return { rate, ok: Object.values(checks).every(Boolean), checks, silence, tone, quiet, loud };
    }
    default: throw new Error('Diagnóstico desconhecido.');
  }
  return { rate, rows };
}

async function batch({ rate, seconds, runs }, benchmark, signal) {
  const rows = [];
  for (let i = 0; i < runs; i++) {
    signal.throwIfAborted();
    const row = measurements(await benchmark({ rate, seconds }), ['elapsedMs', 'speedup', 'cpuPct']);
    if (row.elapsedMs <= 0 || row.speedup <= 0 || row.cpuPct < 0) throw new Error('Benchmark inválido.');
    rows.push(row);
  }
  const times = rows.map(r => r.elapsedMs).sort((a, b) => a - b);
  const medianMs = round((times[Math.floor((runs - 1) / 2)] + times[Math.floor(runs / 2)]) / 2);
  return { rate, seconds, rows, medianMs, minMs: times[0], maxMs: times.at(-1) };
}

const manifest = 'runtime/integrity.json';
const excluded = new Set([manifest, 'runtime/lock.json']);
const required = ['RoboVoice.exe', 'RoboVoice-MCP.exe', 'runtime/node.exe', 'runtime/rvtool.exe',
  'runtime/rvdsp.dll', 'runtime/studio.cjs', 'runtime/panel/index.html', 'dist/client/index.html'];

function safeEntry(name) {
  return name.length <= 512 && name.split('/').every(part => part.length > 0 && !/[. ]$/.test(part)
    && !/[\\:*?"<>|\x00-\x1f]/.test(part) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part));
}

async function integrity(signal) {
  const counts = { ok: false, expected: 0, checked: 0, missing: 0, changed: 0, unexpected: 0, invalid: 0 };
  try {
    if (!(await lstat('runtime')).isDirectory()) throw new Error();
    const info = await lstat(manifest);
    if (!info.isFile() || info.size > 1048576) throw new Error();
    const data = JSON.parse(await readFile(manifest, { encoding: 'utf8', signal }));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    const expected = new Map(Object.entries(data));
    counts.expected = expected.size;
    if (expected.size > 4096 || required.some(key => !expected.has(key))) throw new Error();
    const seen = new Set();
    for (const [name, hash] of expected) {
      const canonical = name.toLowerCase();
      if (!safeEntry(name) || excluded.has(canonical) || seen.has(canonical)
          || typeof hash !== 'string' || !/^[0-9a-f]{64}$/i.test(hash)) throw new Error();
      seen.add(canonical);
    }
    // Enumerate the installed files. No manifest path is ever used to open a file.
    let entries = 0;
    async function scan(directory, depth) {
      if (depth > 16) throw new Error();
      for (const entry of await readdir(directory || '.', { withFileTypes: true })) {
        signal.throwIfAborted();
        if (++entries > 8192) throw new Error();
        const name = directory ? directory + '/' + entry.name : entry.name;
        if (!safeEntry(name) || entry.isSymbolicLink()) { counts.invalid++; continue; }
        if (entry.isDirectory()) { await scan(name, depth + 1); continue; }
        if (!entry.isFile()) { counts.invalid++; continue; }
        if (excluded.has(name)) continue;
        const digest = expected.get(name);
        if (!digest) { counts.unexpected++; continue; }
        const hash = createHash('sha256');
        for await (const bytes of createReadStream(name, { signal, highWaterMark: 262144 })) hash.update(bytes);
        if (hash.digest('hex') !== digest.toLowerCase()) counts.changed++;
        counts.checked++;
        expected.delete(name);
      }
    }
    await scan('', 0);
    counts.missing = expected.size;
    counts.ok = !counts.missing && !counts.changed && !counts.unexpected && !counts.invalid;
  } catch {
    signal.throwIfAborted();
    counts.invalid++;
  }
  return counts;
}

async function execute(name, args, deps, signal) {
  switch (name) {
    case 'studio_system': return { platform: process.platform, arch: process.arch, node: process.versions.node,
      parallelism: availableParallelism(), uptimeSec: Math.floor(process.uptime()) };
    case 'studio_memory': return memory();
    case 'studio_event_loop': return eventLoop(args.durationMs, signal);
    case 'studio_integrity': return integrity(signal);
    case 'studio_batch_benchmark': return batch(args, deps.benchmark, signal);
    default: return audioTest(name, args.rate, deps.analyze, signal);
  }
}

export async function runDiagnostic(name, args, deps = {}) {
  const validated = validate(name, args);
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error()); }, 9500);
  });
  try {
    const result = await Promise.race([execute(name, validated, deps, controller.signal), deadline]);
    if (Buffer.byteLength(JSON.stringify(result)) >= 12000) throw new Error();
    return result;
  } catch {
    throw new Error(controller.signal.aborted ? 'Tempo do diagnóstico esgotado.' : 'Não foi possível concluir o diagnóstico local.');
  } finally {
    clearTimeout(timer);
  }
}
