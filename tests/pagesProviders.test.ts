import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { prepareAIReply, searchWebWithBrave } from '../src/utils/aiChat';
import { requestGroqVoiceReply, transcribeGroqVoice } from '../src/utils/groqVoiceChat';
import { GROQ_TRANSCRIPTION_MODEL } from '../src/utils/groqChatConfig';
import {
  getGroqServerStatus, listElevenLabsVoices, synthesizeAzureAudio, synthesizeElevenLabsAudio,
  synthesizeGroqAudio, synthesizeOpenAIAudio, testGroqConnection,
} from '../src/utils/ttsService';

const credential = { id: 'a', label: 'Teste', apiKey: 'test-fixture-only' };
const messages = [{ role: 'user' as const, content: 'Olá!' }];
const chat = {
  provider: 'groq' as const,
  credentials: [credential],
  messages,
  knowledge: '',
  systemPrompt: '',
  enableCamera: false,
  enableWebSearch: false,
};
const audio = new Blob(['áudio sintético'], { type: 'audio/webm' });
const completion = () => Response.json({ choices: [{ message: { content: 'Resposta.' } }] });

function setup(t: TestContext, mock: typeof fetch, hostname = 'cjoaovictor955.github.io') {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { hostname } } });
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  t.mock.method(globalThis, 'fetch', mock);
}

test('Pages envia cada conversa apenas ao endpoint HTTPS do provedor escolhido', async (t) => {
  const calls: Array<{ url: string; auth: string | null; body: string }> = [];
  setup(t, async (url, init) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body: String(init?.body) });
    return completion();
  });
  const hosts = {
    groq: 'api.groq.com',
    cerebras: 'api.cerebras.ai',
    gemini: 'generativelanguage.googleapis.com',
    openrouter: 'openrouter.ai',
  };
  for (const provider of ['groq', 'cerebras', 'gemini', 'openrouter'] as const) {
    const result = await prepareAIReply({ ...chat, provider })();
    assert.equal(result.reply, 'Resposta.');
    const call = calls.pop();
    assert.ok(call);
    const url = new URL(call.url);
    assert.equal(url.origin, 'https://' + hosts[provider]);
    assert.ok(!call.url.includes(credential.apiKey) && !call.body.includes(credential.apiKey));
    assert.equal(call.auth, 'Bearer ' + credential.apiKey);
  }
  assert.equal(calls.length, 0);
});

test('Pages transcreve Blob em português, valida modelos e responde via Groq sem enviar a chave no formulário', async (t) => {
  const calls: string[] = [];
  let form: FormData | undefined;
  setup(t, async (url, init) => {
    calls.push(String(url));
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + credential.apiKey);
    if (init?.body instanceof FormData) {
      form = init.body;
      return Response.json({ text: '  Olá! ' });
    }
    if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'modelo' }] });
    return completion();
  });
  assert.equal(await transcribeGroqVoice({ audio, credentials: [credential] }), 'Olá!');
  assert.ok(form);
  assert.equal(form.get('language'), 'pt');
  assert.equal(form.get('model'), GROQ_TRANSCRIPTION_MODEL);
  assert.ok(form.get('file') instanceof Blob);
  assert.equal(form.has('apiKey'), false);
  assert.deepEqual((await testGroqConnection({ apiKey: credential.apiKey })).availableModels, ['modelo']);
  assert.equal((await requestGroqVoiceReply({ messages, credentials: [credential] })).reply, 'Resposta.');
  assert.deepEqual(calls, [
    'https://api.groq.com/openai/v1/audio/transcriptions',
    'https://api.groq.com/openai/v1/models',
    'https://api.groq.com/openai/v1/chat/completions',
  ]);
});

test('Pages bloqueia rotas de servidor e ausência de chave antes de enviar dados', async (t) => {
  let calls = 0;
  setup(t, async () => { calls++; return completion(); });
  const options = { input: 'Olá', text: 'Olá', apiKey: credential.apiKey };
  assert.deepEqual(await getGroqServerStatus(), { hasServerApiKey: false });
  await assert.rejects(prepareAIReply({ ...chat, credentials: [] })(), /chave/iu);
  await assert.rejects(transcribeGroqVoice({ audio }), /chave/iu);
  await assert.rejects(testGroqConnection(), /chave/iu);
  await assert.rejects(searchWebWithBrave({ query: 'Teste', credentials: [credential] }), /Windows/u);
  await assert.rejects(listElevenLabsVoices(credential.apiKey), /Windows/u);
  for (const speak of [synthesizeGroqAudio, synthesizeOpenAIAudio, synthesizeAzureAudio, synthesizeElevenLabsAudio]) {
    await assert.rejects(speak(options), /Voz do sistema.*Windows/u);
  }
  assert.equal(calls, 0);
});

test('Pages preserva o tratamento de chave inválida, oculta erros brutos e não repete 429 nem 5xx', async (t) => {
  const statuses = [401, 200, 429, 503, 400];
  setup(t, async () => {
    const status = statuses.shift();
    if (status === 200) return completion();
    return Response.json({ error: { message: credential.apiKey } }, { status });
  });
  const credentials = [credential, { ...credential, id: 'b', apiKey: 'second-fixture-only' }];
  const reply = prepareAIReply({ ...chat, credentials });
  assert.equal((await reply()).reply, 'Resposta.');
  for (const status of [429, 502, 400]) {
    await assert.rejects(prepareAIReply({ ...chat, credentials })(), (error) =>
      error instanceof Error && 'status' in error && error.status === status && !error.message.includes(credential.apiKey));
  }
  assert.deepEqual(statuses, []);
});

test('Pages cancela uma requisição sem interromper outra simultânea', async (t) => {
  const controller = new AbortController();
  let calls = 0;
  setup(t, async (_url, init) => {
    calls++;
    if (calls === 1) {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        controller.abort();
      });
    }
    return completion();
  });
  const cancelled = prepareAIReply({ ...chat, signal: controller.signal })();
  const active = prepareAIReply(chat)();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal((await active).reply, 'Resposta.');
  await assert.rejects(transcribeGroqVoice({ audio, credentials: [credential], signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls, 2);
});

test('Pages em um fork trata atraso e falha de conexão sem recorrer a rotas do GitHub', async (t) => {
  const hosts: string[] = [];
  setup(t, async (url) => {
    hosts.push(new URL(String(url)).hostname);
    if (hosts.length === 1) throw new DOMException('Timeout', 'AbortError');
    throw new TypeError('Failed to fetch');
  }, 'fork.github.io.');
  await assert.rejects(prepareAIReply(chat)(), { status: 504 });
  await assert.rejects(transcribeGroqVoice({ audio, credentials: [credential] }), /Windows/u);
  assert.deepEqual(hosts, ['api.groq.com', 'api.groq.com']);
});

test('Express continua recebendo as mesmas rotas relativas de conversa, síntese e transcrição', async (t) => {
  const paths: string[] = [];
  setup(t, async (path) => {
    paths.push(String(path));
    return Response.json({ reply: 'Resposta.', text: 'Olá!', results: [] });
  }, '127.0.0.1');
  await prepareAIReply(chat)();
  await requestGroqVoiceReply({ messages });
  await transcribeGroqVoice({ audio });
  await searchWebWithBrave({ query: 'Teste' });
  await synthesizeOpenAIAudio({ input: 'Olá' });
  assert.deepEqual(paths, [
    '/api/ai/respond', '/api/voice-chat/groq/respond', '/api/voice-chat/groq/transcribe',
    '/api/tools/web-search', '/api/tts/openai',
  ]);
});
