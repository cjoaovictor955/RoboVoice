import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { AudioCore } from '../src/utils/audioCore';
import { avatarFrame } from '../src/utils/avatarCore';
import { advanceVisemes, createVisemeAnimator, VISEME_TARGETS } from '../src/utils/phonemeEngine';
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

test('a prévia reutiliza a pose entre quadros, sem modificar a última imagem publicada', () => {
  for (const engine of [core, null]) {
    const animator = createVisemeAnimator();
    let from = VISEME_TARGETS.REST;
    assert.equal(animator.aim(from, false, true), false);
    for (const [to, speaking, economy] of [
      [VISEME_TARGETS.AA, true, false], [VISEME_TARGETS.MBP, false, true], [VISEME_TARGETS.REST, false, false],
    ] as const) {
      assert.equal(animator.aim(to, speaking, economy), true);
      let last = 0;
      let committed = 0;
      const timestamps = to === VISEME_TARGETS.AA ? [2, 9, 20, 40, 56] : Array.from({ length: 90 }, (_, i) => 120 + i * 14);
      const saved = [];
      for (const now of timestamps) {
        const delta = last ? Math.min(50, now - last) : 16.67;
        const result = advanceVisemes(from, to, 1 - Math.pow(1 - (speaking ? 0.28 : 0.18), delta / 16.67), null);
        const actual = animator.frame(now, engine);
        last = now;
        if (result.remainingDifference < 0.002) {
          assert.equal(actual, to);
          from = to;
          break;
        }
        from = result.morph;
        const draw = now - committed >= (economy ? 50 : 32);
        assert.deepEqual(actual, draw ? from : null);
        if (actual) {
          saved.push({ actual, expected: { ...actual } });
          committed = now;
          core.rms(new Uint8Array(700_000));
        }
      }
      for (const { actual, expected } of saved) assert.deepEqual(actual, expected);
    }
    assert.equal(animator.aim(VISEME_TARGETS.REST, false, true), false);
  }
});
