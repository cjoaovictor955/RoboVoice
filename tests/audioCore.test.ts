import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mergeWavBuffers } from '../server/groqTts';
import { AudioCore, decodeAudioCore, encodePcm16Js } from '../src/utils/audioCore';
import { buildSync } from 'esbuild';
import { audioBufferToWavBlob } from '../src/utils/audioExporter';
import { wordToVisemes } from '../src/utils/phonemeEngine';
import { analyseVoiceFrame, MicrophoneActivity, microphoneRms } from '../src/utils/voiceAnalysis';

// Compila a mesma importação de dados usada na web e a confronta com o WASM em disco.
const bundle = buildSync({ entryPoints: ['src/utils/audioCoreBinary.ts'], bundle: true, write: false,
  format: 'iife', globalName: 'binary', loader: { '.wasm': 'dataurl' } });
const encoded = bundle.outputFiles[0].text.match(/;base64,([\w+/=]+)/u);
assert.ok(encoded, 'O módulo da web deve incorporar o WebAssembly');
const bytes = decodeAudioCore(encoded[1]);
const core = new AudioCore(new WebAssembly.Module(bytes));

test('núcleo de áudio cabe em três páginas WASM antes da primeira operação', () => {
  const raw = new WebAssembly.Instance(core.module).exports;
  const memory = raw.memory as WebAssembly.Memory;
  const base = (raw.scratch_base as () => number)();
  assert.ok(memory.buffer.byteLength <= 3 * 65536, String(memory.buffer.byteLength));
  assert.ok(base >= 128 * 1024 && base % 16 === 0 && base <= memory.buffer.byteLength);
});

function audioBuffer(channels: Float32Array[]): AudioBuffer {
  return {
    length: channels[0].length,
    numberOfChannels: channels.length,
    sampleRate: 48_000,
    getChannelData: (index: number) => channels[index],
  } as AudioBuffer;
}

test('o ZIP, o navegador e a hospedagem compartilham o mesmo binário Rust', () => {
  assert.deepEqual(Buffer.from(bytes), readFileSync(new URL('../audio-core/audio-core.wasm', import.meta.url)));
});

test('converte PCM estéreo em blocos preservando saturação, NaN, ordem e o fim do áudio', () => {
  const frames = 65_543;
  const edge = [NaN, Infinity, -Infinity, 0, -0, 0.1, -0.1, 2.55, -2.55, 1e10, -1e10, 1, -1];
  const channels = [0, 3].map((shift) => Float32Array.from({ length: frames }, (_, i) => edge[(i + shift) % edge.length]));
  const expected = new Uint8Array(frames * 4);
  const actual = new Uint8Array(expected.length);
  for (const clip of [true, false]) {
    encodePcm16Js(channels, expected, clip);
    core.encodePcm16(channels, actual, clip);
    assert.deepEqual(actual, expected);
  }
});

test('o navegador exporta WAV válido e ambas as rotas de emenda mantêm o mesmo áudio', async () => {
  const waves = await Promise.all([0, 1, 2, 3].map(async (chunk) => {
    const channels = [0, 1].map((channel) => Float32Array.from({ length: 31_337 }, (_, frame) => {
      if (frame < 4_000 || frame > 25_500 || chunk === 1) return 0;
      return Math.sin((frame + chunk * 7) * 0.11) * (channel + 1) * (chunk + 1) * 0.07;
    }));
    const blob = await audioBufferToWavBlob(audioBuffer(channels));
    assert.equal(blob.type, 'audio/wav');
    return Buffer.from(await blob.arrayBuffer());
  }));
  const reference = mergeWavBuffers(waves);
  assert.ok(reference.length > 44);
  assert.deepEqual(mergeWavBuffers(waves, core), reference);
  assert.equal(reference.readUInt32LE(4), reference.length - 8);
});

test('ajusta ganho e calcula o RMS da cauda sem alterar a origem, mesmo entre blocos', () => {
  const source = Int16Array.from({ length: 131_077 }, (_, index) => (index % 25_001) - 12_500);
  const destination = new Int16Array(source.length);
  const expected = source.map((sample) => Math.round(sample * 1.12));
  const input = new Uint8Array(source.buffer);
  const before = input.slice();
  const tailSamples = 70_000;
  const rms = core.gainInto(input, new Uint8Array(destination.buffer), 1.12, tailSamples * 2);
  const squared = expected.subarray(-tailSamples).reduce((sum, sample) => sum + sample ** 2, 0);
  assert.deepEqual(input, before);
  assert.deepEqual(destination, expected);
  assert.equal(rms, Math.sqrt(squared / tailSamples));
});

test('análise de microfone e movimentos da boca coincidem com o caminho JavaScript', () => {
  const samples = new Uint8Array(512);
  const bins = new Uint8Array(128);
  for (const start of [0, 3, 25, 61]) {
    for (const amplitude of [0, 1, 20, 128]) {
      bins.fill(0);
      bins.fill(255, start, start + 8);
      samples.set(samples.map((_, index) => 128 + (index % 2 ? -amplitude : amplitude - Number(amplitude === 128))));
      assert.equal(microphoneRms(samples, core), microphoneRms(samples, null));
      for (const level of [0, 0.05, 0.4, 1]) {
        assert.deepEqual(analyseVoiceFrame(samples, bins, level, core), analyseVoiceFrame(samples, bins, level, null));
      }
    }
  }
});

test('preserva os rótulos e o tempo de fonemas em Rust e no modo compatível', () => {
  const words = [' AÇÃO ', 'Há', 'hH', 'CARRO', 'chuva', 'Shh', 'Amanhã!', 'MALHA', 'maçã🍎', 'Kİ', '!?', '', 'e nh'];
  for (const word of words) {
    for (const duration of [0, 240, 199.75, 504.5]) {
      assert.deepEqual(wordToVisemes(word, duration, core), wordToVisemes(word, duration, null), word);
    }
  }
});

test('o detector Rust preserva o estado do microfone ao migrar do caminho compatível', () => {
  const reference = new MicrophoneActivity();
  const active = new MicrophoneActivity();
  const signal = new Uint8Array(512);
  const states: number[] = [];
  for (const [elapsed, sample] of [[20, 129], [240, 130], [800, 159], [1_400, 128], [2_500, 128]]) {
    signal.fill(sample);
    const state = active.sample(signal, elapsed, elapsed < 400 ? null : core);
    states.push(state);
    assert.equal(state, reference.sample(signal, elapsed, null));
    assert.equal(active.level, reference.level);
  }
  assert.deepEqual(states, [0, 0, 1, 1, 2]);
});

test('converte PCM mono e multicanal, inclusive blocos parciais e entradas não finitas', () => {
  for (const count of [1, 3, 8]) {
    const channels = Array.from({ length: count }, (_, c) =>
      Float32Array.from({ length: 32_771 }, (_, i) => i < 3 ? [NaN, Infinity, -Infinity][i] : Math.sin(i * 0.27 + c)));
    const expected = new Uint8Array(2 * count * channels[0].length);
    const output = new Uint8Array(expected.length);
    encodePcm16Js(channels, expected, true);
    core.encodePcm16(channels, output, true);
    assert.deepEqual(output, expected);
  }
  assert.throws(() => core.encodePcm16([new Float32Array(2), new Float32Array(1)], new Uint8Array(8), true), RangeError);
});

test('o ganho satura, desempata para cima e rejeita parâmetros inválidos antes de escrever', () => {
  const values = Int16Array.from({ length: 65_536 }, (_, i) => i - 32_768);
  const input = new Uint8Array(values.buffer);
  const result = new Int16Array(values.length);
  const bytes = new Uint8Array(result.buffer);
  for (const gain of [0.5, 1.14, 1.5]) {
    core.gainInto(input, bytes, gain, 0);
    assert.deepEqual(result, values.map(sample => Math.min(32767, Math.max(-32768, Math.round(sample * gain)))));
  }
  const before = result.slice();
  assert.throws(() => core.gainInto(input, bytes, Infinity, 0), RangeError);
  assert.throws(() => core.gainInto(input, bytes, 1, 3), RangeError);
  assert.deepEqual(result, before);
});

test('analisa a voz e o microfone em uma chamada por bloco e retoma após crescer a memória', () => {
  const analyser = new AudioCore(new WebAssembly.Module(bytes));
  const frame = new Float64Array(6);
  const js = new Float64Array(6);
  const mic = new MicrophoneActivity();
  const ref = new MicrophoneActivity();
  const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  const block = instance.exports.analyse_block as (base: number, len: number, bins: number, now: number, previous: number) => number;
  const base = (instance.exports.scratch_base as () => number)();
  assert.equal(block(0, 256, 128, 100, 0), -1);
  assert.equal(block(base + 1, 256, 128, 100, 0), -1);
  assert.equal(block(base, 32769, 128, 100, 0), -1);
  assert.equal(block(base, 256, 32769, 100, 0), -1);
  assert.equal(block(base, 256, 128, Number.NaN, 0), -1);
  for (const n of [0, 1, 3, 4, 7, 15, 31, 63, 128, 256, 512, 32768, 32769, 256]) {
    const samples = Uint8Array.from({ length: n }, (_, i) => (i * 19 + n) % 256);
    const bins = Uint8Array.from({ length: Math.max(1, n >>> 1) }, (_, i) => i * 79 & 255);
    for (const now of [0, 33, 90, 200, 800, 2600]) {
      assert.deepEqual(analyseVoiceFrame(samples, bins, frame[3], analyser, frame, now),
        analyseVoiceFrame(samples, bins, js[3], null, js, now));
      assert.deepEqual(frame, js);
      assert.equal(mic.sample(samples, now, analyser), ref.sample(samples, now, null));
      assert.equal(mic.level, ref.level);
    }
    if (n === 128) analyser.recording('a'.repeat(131072), 1, 1);
  }
});

test('grava WAV em páginas preservando o cabeçalho, os canais e a última amostra', async () => {
  for (const n of [1, 2, 3, 8]) {
    const channels = Array.from({ length: n }, (_, c) =>
      Float32Array.from({ length: 65539 }, (_, i) => [NaN, Infinity, -1, 1, -0.6, 0.3][(i + c) % 6]));
    const audio = audioBuffer(channels);
    const native = core.wavBlob(channels, audio.sampleRate);
    assert.ok(native);
    const fallback = await audioBufferToWavBlob(audio, null);
    assert.equal(native.type, 'audio/wav');
    assert.equal(native.size, 44 + audio.length * n * 2);
    assert.deepEqual(new Uint8Array(await native.arrayBuffer()), new Uint8Array(await fallback.arrayBuffer()));
  }
  const empty = audioBuffer([new Float32Array(0)]);
  assert.equal((await audioBufferToWavBlob(empty, core)).size, 44);
  await assert.rejects(() => audioBufferToWavBlob({ ...empty, length: 0x80000000 }, core), RangeError);
  assert.equal(core.wavBlob([new Float32Array(1)], 0), null);
  assert.throws(() => core.wavBlob([new Float32Array(5), new Float32Array(4)], 48000), RangeError);
});
