import { $, canvas, el, log, metrics, notice, num, report, request, values } from './shared.js';
import { analyze, drawWave, stopAudio } from './audio.js';
import { configureDraft, snapshotDraft, restoreDraft } from './studio.js';
import { runSuite, getResults } from './bench.js';
import { refreshTablet } from './tablet.js';

function navigate() {
  const links = document.querySelectorAll('nav a');
  const target = Array.from(links).find((link) => link.hash === location.hash) ?? links[0];
  stopAudio();
  for (const link of links) {
    if (target === link) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    $(link.hash.slice(1)).hidden = target !== link;
  }
  if (location.hash) {
    const title = $(target.hash.slice(1)).querySelector('h1');
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  draw();
  drawWave();
  refreshTablet();
}
window.addEventListener('hashchange', navigate);
document.querySelector('.skip').onclick = (event) => {
  event.preventDefault();
  $('content').focus();
};
window.addEventListener('resize', () => { draw(); drawWave(); });

const cards = [
  ['fps', 'Renderização', 'FPS', '#62ebc1'],
  ['frameP95Ms', 'Quadro P95', 'ms', '#81befd'],
  ['heapMB', 'Memória JS', 'MiB', '#b2a2ff'],
  ['lagMs', 'Atraso da fila', 'ms', '#ffc277'],
];
for (const [id, label, unit] of cards) {
  const card = el('article');
  const value = el('strong', '—');
  const chart = el('canvas');
  value.id = id;
  chart.id = id + 'Chart';
  chart.setAttribute('aria-hidden', 'true');
  card.append(el('small', label), el('div'), value, el('small', unit), chart);
  $('metrics').append(card);
}
let samples = [];
let frameDurations = [];
let lastFrame, frameHandle, interval, lastTick;
let paused = false;
let observer;
let longTasks = 0;
const now = () => performance.now();
if (window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
  observer = new PerformanceObserver((list) => {
    if (!paused && !document.hidden) longTasks += list.getEntries().length;
  });
  observer.observe({ type: 'longtask' });
}
function frame(time) {
  if (lastFrame && time > lastFrame) frameDurations.push(time - lastFrame);
  lastFrame = time;
  frameHandle = requestAnimationFrame(frame);
}
function sample() {
  const time = now();
  const elapsed = time - lastTick;
  lastTick = time;
  const data = { lagMs: Math.max(0, elapsed - 1000) };
  if (frameDurations.length) {
    data.fps = frameDurations.length * 1000 / elapsed;
    frameDurations.sort((a, b) => a - b);
    data.frameP95Ms = frameDurations[Math.ceil(frameDurations.length * .95) - 1];
  } else {
    data.fps = 0;
  }
  if (performance.memory?.usedJSHeapSize) data.heapMB = performance.memory.usedJSHeapSize / 1048576;
  if (observer) data.longTasks = longTasks;
  frameDurations = [];
  for (const [key] of cards) delete metrics[key];
  Object.assign(metrics, data);
  samples.push({ time: new Date().toISOString(), ...data });
  if (samples.length > 60) samples.shift();
  draw();
}

function drawLine(chart, points, key, color, lo, hi, full = false) {
  const { w, h, ctx } = chart;
  const left = full ? 49 : 2, top = full ? 9 : 5;
  const right = w - 5, bottom = h - (full ? 24 : 3);
  const dx = (right - left) / Math.max(1, points.length - 1);
  const y = (value) => bottom - (value - lo) * (bottom - top) / (hi - lo || 1);
  ctx.beginPath();
  let started = false;
  for (const [i, entry] of points.entries()) {
    if (!Number.isFinite(entry[key])) continue;
    if (!started) ctx.moveTo(left + dx * i, y(entry[key]));
    else ctx.lineTo(left + dx * i, y(entry[key]));
    started = true;
  }
  if (!started) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  const end = points.length === 1 ? left : right;
  ctx.lineTo(end, bottom);
  ctx.lineTo(left, bottom);
  const shade = ctx.createLinearGradient(0, top, 0, bottom);
  shade.addColorStop(0, color + '49');
  shade.addColorStop(1, color + '03');
  ctx.fillStyle = shade;
  ctx.fill();
  const last = points.at(-1)[key];
  if (Number.isFinite(last)) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(end, y(last), 3, 0, Math.PI * 2);
    ctx.fill();
  }
}
function draw() {
  if ($('monitor').hidden) return;
  $('viewSize').textContent = innerWidth + ' × ' + innerHeight + ' px · ' + num(devicePixelRatio, 2) + '×';
  $('cores').textContent = navigator.hardwareConcurrency ? navigator.hardwareConcurrency + ' núcleos lógicos' : '';
  const points = samples.slice(-Number($('window').value));
  for (const [key, , , color] of cards) {
    $(key).textContent = num(metrics[key], key === 'fps' ? 0 : 1);
    const chart = canvas(key + 'Chart');
    const series = points.map((item) => item[key]).filter(Number.isFinite);
    if (!chart || !series.length) continue;
    const min = Math.min(...series), max = Math.max(...series);
    const space = Math.max((max - min) * .15, max * .02, .2);
    drawLine(chart, points, key, color, min - space, max + space);
  }
  const chart = canvas('graph');
  if (!chart) return;
  const { ctx, w, h } = chart;
  const max = Math.ceil(Math.max(20, ...points.map((p) => Math.max(p.frameP95Ms ?? 0, p.lagMs))) / 4) * 4;
  ctx.font = '11px Segoe UI, sans-serif';
  ctx.fillStyle = '#a3b5ca';
  ctx.strokeStyle = '#29394a';
  for (let i = 0; i <= 4; i++) {
    const y = 9 + (h - 33) * i / 4;
    ctx.fillText(num(max * (4 - i) / 4, 0) + ' ms', 0, y + 4);
    ctx.beginPath();
    ctx.moveTo(49, y);
    ctx.lineTo(w - 5, y);
    ctx.stroke();
  }
  if (points.length) {
    const date = (entry) => new Date(entry.time).toLocaleTimeString('pt-BR');
    ctx.fillText(date(points[0]), 49, h - 2);
    ctx.fillText(date(points.at(-1)), w - 52, h - 2);
    drawLine(chart, points, 'frameP95Ms', '#62ebc1', 0, max, true);
    drawLine(chart, points, 'lagMs', '#b2a2ff', 0, max, true);
  }
  $('frames').textContent = points.length ? points.length + (points.length > 1 ? ' amostras' : ' amostra') : 'Aguardando amostras';
  $('tasks').textContent = 'Tarefas longas · ' + num(metrics.longTasks, 0);
}
$('window').onchange = draw;

function monitor() {
  clearInterval(interval);
  cancelAnimationFrame(frameHandle);
  if (paused || document.hidden) return;
  frameDurations = [];
  lastFrame = undefined;
  lastTick = now();
  frameHandle = requestAnimationFrame(frame);
  interval = setInterval(sample, 1000);
}
function pause(value) {
  if (paused === value) return;
  paused = value;
  $('pause').textContent = paused ? 'Retomar monitor' : 'Pausar monitor';
  metrics.paused = Number(paused);
  log(paused ? 'Monitor em pausa.' : 'Monitor retomado.');
  monitor();
}
metrics.paused = 0;
$('pause').onclick = () => pause(!paused);
$('report').onclick = () => report(samples);

let generation = 0;
let mcp;
async function ping() {
  const headers = await request('ping', { timeout: 2500 });
  mcp = headers.get('X-RoboVoice-MCP');
  connection(true);
}
function reset() {
  generation++;
  samples = [];
  longTasks = 0;
  for (const key of [...cards.map(([key]) => key), 'longTasks', 'latencyMs', 'elapsedMs', 'cpuPct', 'speedup', 'speechStartMs', 'recognitionFirstMs']) {
    delete metrics[key];
  }
  $('speed').textContent = '—';
  $('arc').setAttribute('stroke-dasharray', '0 100');
  $('benchResult').textContent = 'Teste com sinal sintético';
  $('ping').textContent = 'Tempo de ida e volta ao app neste PC.';
  draw();
  monitor();
  log('Medições de desempenho zeradas.');
}
$('reset').onclick = reset;

async function benchmark() {
  if ($('benchmark').disabled) return;
  const current = generation;
  $('benchmark').disabled = true;
  const seconds = Number($('seconds').value);
  const rate = metrics.rate;
  $('benchResult').textContent = 'Processando…';
  try {
    const data = await request('bench?' + new URLSearchParams({ seconds, rate }), { timeout: 15000 });
    if (current !== generation) return;
    const { elapsedMs, speedup, cpuPct } = data;
    if (![elapsedMs, speedup, cpuPct].every((value) => Number.isFinite(value) && value >= 0)) throw new Error();
    Object.assign(metrics, { elapsedMs, speedup, cpuPct });
    $('speed').textContent = num(speedup, 1) + '×';
    // Show how much of each second remains after processing a second of audio.
    $('arc').setAttribute('stroke-dasharray', Math.max(0, 100 - cpuPct) + ' 100');
    $('arc').parentNode.parentNode.title = num(Math.max(0, 100 - cpuPct), 2) + '% do tempo de áudio livre';
    $('benchResult').textContent = num(elapsedMs, 2) + ' ms · ' + num(cpuPct, 3) + '% do tempo de áudio';
    log('DSP processou ' + seconds + ' s a ' + num(rate / 1000) + ' kHz em ' + num(elapsedMs, 2) + ' ms.');
    return true;
  } catch {
    if (current === generation) {
      $('benchResult').textContent = 'Falha ao testar o motor';
      notice('O teste falhou. Verifique a conexão com o processador de áudio local.');
    }
  } finally {
    $('benchmark').disabled = false;
  }
}
$('benchmark').onclick = benchmark;
async function latency() {
  if ($('latency').disabled) return;
  const current = generation;
  $('latency').disabled = true;
  $('ping').textContent = 'Medindo 5 respostas…';
  try {
    const times = [];
    while (times.length < 5) {
      const start = now();
      await ping();
      if (current !== generation) return;
      times.push(now() - start);
    }
    times.sort((a, b) => a - b);
    metrics.latencyMs = times[2];
    $('ping').textContent = 'Mediana de ' + num(times[2]) + ' ms · de ' + num(times[0]) + ' a ' + num(times[4]) + ' ms';
    log('Latência local em 5 medições · ' + num(times[2]) + ' ms.');
    return true;
  } catch {
    if (current === generation) {
      $('ping').textContent = 'Não foi possível medir a conexão.';
      log('Falha ao consultar o servidor local.', 'Erro');
    }
  } finally {
    $('latency').disabled = false;
  }
}
$('latency').onclick = latency;

// The desktop bridge only accepts named, silent operations and numeric DSP changes.
const commands = new Map([
  ['benchmark', benchmark], ['latency', latency], ['analyze-tone', () => analyze(true)],
  ['reset-metrics', () => { reset(); return true; }],
  ['pause', () => { pause(true); return true; }], ['resume', () => { pause(false); return true; }],
  ['configure', configureDraft], ['snapshot', snapshotDraft], ['restore', restoreDraft],
  ['suite', runSuite],
]);
const state = () => ({ values: values(), results: getResults() });
let closing = false;
let online;
function connection(value) {
  $('connection').dataset.online = String(value);
  const label = mcp === '1' ? 'App · MCP ativo' : mcp === '0' ? 'App · MCP desligado' : 'App conectado';
  $('connection').textContent = value ? label : 'App indisponível';
  if (online === value) return;
  online = value;
  log(value ? 'Conexão local estabelecida.' : 'Conexão local indisponível.', value ? 'Sistema' : 'Erro');
}
async function poll() {
  if (!closing && !document.hidden) {
    try {
      const { action, config, studio, id, preset } = await request('commands');
      if (studio?.updated) {
        const ms = value => Number.isFinite(value) ? num(value,0)+' ms' : '—';
        $('appTiming').textContent = 'Abertura ' + ms(studio.startupMs) + ' · Estúdio ' + ms(studio.studioMs) +
          ' · Digitação ' + ms(studio.typingMs) + ' · ' + num(studio.nodes,0) + ' elementos · ' +
          new Date(studio.updated).toLocaleTimeString('pt-BR');
      }
      if (action || id != null) {
        let ok = false;
        if (!closing && !document.hidden && commands.has(action)) {
          log('Comando recebido · ' + action, 'MCP');
          try {
            ok = await commands.get(action)(action === 'suite' ? preset : config) === true;
          } catch { ok = false; }
        }
        if (!ok) log('Comando recusado ou interrompido. Verifique o estado do painel e os parâmetros.', 'Erro');
        if (id != null && !closing) await request('ack', { body: JSON.stringify({ id, ok, ...state() }) });
      }
      connection(true);
    } catch {
      connection(false);
    }
  }
  setTimeout(poll, mcp === '1' && !document.hidden ? 500 : 2050);
}
async function sync() {
  if (!closing && !document.hidden) {
    try {
      await request('metrics', { body: JSON.stringify({ ...metrics, ...state() }) });
    } catch {
      connection(false);
    }
  }
  setTimeout(sync, 1050);
}
window.addEventListener('session-ended', () => {
  if (closing) return;
  closing = true;
  stopAudio();
  location.replace('/tester/');
});
$('lock').onclick = async () => {
  if (closing) return;
  closing = true;
  $('lock').disabled = true;
  stopAudio();
  try {
    await request('lock', { body: '' });
    location.replace('/tester/');
  } catch {
    // Drop audio, transcripts and controls even when the local process has exited.
    location.replace('/tester/');
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopAudio();
  else if (!closing) ping().catch(() => location.replace('/tester/'));
  monitor();
});
setInterval(() => {
  if (document.hidden && !closing) ping().catch(() => location.replace('/tester/'));
},30000);
window.addEventListener('pagehide', stopAudio);
window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
navigate();
log('Monitor iniciado.');
monitor();
ping().catch(() => connection(false));
poll();
sync();
