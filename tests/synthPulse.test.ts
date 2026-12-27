import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { AudioCore } from '../src/utils/audioCore';
import { renderPulses, SYNTH_BLOCK } from '../src/utils/synthPulse';

const core = new AudioCore(new WebAssembly.Module(readFileSync(new URL('../audio-core/audio-core.wasm', import.meta.url))));

test('a divisão em blocos mantém o PCM, as fronteiras fracionárias e o comprimento do roteiro', () => {
  const period = 11576.25;
  const syllables = 41;
  const frames = Math.floor(period * syllables);
  const settings = { period, syllables, frames, baseHz: 120 };
  function render(capacity: number) {
    const block = new Float32Array(capacity);
    const samples = new Float32Array(frames);
    let index = 0;
    let cursor = 0;
    while (index < syllables) {
      const result = renderPulses(core, settings, block, index);
      assert.ok(result.index > index && result.written <= capacity);
      samples.set(block.subarray(0, result.written), cursor);
      cursor += result.written;
      index = result.index;
    }
    assert.equal(cursor, frames);
    return samples;
  }
  const waveform = render(SYNTH_BLOCK);
  assert.deepEqual(waveform, render(Math.ceil(period)));
  assert.ok(waveform.every(value => Number.isFinite(value) && Math.abs(value) < 1));
  for (let i = 0; i < syllables; i++) {
    const start = Math.ceil(i * period);
    assert.ok(waveform.subarray(start, start + 2205).some(value => Math.abs(value) > 0.01));
    assert.ok(waveform.subarray(start + 11000, start + 11575).every(value => Math.abs(value) < 1e-6));
  }
});

test('a altura altera o primeiro ciclo da serra e a saída respeita os limites da vista', () => {
  const block = new Float32Array(12002);
  block.fill(1);
  for (const baseHz of [60, 120, 240]) {
    const settings = { syllables: 1, period: 12000, frames: 12000, baseHz };
    renderPulses(core, settings, block.subarray(1, -1), 0);
    const first = block.subarray(1, -1).findIndex(sample => sample < -0.001);
    assert.ok(Math.abs(first - 44100 / (2 * baseHz)) < 12, String(first));
    assert.equal(block[0], 1);
    assert.equal(block.at(-1), 1);
  }
});

test('a ponte rejeita parâmetros incompletos ou um pulso maior que o bloco', () => {
  assert.throws(() => core.synthPulse(new Float32Array(128), new Float64Array(7)), RangeError);
  assert.throws(() => core.synthPulse(new Float32Array(SYNTH_BLOCK + 1), new Float64Array(8)), RangeError);
});

test('o núcleo em lote recusa um índice fora do roteiro e durações não finitas', () => {
  const settings = { syllables: 2, period: 1800, frames: 3600, baseHz: 90 };
  for (const bad of [NaN, Infinity, -1, 1.5, 3]) {
    assert.throws(() => renderPulses(core, settings, new Float32Array(3600), bad), RangeError);
  }
  for (const period of [0, NaN, Infinity, 1024, SYNTH_BLOCK + 1]) {
    assert.throws(() => renderPulses(core, { ...settings, period }, new Float32Array(3600), 0), RangeError);
  }
});
