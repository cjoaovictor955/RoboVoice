import { AudioFilterType } from '../types';
import { encodePcm16Js } from './audioCore';
import { loadBrowserAudioCore } from './browserAudioCore';
import { SYNTH_BLOCK, type SynthSettings } from './synthPulse';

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
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1; // PCM
  const bitDepth = 16;

  const dataByteLength = buffer.length * numChannels * 2;
  const bufferLength = 44 + dataByteLength;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  // RIFF identifier
  writeString(view, 0, 'RIFF');
  // RIFF chunk length
  view.setUint32(4, 36 + dataByteLength, true);
  // RIFF type
  writeString(view, 8, 'WAVE');
  // format chunk identifier
  writeString(view, 12, 'fmt ');
  // format chunk length
  view.setUint32(16, 16, true);
  // sample format (raw)
  view.setUint16(20, format, true);
  // channel count
  view.setUint16(22, numChannels, true);
  // sample rate
  view.setUint32(24, sampleRate, true);
  // byte rate (sample rate * block align)
  view.setUint32(28, sampleRate * numChannels * (bitDepth / 8), true);
  // block align (channel count * bytes per sample)
  view.setUint16(32, numChannels * (bitDepth / 8), true);
  // bits per sample
  view.setUint16(34, bitDepth, true);
  // data chunk identifier
  writeString(view, 36, 'data');
  // data chunk length
  view.setUint32(40, dataByteLength, true);

  // Write PCM samples (16-bit signed int)
  const channels = Array.from({ length: numChannels }, (_, channel) => buffer.getChannelData(channel));
  await encodePcm16(channels, new Uint8Array(arrayBuffer, 44), true);

  return new Blob([view], { type: 'audio/wav' });
}

function writeString(view: DataView, offset: number, string: string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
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

/**
 * Applies Cyber/Robot Audio Filter effects onto an AudioBuffer
 */
export async function applyAudioFilter(
  sourceBuffer: AudioBuffer,
  filterType: AudioFilterType
): Promise<AudioBuffer> {
  if (filterType === 'natural') {
    return sourceBuffer;
  }

  const ctx = new OfflineAudioContext(
    sourceBuffer.numberOfChannels,
    sourceBuffer.length,
    sourceBuffer.sampleRate
  );

  const source = ctx.createBufferSource();
  source.buffer = sourceBuffer;

  if (filterType === 'cyber_robot') {
    // Ring modulator carrier + resonant bandpass
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1800;
    bandpass.Q.value = 3.5;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 320;

    const gain = ctx.createGain();
    gain.gain.value = 1.3;

    source.connect(bandpass);
    bandpass.connect(highpass);
    highpass.connect(gain);
    gain.connect(ctx.destination);
  } else if (filterType === 'metallic_echo') {
    // Comb filter / metallic delay
    const delay = ctx.createDelay();
    delay.delayTime.value = 0.028; // 28ms metallic resonance

    const feedback = ctx.createGain();
    feedback.gain.value = 0.45;

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.6;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.8;

    source.connect(dryGain);
    dryGain.connect(ctx.destination);

    source.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wetGain);
    wetGain.connect(ctx.destination);
  } else if (filterType === 'deep_bass_ai') {
    // Deep bass boost + low shelf
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 220;
    lowShelf.gain.value = 8.0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;

    source.connect(lowShelf);
    lowShelf.connect(compressor);
    compressor.connect(ctx.destination);
  } else if (filterType === 'radio_comm') {
    // Walkie-talkie / tactical radio bandpass 400Hz - 3400Hz
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 450;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 3200;

    const gain = ctx.createGain();
    gain.gain.value = 1.4;

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(ctx.destination);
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

    if (type === 'beep') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1760, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } else if (type === 'power_on') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } else if (type === 'glitch') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(120, ctx.currentTime);
      osc.frequency.setValueAtTime(1200, ctx.currentTime + 0.04);
      osc.frequency.setValueAtTime(340, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } else if (type === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1200, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.03);
    } else if (type === 'success') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.06);
        gain.gain.setValueAtTime(0.1, ctx.currentTime + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.06 + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.06);
        osc.stop(ctx.currentTime + i * 0.06 + 0.2);
      });
    }

    const closeDelayMs = type === 'success' ? 700 : 450;
    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, closeDelayMs);
  } catch (e) {
    // AudioContext autoplay policy or not supported
  }
}
