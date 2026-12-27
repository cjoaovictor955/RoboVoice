import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AudioCore } from '../src/utils/audioCore';
import { readFaceDetails } from '../src/utils/faceDetails';
import { faceFrame, faceGeometry } from '../src/utils/faceCore';
import { tabletSmile } from '../src/utils/tabletExpression';

class CheckedCore extends AudioCore {
  calls = 0;
  override runKernel(name: 'face', data: Float64Array) {
    assert.ok(super.runKernel(name, data), 'o quadro completo deve ser aceito no WASM');
    this.calls++;
    return true;
  }
}
const wasm = new WebAssembly.Module(readFileSync('audio-core/audio-core.wasm'));
const morph = { openY: .74, scaleX: .89, curve: -.15, roundness: .9, teeth: .35, glowBoost: 1 };

test('um único quadro preserva contorno, dentes, língua, brilho e barras reativas', () => {
  const core = new CheckedCore(wasm);
  for (const model of ['legacy', 'prime'] as const) {
    for (const mood of ['neutral', 'surprised', 'happy', 'thinking', 'caring', 'focused'] as const) {
      for (const level of [0, .25, 1]) {
        for (const speaking of [false, true]) {
          for (const listening of [false, true]) {
            const args = [model, mood, morph, level, 1.35, speaking, !listening] as const;
            const frame = faceFrame(...args, 1.2, listening, core);
            assert.deepEqual(frame, faceFrame(...args, 1.2, listening, null));
            assert.equal(frame.path, faceGeometry(...args, null).path);
            assert.equal(frame.bars.length, model === 'prime' ? 9 : 7);
            assert.equal(frame.bars[frame.bars.length >> 1], 3 + level *
              (model === 'prime' ? (speaking ? 15 : 0) : speaking || listening ? 14 : 0));
            if (!speaking) assert.equal(frame.toothOpacity + frame.tongueOpacity, 0);
          }
        }
      }
    }
  }
  assert.equal(core.calls, 144);
});

test('o modo leve aplica a mandíbula antes de decidir se a boca abre', () => {
  const core = new CheckedCore(wasm);
  for (const jaw of [20, 100, 155]) {
    for (const openY of [0, .1, .7, 1.5]) {
      const args = [{ ...morph, openY }, 1, readFaceDetails({ jaw, smile: -16, lipWeight: 180 }), 1.25] as const;
      const smile = tabletSmile(...args, core);
      assert.deepEqual(smile, tabletSmile(...args, null));
      assert.equal(smile.open, Math.min(1, openY) * 42 * jaw / 100 > 3);
    }
  }
  assert.equal(core.calls, 12);
});

test('rejeita quadros completos inválidos sem alterar os dados', () => {
  const core = new AudioCore(wasm);
  for (const [size, index, value] of [[12, 0, 1], [12, 9, Infinity], [32, 11, .5], [32, 3, NaN], [31, 1, 0]]) {
    const frame = new Float64Array(size);
    if (size > 12) frame[0] = 2;
    frame[index] = value;
    const original = frame.slice();
    assert.equal(core.runKernel('face', frame), false);
    assert.deepEqual(frame, original);
  }
});
