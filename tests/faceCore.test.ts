import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AudioCore } from '../src/utils/audioCore';
import { faceGeometry } from '../src/utils/faceCore';
import { tabletLips } from '../src/utils/tabletExpression';

const wasm = new WebAssembly.Module(readFileSync(new URL('../audio-core/audio-core.wasm', import.meta.url)));
const morph = { openY: .74, scaleX: .89, curve: -.15, roundness: .9, teeth: .35, glowBoost: 1 };

test('as bocas e expressões do WASM coincidem com o desenho local, inclusive em silêncio e saturação', () => {
  // A fallback after a failed call must not count as native coverage.
  class CheckedCore extends AudioCore {
    calls = 0;
    override runKernel(name: 'face', data: Float64Array) {
      assert.equal(super.runKernel(name, data), true);
      this.calls++;
      return true;
    }
  }
  const core = new CheckedCore(wasm);
  const moods = ['neutral', 'happy', 'talking', 'surprised', 'focused', 'thinking', 'sleepy',
    'glitch', 'curious', 'confident', 'caring'] as const;
  for (const level of [-.5, 0, .33, 1, 1.5]) {
    const pose = { ...morph, openY: level, scaleX: level + .4, teeth: level, roundness: level };
    assert.deepEqual(tabletLips(pose, level, core), tabletLips(pose, level, null));
    for (const model of ['prime', 'legacy'] as const) {
      for (const mood of moods) {
        for (const speaking of [true, false]) {
          for (const scale of [.75, 1, 1.35]) {
            const args = [model, mood, pose, level, scale, speaking, scale === 1] as const;
            assert.deepEqual(faceGeometry(...args, core), faceGeometry(...args, null));
          }
        }
      }
    }
  }
  assert.equal(core.calls, 665);
  assert.equal(faceGeometry('legacy', 'neutral', morph, 0, 1, false, true, core).path,
    'M 49.00 43.00 Q 90 41.35 131.00 43.00 Q 90 59.20 49.00 43.00 Z');
  assert.equal(faceGeometry('prime', 'surprised', morph, 0, 1, false, false, core).height, 31);
});

test('o núcleo de face rejeita blocos inválidos sem sobrescrever os argumentos', () => {
  const core = new AudioCore(wasm);
  for (const fields of [[0], [0, NaN, 1, 1, 0, 1, 1], [2, 9, 0, 1, 0, 0, 1, 0, 0, 0], [3, 0, 0, 1, 0, 0, 1, 0, 0, 0]]) {
    const input = new Float64Array(fields);
    assert.equal(core.runKernel('face', input), false);
    assert.deepEqual([...input], fields);
  }
});
