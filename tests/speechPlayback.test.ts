import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioCore } from '../src/utils/audioCore';
import { analyseVoiceFrame } from '../src/utils/voiceAnalysis';
import { InterruptedVoiceError, playSystemVoice, playSpeechAudio } from '../src/utils/speechPlayback';
import { AIAudioController } from '../src/utils/aiAudioPlayer';

const core = new AudioCore(new WebAssembly.Module(readFileSync('audio-core/audio-core.wasm')));

test('relógio Rust respeita a cadência e nunca avança para o próximo trecho', () => {
  for (const [now, expected] of [[32, -2], [339, -1], [340, 37], [500, 45], [5000, 69.95]]) {
    const clock = new Float64Array([now, 0, 0, 0, 1000, 20, 50]);
    assert.equal(core.runKernel('voice', clock), true);
    assert.equal(clock[0], expected);
    assert.equal(clock[1], now < 33 ? 0 : now);
  }
  assert.equal(core.runKernel('voice', new Float64Array(5)), false);
  assert.equal(core.runKernel('voice', new Float64Array(7).fill(NaN)), false);
});

test('o envelope e a duração mínima do visema sobrevivem à troca de núcleo', () => {
  const samples = new Uint8Array(256);
  const bins = new Uint8Array(128);
  const motion = new Float64Array(6);
  let level = 0;
  let changed = 0;
  let pose = 'REST';
  for (let i = 1; i <= 60; i++) {
    const now = i * 33;
    samples.fill(i < 18 ? 150 : 128);
    bins.fill(0).fill(255, i % 2 ? 4 : 63, i % 2 ? 14 : 73);
    const expected = analyseVoiceFrame(samples, bins, level, null);
    level = expected.level;
    if (pose !== expected.candidate && now - changed >= (expected.candidate === 'REST' ? 55 : 90)) {
      pose = expected.candidate;
      changed = now;
    }
    const actual = analyseVoiceFrame(samples, bins, motion[3], i % 3 ? core : null, motion, now);
    assert.deepEqual(actual, { level, candidate: pose });
  }
});

class Part {
  onstart!: () => void;
  onpause!: () => void;
  onresume!: () => void;
  onboundary!: (event: { name: string; charIndex: number }) => void;
  onend!: () => void;
  onerror!: () => void;
  constructor(readonly text: string) {}
}

function browser(t: TestContext) {
  const parts: Part[] = [];
  const words: number[] = [];
  const cancel = t.mock.fn();
  const onSpeechEnd = t.mock.fn();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const speechSynthesis = {
    speaking: false, cancel,
    speak(part: Part) { parts.push(part); },
  };
  const globals = {
    SpeechSynthesisUtterance: Part, window: { speechSynthesis },
    requestAnimationFrame: () => 1, cancelAnimationFrame: t.mock.fn(),
  };
  Object.assign(globalThis, globals);
  t.after(() => { for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key); });
  const controller = new AbortController();
  const options = {
    text: 'Olá mundo. '.repeat(40), signal: controller.signal, voice: null, pitch: 1, rate: 1, volume: 1,
    onSpeechEnd, onSpeechWord: (_: string, i: number) => words.push(i),
  };
  return { options, parts, words, controller, speechSynthesis, onSpeechEnd, cancel };
}

test('estúdio aceita retornos na linha do tempo e descarta eventos depois de parar', async t => {
  const { options, parts, words, controller, speechSynthesis, onSpeechEnd, cancel } = browser(t);
  const done = playSystemVoice({ ...options, mode: 'studio' });
  assert.equal(parts.length, 1);
  const [part] = parts;
  speechSynthesis.speaking = true;
  part.onstart();
  part.onboundary({ name: 'word', charIndex: 4 });
  part.onboundary({ name: 'word', charIndex: 0 });
  controller.abort();
  part.onboundary({ name: 'word', charIndex: 12 });
  part.onend();
  await done;
  assert.deepEqual(words, [1, 0]);
  assert.equal(cancel.mock.callCount(), 1);
  assert.equal(onSpeechEnd.mock.callCount(), 1);
});

test('conversa ignora limites antigos e não repete trechos já ouvidos após falha', async t => {
  const { parts, words, options, onSpeechEnd } = browser(t);
  const done = playSystemVoice({ ...options, mode: 'conversation' });
  assert.equal(parts.length, 2);
  parts[0].onstart();
  parts[0].onboundary({ name: 'word', charIndex: 4 });
  parts[0].onboundary({ name: 'word', charIndex: 0 });
  parts[0].onend();
  assert.equal(onSpeechEnd.mock.callCount(), 0);
  parts[1].onstart();
  parts[1].onerror();
  await assert.rejects(done, InterruptedVoiceError);
  assert.deepEqual(words, [0, 1, parts[0].text.split(' ').length]);
  assert.equal(onSpeechEnd.mock.callCount(), 1);
});

test('sem início em quatro segundos a falha permite tentar outra voz', async t => {
  const { options, parts, onSpeechEnd } = browser(t);
  const done = playSystemVoice({ ...options, mode: 'conversation' });
  t.mock.timers.tick(4000);
  parts[0].onstart();
  await assert.rejects(done, /não iniciou/);
  assert.equal(onSpeechEnd.mock.callCount(), 0);
});

test('cancelar um blob encerra uma vez e impede a continuação da fala', async t => {
  const { controller, options, onSpeechEnd } = browser(t);
  const player = new AIAudioController();
  class Audio {
    onplay?: () => void;
    async play() { this.onplay?.(); }
    pause() {}
  }
  Object.assign(globalThis, { Audio });
  t.after(() => { player.destroy(); Reflect.deleteProperty(globalThis, 'Audio'); });
  const done = playSpeechAudio(player, new Blob(['audio']), { ...options, provider: 'teste' });
  controller.abort();
  assert.equal(await done, undefined);
  assert.equal(onSpeechEnd.mock.callCount(), 1);
  assert.equal(player.isPlaying(), false);
});

test('no Estúdio, um quadro atrasado salta fonemas vencidos sem acumular temporizadores', async t => {
  const { options, parts, speechSynthesis, controller } = browser(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const poses: string[] = [];
  const done = playSystemVoice({
    ...options, mode: 'studio', text: 'aob h',
    onSpeechFrame: (_, pose) => poses.push(pose),
  });
  const [part] = parts;
  speechSynthesis.speaking = true;
  part.onstart();
  part.onboundary({ name: 'word', charIndex: 0 });
  assert.deepEqual(poses, ['AA']);
  // O segundo movimento já terminou quando o relógio atende o primeiro prazo.
  now = 180;
  t.mock.timers.tick(86);
  assert.deepEqual(poses, ['AA', 'MBP']);
  part.onboundary({ name: 'word', charIndex: 4 });
  part.onboundary({ name: 'word', charIndex: 0 });
  now += 86;
  t.mock.timers.tick(86);
  controller.abort();
  t.mock.timers.tick(500);
  await done;
  assert.deepEqual(poses, ['AA', 'MBP', 'REST', 'AA', 'OO']);
});

test('a pausa congela o prazo e retoma o fonema pendente, sem duplicar eventos', async t => {
  const { options, parts, speechSynthesis, words, onSpeechEnd } = browser(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const poses: string[] = [];
  const done = playSystemVoice({
    ...options, mode: 'studio', text: 'aob h',
    onSpeechFrame: (_, pose) => poses.push(pose),
  });
  const [part] = parts;
  speechSynthesis.speaking = true;
  part.onstart();
  part.onboundary({ name: 'word', charIndex: 0 });
  now = 35;
  t.mock.timers.tick(35);
  part.onpause();
  part.onpause();
  now += 15000;
  t.mock.timers.tick(15000);
  part.onboundary({ name: 'word', charIndex: 4 });
  assert.deepEqual(poses, ['AA']);
  assert.equal(onSpeechEnd.mock.callCount(), 0);
  part.onresume();
  part.onresume();
  now += 50;
  t.mock.timers.tick(50);
  assert.deepEqual(poses, ['AA']);
  now++;
  t.mock.timers.tick(1);
  assert.deepEqual(poses, ['AA', 'OO']);
  part.onend();
  part.onresume();
  t.mock.timers.tick(30000);
  await done;
  assert.equal(onSpeechEnd.mock.callCount(), 1);
  assert.deepEqual(words, [0]);
  assert.deepEqual(poses, ['AA', 'OO']);
});
