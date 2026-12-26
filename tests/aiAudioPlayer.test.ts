import assert from 'node:assert/strict';
import test from 'node:test';
import { AIAudioController } from '../src/utils/aiAudioPlayer';

test('cancelar durante o desbloqueio impede que o áudio antigo volte a tocar', async (t) => {
  let release!: () => void;
  const unlocking = new Promise<void>((resolve) => { release = resolve; });
  const play = t.mock.fn();
  class AudioMock {
    play = play;
    pause() {}
  }
  class SuspendedContext {
    state = 'suspended';
    resume() { return unlocking; }
    async close() {}
  }
  Object.assign(globalThis, { Audio: AudioMock, window: { AudioContext: SuspendedContext } });
  const controller = new AIAudioController();
  t.after(() => {
    controller.destroy();
    Reflect.deleteProperty(globalThis, 'Audio');
    Reflect.deleteProperty(globalThis, 'window');
  });
  const stopped = t.mock.fn();
  const playback = controller.play({ audioUrl: 'primeira', volume: 1, onStopped: stopped });
  controller.stop();
  release();
  await playback;
  assert.equal(stopped.mock.callCount(), 1);
  assert.equal(play.mock.callCount(), 0);
});

test('erro tardio de play() não interrompe a resposta seguinte', async (t) => {
  let fail!: () => void;
  const delayedError = new Promise<void>((_, reject) => {
    fail = () => reject(new Error('interrompido'));
  });
  class AudioMock {
    paused = true;
    constructor(readonly url: string) {}
    play() {
      this.paused = false;
      return this.url === 'primeira' ? delayedError : Promise.resolve();
    }
    pause() { this.paused = true; }
  }
  Object.assign(globalThis, { Audio: AudioMock, window: {} });
  const controller = new AIAudioController();
  t.after(() => {
    controller.destroy();
    Reflect.deleteProperty(globalThis, 'Audio');
    Reflect.deleteProperty(globalThis, 'window');
  });
  const onError = t.mock.fn();
  const first = controller.play({ audioUrl: 'primeira', volume: 1, onError });
  await controller.play({ audioUrl: 'segunda', volume: 1 });
  fail();
  await first;
  assert.equal(controller.isPlaying(), true);
  assert.equal(onError.mock.callCount(), 0);
});
