import { $, apply, canvas, defaults, el, field, log, metrics, notice, num, request, values } from './shared.js';

field('source', 'signal', 'Sinal sintético', 'voice', { options: { voice: 'Pulsos com ruído', sine: 'Tom puro', noise: 'Ruído branco', silence: 'Silêncio' } });
field('source', 'rate', 'Taxa de amostragem', 48000, { options: { 16000: '16 kHz', 24000: '24 kHz', 44100: '44,1 kHz', 48000: '48 kHz' } });
field('source', 'tone', 'Frequência', 440, { min: 60, max: 4000, step: 10, unit: ' Hz' });
field('source', 'level', 'Amplitude', -18, { min: -72, max: -3, unit: ' dB' });
field('capture', 'echoCancellation', 'Cancelar eco', true);
field('capture', 'noiseSuppression', 'Suprimir ruído', true);
field('capture', 'autoGainControl', 'Ganho automático', false);
field('capture', 'duration', 'Duração', 2, { min: .5, max: 2, step: .5, unit: ' s' });
const filters = [
  ['gainDb', 'Ganho', 0, -24, 24, .5],
  ['gateDb', 'Corte de ruído', -50, -90, -10],
  ['highpassHz', 'Passa-altas', 80, 0, 2000, 10],
  ['lowpassHz', 'Passa-baixas', 0, 0, 20000, 100],
  ['limiterDb', 'Limitador', -1, -24, 0, .5],
  ['gateReductionDb', 'Redução', 18, 0, 80],
  ['voiceMarginDb', 'Margem de voz', 8, 1, 40],
];
for (const [id, name, initial, min, max, step] of filters) {
  field('filters', id, name, initial, { min, max, step, unit: id.endsWith('Hz') ? ' Hz' : ' dB' });
}
const readings = {
  peakDb: 'Pico', rmsDb: 'Nível RMS', noiseDb: 'Ruído', snrDb: 'Sinal / ruído',
  clipFraction: 'Saturação', freqHz: 'Tom vocal (60–1200 Hz)', outPeakDb: 'Pico de saída', outRmsDb: 'RMS de saída',
  gateGainDb: 'Ganho do corte', limiterGainDb: 'Limitador', zeroCrossingHz: 'Frequência por cruzamentos',
};
for (const [key, name] of Object.entries(readings)) {
  const item = el('div');
  const value = el('dd', '—');
  value.id = key;
  item.append(el('dt', name), value);
  $('readings').append(item);
}

let input = null;
let output = null;
let operation = null;
let context;
const synth = window.speechSynthesis;
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const hasLocalRecognition = Recognition && 'processLocally' in Recognition.prototype;
const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.OfflineAudioContext);
const canSpeak = !!(synth && window.SpeechSynthesisUtterance);
let voices = [];

export function busy() { return operation !== null; }
function controls() {
  const active = busy();
  for (const id of ['generate', 'record', 'speak', 'listen', 'flat', 'import', 'clearText']) $(id).disabled = active;
  for (const node of document.querySelectorAll('#sinal input,#sinal select,#voz input,#voz select,#phrase')) node.disabled = active;
  for (const node of document.querySelectorAll('.stop')) node.disabled = !active;
  $('analyze').disabled = $('dry').disabled = $('forget').disabled = active || !input;
  $('wet').disabled = active || !output;
  $('record').disabled ||= !canRecord;
  $('speak').disabled ||= !voices.length;
  $('listen').disabled ||= !hasLocalRecognition;
  $('tone').disabled ||= !['voice', 'sine'].includes($('signal').value);
  $('level').disabled ||= $('signal').value === 'silence';
}
function start(status, cancelLabel, timeout) {
  const current = { status, cancelLabel };
  operation = current;
  controls();
  current.timeout = setTimeout(() => {
    if (operation === current) finish(current, 'Tempo esgotado. Confira o dispositivo e tente novamente.', true);
  }, timeout);
  return current;
}
function finish(current, text, error = false) {
  if (!current || operation !== current) return;
  operation = null;
  clearTimeout(current.timeout);
  current.release?.();
  $(current.status).textContent = text;
  log(text, error ? 'Erro' : 'Áudio');
  controls();
  drawWave();
}
export function stopAudio() {
  if (operation) finish(operation, operation.cancelLabel);
  if (context) {
    void context.close().catch(() => {});
    context = undefined;
  }
}
for (const stop of document.querySelectorAll('.stop')) stop.onclick = stopAudio;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') stopAudio(); });

export function validFilters(config) {
  const { highpassHz, lowpassHz, rate } = config;
  return Number.isFinite(rate) && highpassHz <= rate * .45 && lowpassHz <= rate * .45 &&
    (!highpassHz || !lowpassHz || highpassHz < lowpassHz);
}
function clearResult() {
  output = null;
  for (const key of Object.keys(readings)) {
    delete metrics[key];
    $(key).textContent = '—';
  }
  delete metrics.vad;
  $('vad').textContent = 'Sem análise';
  $('advice').textContent = 'Compare a entrada com a saída após aplicar os filtros.';
  drawWave();
  controls();
}
function discard() {
  input = null;
  clearResult();
  $('sample').textContent = 'Grave até 2 s ou gere um sinal aqui. A amostra só é processada neste PC.';
}
$('forget').onclick = discard;

export function configureAudio() {
  const { rate } = values('source');
  $('lowpassHz').max = Math.min(20000, Math.floor(rate * .45));
  Object.assign(metrics, values('filters'), { rate });
  if (input && rate !== input.rate) discard();
  else clearResult();
}
$('rate').onchange = () => {
  configureAudio();
  $('lowpassHz').dispatchEvent(new Event('input'));
};
$('signal').onchange = controls;
$('filters').oninput = configureAudio;
$('flat').onclick = () => { defaults('filters'); configureAudio(); };
export function configureFilters(config) {
  if (busy() || !validFilters({ ...values('source', 'filters'), ...config }) || !apply(config, 'filters')) {
    log('Ajustes DSP recusados. Verifique os limites e a atividade de áudio.', 'Erro');
    return;
  }
  configureAudio();
  log('Ajustes do processador atualizados.', 'MCP');
}
configureAudio();

function toPCM(samples) {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return buffer;
}
function fromPCM(encoded, length) {
  if (typeof encoded !== 'string' || encoded.length !== 4 * Math.ceil(length * 2 / 3)) throw new Error();
  const raw = atob(encoded);
  if (raw.length !== length * 2) throw new Error();
  const view = new DataView(Uint8Array.from(raw, (byte) => byte.charCodeAt(0)).buffer);
  return Float32Array.from({ length }, (_, i) => view.getInt16(i * 2, true) / 32768);
}
function sampleLabel(sample) {
  return sample.name + ' · ' + num(sample.data.length / sample.rate, 2) + ' s · ' + num(sample.rate / 1000) + ' kHz';
}
function useSample(sample) {
  input = sample;
  clearResult();
  $('sample').textContent = sampleLabel(input);
}
function makeSignal(pure = false) {
  const { rate, signal, level, tone } = values('source');
  const type = pure ? 'sine' : signal;
  const strength = 10 ** (level / 20);
  const data = new Float32Array(rate * 2);
  for (let i = 0; i < data.length && type !== 'silence'; i++) {
    const t = i / rate;
    const ramp = Math.min(1, t * 150, (2 - t) * 150);
    const sine = Math.sin(2 * Math.PI * tone * t);
    const noise = Math.random() * 2 - 1;
    const pulses = (Math.sin(2 * Math.PI * 2 * t) > 0 ? .9 * sine : 0) + noise * .05;
    data[i] = strength * ramp * (type === 'sine' ? sine : type === 'noise' ? noise : pulses);
  }
  const name = type === 'sine' ? 'Tom de ' + tone + ' Hz' : $('signal').selectedOptions[0].text;
  return { data, rate, name, synthetic: true };
}
$('generate').onclick = () => {
  useSample(makeSignal());
  log('Sinal de teste gerado.', 'Áudio');
};

export function drawWave(live) {
  const chart = canvas('wave');
  if (!chart) return;
  const { ctx, w, h } = chart;
  ctx.strokeStyle = '#203348';
  ctx.beginPath();
  for (let x = 0; x < w; x += 36) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();
  function trace(data, center, height, color, title) {
    if (!data) return;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.font = '11px Segoe UI, sans-serif';
    ctx.fillText(title, 8, center - height + 12);
    center += 6;
    height -= 9;
    ctx.beginPath();
    const step = data.length / w;
    for (let x = 0; x < w; x++) {
      let min = 0, max = 0;
      for (let i = Math.floor(x * step); i < (x + 1) * step && i < data.length; i++) {
        min = Math.min(min, data[i]);
        max = Math.max(max, data[i]);
      }
      ctx.moveTo(x, center - height * max - .4);
      ctx.lineTo(x, center - height * min + .4);
    }
    ctx.stroke();
  }
  if (live) trace(live, h / 2, h / 2, '#62ebc1', 'Microfone');
  else if (input) {
    const half = output ? h / 4 : h / 2;
    trace(input.data, half, half, '#62ebc1', 'Entrada');
    trace(output, half * 3, half, '#b2a2ff', 'Saída');
  }
}

export async function analyze(remote = false) {
  if (busy()) return log('Já há um teste de áudio em andamento.', 'Erro');
  if (remote && input && !input.synthetic) return log('Amostra de microfone preservada. Descarte-a antes do teste remoto de tom.', 'Erro');
  if (remote) useSample(makeSignal(true));
  if (!input) return;
  const config = { rate: input.rate, ...values('filters') };
  if (!validFilters(config)) return notice('A frequência do passa-altas precisa ficar abaixo da do passa-baixas.');
  const job = start('sample', 'Análise interrompida.', 10000);
  $('sample').textContent = 'Processando a amostra no motor local…';
  try {
    const result = await request('analyze?' + new URLSearchParams(config), { body: toPCM(input.data), timeout: 9000 });
    if (job !== operation) return;
    if (![0, 1].includes(result.vad) || !Object.keys(readings).every((id) => Number.isFinite(result[id]))) throw new Error();
    output = fromPCM(result.pcm, input.data.length);
    for (const id of Object.keys(readings)) {
      const value = metrics[id] = result[id];
      $(id).textContent = id === 'clipFraction' ? num(value * 100, 2) + '%' : num(value) + (id.endsWith('Hz') ? ' Hz' : ' dB');
    }
    metrics.vad = result.vad;
    $('vad').textContent = result.vad ? 'Possível voz' : 'Sem voz detectada';
    $('advice').textContent = result.clipFraction > 0 ? 'Entrada saturada. Reduza o nível do microfone e grave outra vez.'
      : result.peakDb < -65 ? 'Entrada muito baixa. Verifique a fonte e o volume do microfone.'
      : result.limiterGainDb < -1 ? 'O limitador está reduzindo o pico. Compare com um ganho menor.'
      : 'Compare as duas faixas. A detecção de atividade também pode reagir a sinais sintéticos.';
    finish(job, sampleLabel(input) + ' · análise concluída.');
  } catch {
    finish(job, 'Falha no processamento local. Confira o motor de áudio e tente outra vez.', true);
  }
}
$('analyze').onclick = () => analyze();

async function play(wet) {
  if (busy() || !input || (wet && !output)) return;
  const job = start('sample', 'Reprodução interrompida.', 6000);
  try {
    context ??= new AudioContext();
    await context.resume();
    if (job !== operation) return;
    const data = wet ? output : input.data;
    const buffer = context.createBuffer(1, data.length, input.rate);
    buffer.copyToChannel(data, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = .45;
    source.connect(gain).connect(context.destination);
    job.release = () => { source.onended = null; source.disconnect(); gain.disconnect(); };
    $('sample').textContent = wet ? 'Reproduzindo a saída…' : 'Reproduzindo a entrada…';
    source.onended = () => finish(job, sampleLabel(input) + ' · reprodução concluída.');
    source.start();
  } catch {
    finish(job, 'Não foi possível reproduzir a amostra.', true);
  }
}
$('dry').onclick = () => play(false);
$('wet').onclick = () => play(true);

$('record').onclick = async () => {
  if (busy() || document.hidden) return;
  const { duration, ...audio } = values('capture');
  const { rate } = values('source');
  const job = start('sample', 'Gravação interrompida.', 20000);
  $('sample').textContent = 'Aguardando permissão para o microfone…';
  let stream, recorder, timer, meter;
  function stopTracks() {
    clearTimeout(timer);
    clearInterval(meter);
    stream?.getTracks().forEach((track) => track.stop());
  }
  job.release = () => {
    if (recorder?.state === 'recording') recorder.stop();
    stopTracks();
  };
  try {
    context ??= new AudioContext();
    await context.resume();
    if (job !== operation) return;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, channelCount: 1 }, video: false });
    if (job !== operation || document.hidden) { stopTracks(); return; }
    const analyser = context.createAnalyser();
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const wave = new Float32Array(analyser.fftSize);
    meter = setInterval(() => { analyser.getFloatTimeDomainData(wave); drawWave(wave); }, 70);
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => finish(job, 'O gravador encontrou uma falha.', true);
    recorder.onstop = async () => {
      source.disconnect();
      stopTracks();
      if (job !== operation) return;
      try {
        const bytes = await new Blob(chunks).arrayBuffer();
        const decoder = new OfflineAudioContext(1, 1, rate);
        const decoded = await decoder.decodeAudioData(bytes);
        if (job !== operation) return;
        const data = decoded.getChannelData(0).slice(0, Math.round(rate * duration));
        if (!data.length) throw new Error();
        useSample({ data, rate, name: 'Microfone' });
        finish(job, sampleLabel(input) + ' · gravação concluída.');
      } catch {
        finish(job, 'Gravação vazia ou formato de áudio incompatível.', true);
      }
    };
    recorder.start();
    $('sample').textContent = 'Gravando por ' + num(duration) + ' s…';
    timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, duration * 1000);
  } catch (error) {
    finish(job, error.name === 'NotAllowedError' ? 'Permissão negada. Libere o microfone para este endereço.'
      : 'Microfone indisponível. Confira o dispositivo ou feche outros aplicativos de áudio.', true);
  }
};

field('speech', 'speedRate', 'Velocidade', 1, { min: .5, max: 2, step: .05, unit: '×' });
field('speech', 'pitch', 'Tom', 1, { min: .5, max: 2, step: .05, unit: '×' });
field('speech', 'volume', 'Volume', 70, { min: 0, max: 100, unit: '%' });
field('recognition', 'language', 'Idioma', 'pt-BR', { options: { 'pt-BR': 'Português (BR)', 'pt-PT': 'Português (PT)', 'en-US': 'Inglês (EUA)', 'es-ES': 'Espanhol (ES)' } });
field('recognition', 'interim', 'Mostrar parciais', true);
function updateVoices() {
  const selected = voices[Number($('voice').value)]?.voiceURI;
  voices = canSpeak ? synth.getVoices().filter((voice) => voice.localService)
    .sort((a, b) => Number(b.lang === 'pt-BR') - Number(a.lang === 'pt-BR') || Number(b.lang.startsWith('pt')) - Number(a.lang.startsWith('pt'))) : [];
  $('voice').replaceChildren(...voices.map((voice, i) => new Option(voice.name + ' · ' + voice.lang, String(i))));
  if (!voices.length) $('voice').add(new Option('Nenhuma voz instalada', ''));
  else $('voice').selectedIndex = Math.max(0, voices.findIndex((voice) => voice.voiceURI === selected));
  if (!operation) $('speechStatus').textContent = voices.length ? 'Confira o volume antes de começar o teste.' : 'Instale uma voz local no sistema e reabra o painel.';
  $('checks').replaceChildren();
  const checks = {
    'Gravador': canRecord,
    'Vozes locais': voices.length,
    'Escuta no dispositivo': hasLocalRecognition,
    'Contexto seguro': isSecureContext,
  };
  for (const [name, value] of Object.entries(checks)) {
    $('checks').append(el('dt', name), el('dd', typeof value === 'number' ? value : value ? 'Suportado' : 'Indisponível'));
  }
  controls();
}
updateVoices();
synth?.addEventListener('voiceschanged', updateVoices);
$('speak').onclick = () => {
  if (busy() || document.hidden) return;
  const text = $('phrase').value.trim();
  const voice = voices[Number($('voice').value)];
  if (!text) return notice('Digite uma frase antes de testar a voz.');
  if (!voice?.localService) return notice('Escolha uma voz instalada no aparelho.');
  const { speedRate, pitch, volume } = values('speech');
  const job = start('speechStatus', 'Síntese interrompida.', 65000);
  try {
    const speech = new SpeechSynthesisUtterance(text);
    Object.assign(speech, { lang: voice.lang, voice, rate: speedRate, pitch, volume: volume / 100 });
    const started = performance.now();
    $('speechStatus').textContent = 'Preparando a voz…';
    speech.onstart = () => {
      if (job !== operation) return;
      metrics.speechStartMs = performance.now() - started;
      $('speechStatus').textContent = 'Falando · início em ' + num(metrics.speechStartMs) + ' ms';
    };
    speech.onerror = () => finish(job, 'Falha ao sintetizar a frase. Experimente outra voz instalada.', true);
    speech.onend = () => finish(job, 'Síntese concluída em ' + num((performance.now() - started) / 1000, 2) + ' s.');
    job.release = () => {
      speech.onerror = speech.onend = speech.onstart = null;
      synth.cancel();
    };
    synth.speak(speech);
  } catch {
    finish(job, 'Não foi possível iniciar a síntese de voz.', true);
  }
};
$('listenStatus').textContent = hasLocalRecognition ? 'O idioma precisa estar instalado no navegador.'
  : 'Este navegador não informa suporte ao reconhecimento no aparelho.';
$('clearText').onclick = () => { $('transcript').textContent = ''; };
$('listen').onclick = () => {
  if (busy() || document.hidden || !hasLocalRecognition) return;
  const job = start('listenStatus', 'Escuta interrompida.', 12000);
  $('transcript').textContent = '';
  $('listenStatus').textContent = 'Iniciando a escuta no dispositivo…';
  try {
    const { language, interim } = values('recognition');
    const listener = new Recognition();
    listener.processLocally = true;
    if (listener.processLocally !== true) throw new Error();
    listener.lang = language;
    listener.interimResults = interim;
    listener.continuous = false;
    const started = performance.now();
    let first = true;
    listener.onstart = () => { if (job === operation) $('listenStatus').textContent = 'Ouvindo uma frase…'; };
    listener.onresult = (event) => {
      if (job !== operation) return;
      const text = Array.from(event.results, (result) => result[0].transcript).join(' ').trim();
      $('transcript').textContent = text;
      if (first && text) {
        first = false;
        metrics.recognitionFirstMs = performance.now() - started;
      }
    };
    listener.onerror = (event) => {
      const errors = {
        'language-not-supported': 'Idioma local indisponível. Instale o pacote no navegador ou selecione outro idioma.',
        'not-allowed': 'Acesso ao microfone negado.',
        'no-speech': 'Nenhuma fala detectada.',
        'audio-capture': 'Microfone indisponível.',
      };
      finish(job, errors[event.error] ?? 'Falha no reconhecimento local. Confira o suporte ao idioma.', true);
    };
    listener.onend = () => finish(job, first ? 'Nenhuma frase reconhecida.'
      : 'Primeira transcrição em ' + num(metrics.recognitionFirstMs) + ' ms.', first);
    job.release = () => {
      listener.onresult = listener.onend = listener.onstart = listener.onerror = null;
      listener.abort();
    };
    listener.start();
  } catch {
    finish(job, 'Não foi possível iniciar o reconhecimento local.', true);
  }
};
