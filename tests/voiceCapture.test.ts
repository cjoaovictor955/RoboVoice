import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { VoiceCapture, type CaptureStage } from '../src/utils/voiceCapture';
import type { BrowserSpeechRecognition } from '../src/utils/tabletVoice';

class Recognition implements BrowserSpeechRecognition {
  static current: Recognition;
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onstart: BrowserSpeechRecognition['onstart'] = null;
  onresult: BrowserSpeechRecognition['onresult'] = null;
  onend: BrowserSpeechRecognition['onend'] = null;
  onerror: BrowserSpeechRecognition['onerror'] = null;
  stops = 0;
  aborts = 0;
  start() { Recognition.current = this; }
  stop() { this.stops++; }
  abort() { this.aborts++; }
  result(transcript: string, isFinal = true) {
    this.onresult?.(Object.assign(new Event('result'), {
      resultIndex: 0,
      results: [{ 0: { transcript }, length: 1, isFinal }],
    }));
  }
  error(error: string) {
    this.onerror?.(Object.assign(new Event('error'), { error }));
  }
}

function captureTurn(t: TestContext, manual = true, record = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stages: CaptureStage[] = [];
  const results: Array<string | Blob> = [];
  const errors: string[] = [];
  const silent = t.mock.fn();
  const turn = new VoiceCapture({
    manual,
    recognition: record ? undefined : Recognition,
    onStage: (stage) => stages.push(stage),
    onResult: (input) => results.push(input),
    onError: (message) => errors.push(message),
    onSilence: silent,
    onLevel: () => undefined,
  });
  t.after(() => turn.cancel());
  turn.start();
  return { turn, stages, results, errors, silent, mic: Recognition.current };
}

test('por toque aguarda confirmação mesmo se o navegador encerrar a fala por conta própria', (t) => {
  const { turn, mic, stages, results } = captureTurn(t);
  assert.equal(mic.continuous, true);
  assert.equal(mic.lang, 'pt-BR');
  mic.onstart?.();
  mic.result('Oi, Aura.');
  mic.onend?.();
  assert.deepEqual(stages, ['acquiring', 'listening', 'ready']);
  t.mock.timers.tick(60_000);
  assert.equal(results.length, 0);
  turn.send();
  turn.send();
  assert.deepEqual(results, ['Oi, Aura.']);
});

test('no segundo toque aceita a frase revisada até onend e só responde uma vez', (t) => {
  const { turn, mic, stages, results } = captureTurn(t);
  mic.onstart?.();
  mic.result('Como funciona', false);
  turn.send();
  turn.send();
  assert.equal(mic.stops, 1);
  assert.equal(stages.at(-1), 'transcribing');
  assert.equal(results.length, 0);
  mic.result('Como funciona o robô?');
  mic.onend?.();
  t.mock.timers.tick(4_000);
  assert.deepEqual(results, ['Como funciona o robô?']);
});

test('chegar a 35 segundos sem onend fecha o microfone e preserva a fala para descarte', (t) => {
  const { turn, mic, stages, results } = captureTurn(t);
  mic.onstart?.();
  mic.result('Ainda estou falando.');
  t.mock.timers.tick(35_000);
  assert.equal(mic.stops, 1);
  t.mock.timers.tick(3_000);
  assert.equal(mic.aborts, 1);
  assert.equal(stages.at(-1), 'ready');
  turn.cancel();
  turn.send();
  assert.deepEqual(results, []);
});

test('modo contínuo faz uma única entrega e não envia silêncio', (t) => {
  const { mic, results, silent } = captureTurn(t, false);
  assert.equal(mic.continuous, false);
  mic.onstart?.();
  mic.result('Bom dia!');
  const end = mic.onend;
  end?.();
  end?.();
  assert.deepEqual(results, ['Bom dia!']);
  assert.equal(silent.mock.callCount(), 0);
});

test('silêncio seguido de onend não agenda a escuta duas vezes', (t) => {
  const { mic, results, silent } = captureTurn(t, false);
  mic.onstart?.();
  const end = mic.onend;
  mic.error('no-speech');
  end?.();
  assert.equal(silent.mock.callCount(), 1);
  assert.equal(results.length, 0);
});

test('permissão negada não tenta abrir novamente nem envia resultados atrasados', (t) => {
  const { mic, results, errors, silent } = captureTurn(t, false);
  const end = mic.onend;
  mic.error('not-allowed');
  end?.();
  t.mock.timers.tick(60_000);
  assert.match(errors[0], /permissões/u);
  assert.equal(errors.length, 1);
  assert.equal(silent.mock.callCount(), 0);
  assert.equal(results.length, 0);
});

test('serviço de reconhecimento que não inicia tem tempo limite e pode ser cancelado', (t) => {
  const { mic, results, errors } = captureTurn(t);
  t.mock.timers.tick(20_000);
  assert.equal(mic.aborts, 1);
  assert.equal(errors.length, 1);
  mic.onstart?.();
  mic.result('Olá');
  mic.onend?.();
  assert.equal(results.length, 0);
});

class Recorder {
  static current: Recorder;
  mimeType = 'audio/webm';
  state = 'inactive';
  onstop: (() => void) | null = null;
  ondataavailable: ((data: { data: Blob }) => void) | null = null;
  start() {
    Recorder.current = this;
    this.state = 'recording';
  }
  stop() { this.state = 'inactive'; }
  add(text: string) { this.ondataavailable?.({ data: new Blob([text]) }); }
}

function withMedia(t: TestContext, wait?: Promise<void>) {
  const track = { stop: t.mock.fn(), onended: null as (() => void) | null };
  const mediaDevices = {
    getUserMedia: async () => {
      await wait;
      return { getTracks: () => [track] };
    },
  };
  const navigatorProperty = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices }, configurable: true });
  Object.assign(globalThis, { MediaRecorder: Recorder });
  t.after(() => {
    if (navigatorProperty) Object.defineProperty(globalThis, 'navigator', navigatorProperty);
    else Reflect.deleteProperty(globalThis, 'navigator');
    Reflect.deleteProperty(globalThis, 'MediaRecorder');
  });
  return track;
}

const flushTasks = () => new Promise<void>((resolve) => setImmediate(resolve));

test('Groq por toque inclui o último bloco do gravador depois do segundo toque', async (t) => {
  const track = withMedia(t);
  const { turn, results, stages } = captureTurn(t, true, true);
  await flushTasks();
  const recorder = Recorder.current;
  recorder.add('Olá, ');
  t.mock.timers.tick(15_000);
  assert.equal(stages.at(-1), 'listening');
  turn.send();
  assert.equal(results.length, 0);
  recorder.add('Aura!');
  recorder.onstop?.();
  assert.equal(track.stop.mock.callCount(), 1);
  assert.equal(results.length, 1);
  const result = results[0];
  assert.ok(result instanceof Blob);
  assert.equal(result.type, 'audio/webm');
  assert.equal(await result.text(), 'Olá, Aura!');
});

test('Groq retém a gravação longa localmente até Enviar e libera o dispositivo', async (t) => {
  const track = withMedia(t);
  const { turn, results, stages } = captureTurn(t, true, true);
  await flushTasks();
  t.mock.timers.tick(35_000);
  Recorder.current.add('Fala longa');
  Recorder.current.onstop?.();
  assert.equal(track.stop.mock.callCount(), 1);
  assert.equal(stages.at(-1), 'ready');
  assert.equal(results.length, 0);
  turn.send();
  assert.equal(results.length, 1);
});

test('microfone desconectado descarta o áudio incompleto', async (t) => {
  const track = withMedia(t);
  const { results, errors } = captureTurn(t, true, true);
  await flushTasks();
  Recorder.current.add('Incompleto');
  track.onended?.();
  Recorder.current.onstop?.();
  assert.match(errors[0], /desconectado/u);
  assert.equal(track.stop.mock.callCount(), 1);
  assert.equal(results.length, 0);
});

test('permissão tardia depois de cancelar fecha o microfone sem iniciar a captura', async (t) => {
  let grant!: () => void;
  const track = withMedia(t, new Promise<void>((resolve) => { grant = resolve; }));
  const { turn, results, stages } = captureTurn(t, true, true);
  turn.cancel();
  grant();
  await flushTasks();
  assert.equal(track.stop.mock.callCount(), 1);
  assert.deepEqual(stages, ['acquiring']);
  assert.equal(results.length, 0);
});

test('gravador sem retorno após stop libera o dispositivo e informa a falha', async (t) => {
  const track = withMedia(t);
  const { turn, results, errors } = captureTurn(t, true, true);
  await flushTasks();
  turn.send();
  t.mock.timers.tick(3_000);
  assert.match(errors[0], /não terminou/u);
  assert.equal(track.stop.mock.callCount(), 1);
  assert.equal(results.length, 0);
});
