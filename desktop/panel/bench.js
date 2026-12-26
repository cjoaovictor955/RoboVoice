import { $, download, el, field, log, num, request, values } from './shared.js';
import { busy, fromPCM, toPCM, validFilters } from './audio.js';

const plans = {
  quick: 'Rápido', audio: 'Áudio', performance: 'Desempenho', full: 'Completo',
};
const hints = {
  quick: 'Latência local, velocidade do motor, silêncio e tom de 440 Hz.',
  audio: 'Testa silêncio, limitador e resposta dos filtros em diferentes frequências.',
  performance: 'Mede a conexão local, o ritmo dos quadros desta aba e a carga do motor.',
  full: 'Combina os testes de áudio e desempenho em uma única execução.',
};
field('plan', 'suitePreset', 'Plano', 'quick', { options: plans });
field('sweep', 'sweepStart', 'Frequência inicial', 110, { min: 80, max: 500, unit: ' Hz' });
field('sweep', 'sweepEnd', 'Frequência final', 880, { min: 550, max: 1200, unit: ' Hz' });
field('sweep', 'sweepSteps', 'Pontos da varredura', 6, { min: 3, max: 12 });
field('sweep', 'sweepLevel', 'Nível do tom', -18, { min: -48, max: -3, unit: ' dB' });
field('sweep', 'suiteRounds', 'Rodadas do motor', 3, { min: 1, max: 5 });
field('sweep', 'suiteSeconds', 'Áudio por rodada', 3, { min: 1, max: 10, unit: ' s' });
$('suitePreset').onchange = () => { $('planInfo').textContent = hints[$('suitePreset').value]; };
$('suitePreset').onchange();

let active;
let latest;
let reference;
export function getResults() {
  return { ...latest?.results, running: Number(!!active) };
}
function render() {
  const { rows, results, preset } = latest;
  $('suiteProgress').max = results.total;
  $('suiteProgress').value = results.completed;
  $('suiteCards').replaceChildren();
  for (const [label, value] of [
    ['Aprovados', results.passed + ' / ' + results.total],
    ['Alertas', results.failed], ['Duração', num(results.elapsedMs / 1000, 2) + ' s'],
    ['Plano', plans[preset]],
  ]) {
    const card = el('article');
    card.append(el('small', label), el('strong', value));
    $('suiteCards').append(card);
  }
  $('comparison').textContent = reference
    ? 'Referência · ' + plans[reference.preset] + ' · ' + new Date(reference.date).toLocaleTimeString('pt-BR') +
      '. A diferença indica o valor atual menos a referência para o mesmo ensaio.'
    : 'Guarde um resultado nesta aba para comparar as próximas medições.';
  $('suiteRows').replaceChildren(...rows.map(row => {
    const item = el('div');
    const prev = reference?.rows.find(r => r.key === row.key);
    const delta = row.value - prev?.value;
    const diff = Number.isFinite(delta) ? 'Δ ' + (delta > 0 ? '+' : '') + num(delta, 2) + row.unit : 'Sem comparação';
    item.append(el('strong', row.title), el('span', num(row.value, 2) + row.unit), el('span', diff),
      el('small', (row.ok ? 'OK · ' : 'Atenção · ') + row.info, row.ok ? 'ok' : 'error'));
    return item;
  }));
}
$('setReference').onclick = () => { reference = latest; render(); };
$('suiteExport').onclick = () => download('bancada', { current: latest, reference });
$('runSuite').onclick = () => runSuite($('suitePreset').value);
function cancel() { if (active) active.cancelled = true; }
$('suiteCancel').onclick = cancel;
document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
window.addEventListener('pagehide', cancel);

const percentile = (samples, fraction) => [...samples].sort((a,b) => a-b)[Math.ceil(samples.length * fraction) - 1];
const now = () => performance.now();
function frames() {
  return new Promise((resolve, reject) => {
    let last, frame;
    const times = [];
    const timeout = setTimeout(() => { cancelAnimationFrame(frame); reject(new Error()); }, 2200);
    const tick = time => {
      if (last !== undefined) times.push(time - last);
      last = time;
      if (times.length < 24) frame = requestAnimationFrame(tick);
      else { clearTimeout(timeout); resolve(times); }
    };
    frame = requestAnimationFrame(tick);
  });
}

export async function runSuite(preset) {
  if (!Object.hasOwn(plans, preset) || busy() || active || document.hidden) return false;
  const config = { ...values('sweep', 'filters'), rate: values('source').rate };
  const { rate, sweepStart, sweepEnd, sweepSteps, sweepLevel, suiteRounds, suiteSeconds } = config;
  if (preset !== 'performance' && !validFilters(config)) {
    $('suiteStatus').textContent = 'Confira os limites de frequência em Sinal e filtros.';
    return false;
  }
  const filters = values('filters');
  const tests = [];
  const add = (key, title, run) => tests.push({ key, title, run });
  const results = { completed: 0, total: 0, passed: 0, failed: 0, elapsedMs: 0 };
  const quick = preset === 'quick';
  const rounds = quick ? 1 : suiteRounds;
  const speeds = [], costs = [], gains = [];
  if (preset !== 'audio') {
    add('latency', 'Conexão local', async () => {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const start = now();
        await request('ping', { timeout: 1800 });
        times.push(now() - start);
      }
      results.latencyMs = percentile(times, .5);
      results.latencyP95Ms = percentile(times, .95);
      return { value: results.latencyMs, unit: ' ms', ok: results.latencyMs <= 50,
        info: 'Mediana de 5 respostas · P95 de ' + num(results.latencyP95Ms) + ' ms · alvo até 50 ms.' };
    });
    if (!quick) add('frames', 'Quadros do painel', async () => {
      const times = await frames();
      results.frameP95Ms = percentile(times, .95);
      results.fps = 1000 * times.length / times.reduce((a,b) => a+b);
      if (Number.isFinite(performance.memory?.usedJSHeapSize)) results.heapMB = performance.memory.usedJSHeapSize / 1048576;
      return { value: results.frameP95Ms, unit: ' ms', ok: results.frameP95Ms <= 34,
        info: 'P95 em 24 intervalos · ' + num(results.fps) + ' FPS · alvo até 34 ms.' };
    });
    for (let i = 1; i <= rounds; i++) add('engine-' + [rate,suiteSeconds,i].join('-'), 'Motor · ' + i + '/' + rounds, async () => {
      const { speedup, cpuPct } = await request('bench?' + new URLSearchParams({ rate, seconds: suiteSeconds }));
      if (![speedup, cpuPct].every(value => Number.isFinite(value) && value >= 0)) throw new Error();
      speeds.push(speedup);
      costs.push(cpuPct);
      results.speedup = percentile(speeds, .5);
      results.cpuPct = percentile(costs, .5);
      return { value: speedup, unit: '×', ok: speedup >= 1,
        info: num(cpuPct, 3) + '% do tempo de áudio consumido · mínimo de 1× para tempo real.' };
    });
  }
  if (preset !== 'performance') {
    const probe = async (hz, level, settings) => {
      const signal = Float32Array.from({ length: rate / 2 }, (_, i) => 10 ** (level / 20) * Math.sin(2 * Math.PI * hz * i / rate));
      const data = await request('analyze?' + new URLSearchParams({ ...settings, rate }), { body: toPCM(signal) });
      if (![data.freqHz, data.outPeakDb, data.outRmsDb, data.rmsDb, data.vad].every(Number.isFinite)) throw new Error();
      const decoded = fromPCM(data.pcm, signal.length);
      const peak = decoded.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
      const peakDb = Math.max(-120, 20 * Math.log10(peak));
      results.maxPeakDb = Math.max(results.maxPeakDb ?? -120, peakDb);
      return { ...data, peakDb };
    };
    add('silent-' + rate, 'Silêncio', async () => {
      const { peakDb, vad } = await probe(0, -18, {});
      return { value: peakDb, unit: ' dB', ok: peakDb <= -90 && vad === 0, info: 'Saída até −90 dB e nenhuma voz detectada.' };
    });
    if (!quick) add('limit-' + rate, 'Limitador', async () => {
      const { peakDb } = await probe(440, -3, { gainDb: 12, limiterDb: -6 });
      return { value: peakDb, unit: ' dB', ok: Math.abs(peakDb + 6) <= .25, info: 'Pico esperado em −6 dB, com tolerância de 0,25 dB.' };
    });
    const tones = quick ? [440] : Array.from({ length: sweepSteps }, (_, i) =>
      Math.round(sweepStart * (sweepEnd / sweepStart) ** (i / (sweepSteps - 1))));
    for (const hz of tones) add('tone-' + [rate,hz,sweepLevel].join('-'), 'Tom · ' + hz + ' Hz', async () => {
      const data = await probe(hz, sweepLevel, filters);
      const delta = Math.abs(data.freqHz - hz);
      results.maxPitchErrorHz = Math.max(results.maxPitchErrorHz ?? 0, delta);
      const gain = data.outRmsDb - data.rmsDb;
      gains.push(gain);
      results.meanGainDb = gains.reduce((a,b) => a+b) / gains.length;
      const ok = delta <= Math.max(5, hz * .02) && data.peakDb <= filters.limiterDb + .25;
      return { value: gain, unit: ' dB', ok, info: 'Ganho RMS · frequência lida ' + num(data.freqHz) +
        ' Hz · pico ' + num(data.peakDb) + ' dB.' + (ok ? '' : ' Confira o limitador e a frequência reconhecida.') };
    });
  }
  results.total = tests.length;
  active = { cancelled: false };
  latest = { date: new Date().toISOString(), preset, config, results, rows: [] };
  const started = now();
  $('runSuite').disabled = $('setReference').disabled = $('suiteExport').disabled = true;
  $('suiteCancel').disabled = false;
  render();
  try {
    for (const test of tests) {
      if (active.cancelled) break;
      $('suiteStatus').textContent = 'Executando · ' + test.title;
      let row;
      try { row = await test.run(); }
      catch { row = { ok: false, unit: '', info: 'Sem medição válida. Confira a conexão e o motor local.' }; }
      if (active.cancelled) break;
      latest.rows.push({ key: test.key, title: test.title, ...row });
      results.completed++;
      results[row.ok ? 'passed' : 'failed']++;
      results.elapsedMs = now() - started;
      render();
    }
    latest.complete = !active.cancelled;
    const status = latest.complete ? 'Concluído' : 'Interrompido';
    $('suiteStatus').textContent = status + ' · ' + results.completed + ' de ' + results.total + ' testes.';
    log('Bancada · ' + plans[preset] + ' · ' + status + ' · alertas ' + results.failed + '.');
    return latest.complete && results.failed === 0;
  } finally {
    active = null;
    $('runSuite').disabled = false;
    $('suiteCancel').disabled = true;
    $('setReference').disabled = !latest.complete;
    $('suiteExport').disabled = false;
  }
}
