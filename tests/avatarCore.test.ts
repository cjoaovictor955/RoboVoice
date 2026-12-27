import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AudioCore } from '../src/utils/audioCore';
import { avatarFrame } from '../src/utils/avatarCore';
import { advanceVisemes, VISEME_TARGETS } from '../src/utils/phonemeEngine';
import { PRESET_AVATARS } from '../src/utils/presets';
import type { VisemeType } from '../src/types';

const wasm = new WebAssembly.Module(readFileSync('audio-core/audio-core.wasm'));

// Impede que o fallback oculte exportações ausentes ou quadros rejeitados pelo Rust.
class CheckedCore extends AudioCore {
  override runKernel(name: Parameters<AudioCore['runKernel']>[0], data: Float64Array) {
    assert.equal(name, 'avatar');
    assert.ok(super.runKernel(name, data));
    return true;
  }
}
const core = new CheckedCore(wasm);

test('interpola os seis canais e mede o erro que encerra a animação', () => {
  const from = VISEME_TARGETS.REST;
  for (const to of Object.values(VISEME_TARGETS)) {
    for (const speed of [0, 0.18, 0.28, 0.999, 1]) {
      const step = advanceVisemes(from, to, speed, core);
      assert.deepEqual(step, advanceVisemes(from, to, speed, null));
      const errors = Object.values(to).map((target, i) => Math.abs(target - Object.values(step.morph)[i]));
      assert.equal(step.remainingDifference, Math.max(...errors));
    }
  }
});

test('preserva a geometria, o brilho e cada LED com e sem WebAssembly', () => {
  for (const profile of PRESET_AVATARS) {
    for (const viseme of Object.keys(VISEME_TARGETS) as VisemeType[]) {
      for (const level of [0, 0.15, 0.77, 1]) {
        const render = (engine: AudioCore | null) => avatarFrame(profile, VISEME_TARGETS[viseme], viseme,
          level, level !== 0, level < 1, level > 0.7, { x: -1, y: 0.5 }, 1.5, engine);
        const { eyes, mouth, ...geometry } = render(core);
        const { eyes: expectedEyes, mouth: expectedMouth, ...expected } = render(null);
        assert.deepEqual(geometry, expected);
        assert.equal(geometry.bounce, level === 1 ? 0 : level * 6);
        // A implementação de seno pode variar no último bit entre motores.
        eyes.forEach((value, i) => assert.ok(Math.abs(value - expectedEyes[i]) < 1e-12));
        mouth.forEach((value, i) => assert.ok(Math.abs(value - expectedMouth[i]) < 1e-12));
      }
    }
  }
});

test('rejeita quadros truncados, estilos inválidos e números não finitos', () => {
  const engine = new AudioCore(wasm);
  assert.equal(engine.runKernel('avatar', new Float64Array(84)), false);
  const frame = new Float64Array(85);
  for (const style of [-1, 1.5, 5, NaN, Infinity]) {
    frame[11] = style;
    assert.equal(engine.runKernel('avatar', frame), false);
  }
});
