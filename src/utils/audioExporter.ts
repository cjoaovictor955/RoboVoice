import { AudioFilterType } from '../types';
import { type AudioCore, encodePcm16Js } from './audioCore';
import { loadBrowserAudioCore } from './browserAudioCore';
import { SYNTH_BLOCK, type SynthSettings } from './synthPulse';

export function timedTranscript<T extends { text: string; profile: { rate: number } }>(metadata: T, core: AudioCore | null) {
  const { text, profile: { rate } } = metadata;
  const parts: BlobPart[] = [JSON.stringify(metadata).slice(0, -1) + ',"words":['];
  let offset = 0, index = 0;
  while (core && offset < text.length) {
    const input = text.slice(offset, offset + 8192);
    const page = core.transcriptPage(input, index, rate, offset + input.length === text.length);
    if (!page?.consumed) break;
    if (page.blob.size) parts.push(page.blob);
    offset += page.consumed;
    index = page.next;
  }
  // Sem WASM ou com uma palavra maior que a página, retome no primeiro
  // caractere pendente. Não crie um vetor com todas as palavras do roteiro.
  let chunk = '';
  for (const [word] of text.slice(offset).matchAll(/\S+/gu)) {
    const estimatedStartSec = Number((index * 0.38 / rate).toFixed(3));
    chunk += (index ? ',' : '') + JSON.stringify({ index, word, estimatedStartSec });
    index++;
    if (chunk.length >= 65536) {
      parts.push(new Blob([chunk]));
      chunk = '';
    }
  }
  return new Blob([...parts, chunk, ']}'], { type: 'application/json' });
}

async function encodePcm16(channels: readonly Float32Array[], output: Uint8Array, clip: boolean) {
  const core = await loadBrowserAudioCore();
  if (core) {
    try {
      core.encodePcm16(channels, output, clip);
      return;
    } catch {
      // Retenta com o codificador compatível se o navegador limitar a memória.
    }
  }
  encodePcm16Js(channels, output, clip);
}

/**
 * Creates a valid RIFF WAV Blob from an AudioBuffer or Float32Array samples
 */
export async function audioBufferToWavBlob(buffer: AudioBuffer): Promise<Blob> {
  const { numberOfChannels: count, sampleRate, length } = buffer;
  const size = length * count * 2;
  const bytes = new Uint8Array(44 + size);
  const header = new DataView(bytes.buffer);
  bytes.set([82, 73, 70, 70]); // RIFF
  header.setUint32(4, 36 + size, true);
  bytes.set([87, 65, 86, 69, 102, 109, 116, 32], 8); // WAVEfmt
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, count, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * count * 2, true);
  header.setUint16(32, count * 2, true);
  header.setUint16(34, 16, true);
  bytes.set([100, 97, 116, 97], 36); // data
  header.setUint32(40, size, true);
  const channels = Array.from({ length: count }, (_, i) => buffer.getChannelData(i));
  await encodePcm16(channels, bytes.subarray(44), true);
  return new Blob([bytes], { type: 'audio/wav' });
}

/** O LAME em C/WASM só é carregado no pedido de MP3. */
export async function audioBufferToMp3Blob(buffer: AudioBuffer, kbps = 160): Promise<Blob> {
  let worker: Worker | undefined;
  try {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined'
      || buffer.numberOfChannels > 2) return audioBufferToWavBlob(buffer);

    const { default: Mp3Worker } = await import('./mp3Worker?worker&inline');
    const task = new Mp3Worker();
    worker = task;
    const settings = {
      channels: buffer.numberOfChannels, frames: buffer.length,
      sampleRate: buffer.sampleRate, bitrate: kbps,
    };
    const channels = Array.from({ length: settings.channels }, (_, i) => buffer.getChannelData(i));
    return await new Promise<Blob>((resolve, reject) => {
      let cursor = 0;
      let timer: ReturnType<typeof setTimeout>;
      function watch() {
        clearTimeout(timer);
        timer = setTimeout(() => reject(new Error('Tempo excedido no codificador MP3.')), 30_000);
      }
      task.onerror = task.onmessageerror = () => {
        clearTimeout(timer);
        reject(new Error('Falha no processador MP3.'));
      };
      task.onmessage = ({ data }: MessageEvent<unknown>) => {
        clearTimeout(timer);
        if (data instanceof Blob && data.size && data.type === 'audio/mpeg') return resolve(data);
        if (data !== 'ready') return reject(new Error('O codificador MP3 não concluiu a exportação.'));
        try {
          if (cursor === settings.frames) {
            task.postMessage(null);
          } else {
            // No máximo 128 KiB de PCM estéreo em trânsito. O áudio original fica intacto.
            const end = Math.min(cursor + 16_384, settings.frames);
            const block = channels.map(channel => channel.slice(cursor, end));
            task.postMessage(block, block.map(channel => channel.buffer));
            cursor = end;
          }
          watch();
        } catch (error) {
          reject(error);
        }
      };
      task.postMessage(settings);
      watch();
    });
  } catch (error) {
    console.warn('MP3 indisponível. Exportando WAV.', error);
    return audioBufferToWavBlob(buffer);
  } finally {
    worker?.terminate();
  }
}

/** Decodifica um arquivo de áudio usando os recursos nativos do navegador. */
export async function audioBlobToBuffer(blob: Blob): Promise<AudioBuffer> {
  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextClass) throw new Error('Este navegador não consegue decodificar áudio.');

  const context = new AudioContextClass();
  try {
    return await context.decodeAudioData(await blob.arrayBuffer());
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** Usa os filtros do próprio navegador, inclusive sem WebAssembly. */
export async function applyAudioFilter(sourceBuffer: AudioBuffer, filterType: AudioFilterType): Promise<AudioBuffer> {
  if (filterType === 'natural') return sourceBuffer;
  const { numberOfChannels, length, sampleRate } = sourceBuffer;
  const ctx = new OfflineAudioContext(numberOfChannels, length, sampleRate);
  const source = ctx.createBufferSource();
  source.buffer = sourceBuffer;

  function gain(value: number) {
    const node = ctx.createGain();
    node.gain.value = value;
    return node;
  }
  function filter(type: BiquadFilterType, frequency: number) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    return node;
  }
  function connect(...nodes: AudioNode[]) {
    for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  }

  if (filterType === 'cyber_robot') {
    const band = filter('bandpass', 1800);
    band.Q.value = 3.5;
    connect(source, band, filter('highpass', 320), gain(1.3), ctx.destination);
  } else if (filterType === 'metallic_echo') {
    const delay = ctx.createDelay();
    delay.delayTime.value = 0.028;
    connect(source, gain(0.8), ctx.destination);
    connect(source, delay, gain(0.45), delay);
    connect(delay, gain(0.6), ctx.destination);
  } else if (filterType === 'deep_bass_ai') {
    const shelf = filter('lowshelf', 220);
    shelf.gain.value = 8;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    connect(source, shelf, compressor, ctx.destination);
  } else if (filterType === 'radio_comm') {
    connect(source, filter('highpass', 450), filter('lowpass', 3200), gain(1.4), ctx.destination);
  }

  source.start(0);
  return await ctx.startRendering();
}

async function synthesizeInWorker(settings: SynthSettings): Promise<AudioBuffer> {
  const [{ default: SynthWorker }, { AUDIO_CORE_BASE64 }] = await Promise.all([
    import('./synthWorker?worker&inline'),
    import('./audioCoreBinary'),
  ]);
  const worker = new SynthWorker();
  try {
    return await new Promise<AudioBuffer>((resolve, reject) => {
      let buffer: AudioBuffer | undefined;
      let cursor = 0;
      let timer: ReturnType<typeof setTimeout>;
      const fail = () => {
        clearTimeout(timer);
        reject(new Error('Falha na síntese de voz offline.'));
      };
      const watch = () => { timer = setTimeout(fail, 15_000); };
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
        clearTimeout(timer);
        if (!(data instanceof Float32Array) || !data.length || cursor + data.length > settings.frames) return fail();
        try {
          // A blocked worker should not allocate a second full recording before the fallback.
          buffer ??= new AudioBuffer({ numberOfChannels: 1, length: settings.frames, sampleRate: 44_100 });
          buffer.copyToChannel(data, 0, cursor);
          cursor += data.length;
          if (cursor === settings.frames) return resolve(buffer);
          worker.postMessage(data.buffer, [data.buffer]);
          watch();
        } catch (error) {
          reject(error);
        }
      };
      worker.postMessage({ settings, binary: AUDIO_CORE_BASE64 });
      watch();
    });
  } finally {
    worker.terminate();
  }
}

/**
 * Synthesizes a robotic speech audio buffer using formant synthesis
 * (Allows full audio export even when browser speech synthesis cannot be directly recorded by stream)
 */
export async function generateRoboticAudioBuffer(
  text: string,
  pitch = 1.0,
  rate = 1.0,
  audioFilter: AudioFilterType = 'natural'
): Promise<AudioBuffer> {
  const sampleRate = 44100;
  // Estimate duration: ~85ms per character adjusted for rate
  const words = text.trim().split(/\s+/).filter(Boolean);
  const estimatedSeconds = Math.max(0.6, (words.length * 0.38 + text.length * 0.04) / Math.max(0.5, rate));
  const totalSamples = Math.floor(sampleRate * estimatedSeconds);

  // Formant oscillator bank (F0 fundamental, F1 vowel formant, F2 clarity)
  const baseFreq = 120 * pitch;

  // Generate sequence of syllable pulses
  const numSyllables = Math.max(1, Math.round(text.length / 3));
  const syllableDuration = estimatedSeconds / numSyllables;
  const period = syllableDuration * sampleRate;
  if (numSyllables >= 24 && pitch >= 0.1 && pitch <= 3 && period > 1100 && period <= SYNTH_BLOCK
      && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && typeof AudioBuffer !== 'undefined') {
    const buffer = await synthesizeInWorker({
      frames: totalSamples, syllables: numSyllables, period, baseHz: baseFreq,
    }).catch(error => {
      console.warn('Síntese em Rust indisponível. Usando Web Audio.', error);
      return null;
    });
    if (buffer) return applyAudioFilter(buffer, audioFilter);
  }

  const ctx = new OfflineAudioContext(1, totalSamples, sampleRate);
  for (let i = 0; i < numSyllables; i++) {
    const startTime = i * syllableDuration;
    const dur = syllableDuration * 0.82;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    // Slight pitch intonation inflection
    const inflection = Math.sin((i / numSyllables) * Math.PI) * 15;
    osc.frequency.setValueAtTime(baseFreq + inflection, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, baseFreq * 0.95 + inflection), startTime + dur);

    // Formant filter (varies per syllable)
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const formants = [500, 850, 1400, 2100, 700];
    filter.frequency.value = formants[i % formants.length];
    filter.Q.value = 4.0;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.35, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + dur);
  }

  return ctx.startRendering().then((buf) => applyAudioFilter(buf, audioFilter));
}

/**
 * Plays a quick robotic UI sound (beep, chirp, switch)
 */
export function playRobotBeep(type: 'beep' | 'power_on' | 'glitch' | 'click' | 'success') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    function tone(wave: OscillatorType, frequency: number, volume: number,
      duration: number, delay = 0, glide?: [number, number]) {
      const start = ctx.currentTime + delay;
      const end = start + duration;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(frequency, start);
      if (glide) osc.frequency.exponentialRampToValueAtTime(glide[0], start + glide[1]);
      if (type === 'glitch') {
        osc.frequency.setValueAtTime(1200, start + 0.04);
        osc.frequency.setValueAtTime(340, start + 0.08);
      }
      gain.gain.setValueAtTime(volume, start);
      if (type === 'power_on' || type === 'glitch') gain.gain.linearRampToValueAtTime(0.001, end);
      else gain.gain.exponentialRampToValueAtTime(0.001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end);
    }
    switch (type) {
      case 'beep': tone('sine', 880, 0.12, 0.12, 0, [1760, 0.1]); break;
      case 'power_on': tone('triangle', 220, 0.15, 0.3, 0, [880, 0.25]); break;
      case 'glitch': tone('square', 120, 0.1, 0.14); break;
      case 'click': tone('sine', 1200, 0.08, 0.03); break;
      case 'success': [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => tone('sine', hz, 0.1, 0.2, i * 0.06)); break;
    }
    const closeDelayMs = type === 'success' ? 700 : 450;
    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, closeDelayMs);
  } catch (e) {
    // AudioContext autoplay policy or not supported
  }
}
