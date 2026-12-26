import assert from 'node:assert/strict';
import test from 'node:test';
import { GROQ_ARABIC_MODEL, GROQ_ENGLISH_MODEL } from '../src/utils/groqConfig';
import {
  synthesizeElevenLabsAudio,
  synthesizeGroqAudio,
  synthesizeOpenAIAudio,
  synthesizeAzureAudio,
  listElevenLabsVoices,
} from '../src/utils/ttsService';

test('envia a síntese ao servidor sem expor a chave em cabeçalhos', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  globalThis.fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
  };

  try {
    const audio = await synthesizeGroqAudio({
      apiKey: 'gsk_example',
      model: GROQ_ENGLISH_MODEL,
      voice: 'autumn',
      input: 'Hello world',
    });
    const body = JSON.parse(String(capturedInit?.body));
    const headers = capturedInit?.headers as Record<string, string>;

    assert.equal(capturedUrl, '/api/tts/groq');
    assert.equal(headers.Authorization, undefined);
    assert.equal(body.apiKey, 'gsk_example');
    assert.equal(audio.size, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejeita uma voz incompatível antes de chamar o servidor', async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    throw new Error('não deveria ser chamada');
  };

  try {
    await assert.rejects(
      synthesizeGroqAudio({ model: GROQ_ARABIC_MODEL, voice: 'autumn', input: 'مرحبا' }),
      /não pertence ao idioma/,
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('propaga a mensagem de erro tratada pelo servidor', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    JSON.stringify({ error: 'A chave da API do Groq é inválida ou foi revogada.' }),
    { status: 401, headers: { 'Content-Type': 'application/json' } },
  );

  try {
    await assert.rejects(
      synthesizeGroqAudio({ apiKey: 'inválida', model: GROQ_ENGLISH_MODEL, voice: 'autumn', input: 'Hello' }),
      /chave da API do Groq é inválida/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('não envia a chave da OpenAI diretamente quando o servidor local falha', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = async (input) => {
    requestedUrls.push(String(input));
    throw new TypeError('Failed to fetch');
  };

  try {
    await assert.rejects(
      synthesizeOpenAIAudio({ apiKey: 'sk_teste', input: 'Olá' }),
      /servidor local de voz não está acessível/,
    );
    assert.deepEqual(requestedUrls, ['/api/tts/openai']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('não envia a chave da ElevenLabs diretamente quando o proxy recusa a solicitação', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = async (input) => {
    requestedUrls.push(String(input));
    return new Response(JSON.stringify({ error: 'A chave é inválida.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await assert.rejects(
      synthesizeElevenLabsAudio({ apiKey: 'eleven_teste', text: 'Olá' }),
      /chave é inválida/,
    );
    assert.deepEqual(requestedUrls, ['/api/tts/elevenlabs']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('permite usar a chave segura do servidor com OpenAI e ElevenLabs', async () => {
  const originalFetch = globalThis.fetch;
  const bodies: Array<Record<string, unknown>> = [];
  globalThis.fetch = async (_input, init) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };

  try {
    await synthesizeOpenAIAudio({ input: 'Olá' });
    await synthesizeElevenLabsAudio({ text: 'Olá', modelId: 'eleven_flash_v2_5' });
    assert.equal('apiKey' in bodies[0], false);
    assert.equal('apiKey' in bodies[1], false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('envia Azure Speech ao proxy local com região e voz brasileiras validadas', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};
  globalThis.fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };

  try {
    await synthesizeAzureAudio({
      apiKey: 'azure_teste',
      region: 'BrazilSouth',
      voice: 'pt-BR-FranciscaNeural',
      input: 'Olá, Brasil!',
    });
    assert.equal(capturedUrl, '/api/tts/azure');
    assert.equal(capturedBody.region, 'brazilsouth');
    assert.equal(capturedBody.voice, 'pt-BR-FranciscaNeural');
    assert.equal(capturedBody.apiKey, 'azure_teste');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('consulta dinamicamente as vozes atuais da conta ElevenLabs pelo proxy', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = '';
  globalThis.fetch = async (_input, init) => {
    capturedBody = String(init?.body);
    return new Response(JSON.stringify({
      voices: [{ id: 'voz_atual_123', name: 'Voz atual', category: 'premade', gender: 'female', accent: 'brasileiro' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const voices = await listElevenLabsVoices('eleven_teste');
    assert.equal(JSON.parse(capturedBody).apiKey, 'eleven_teste');
    assert.equal(voices[0].id, 'voz_atual_123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
