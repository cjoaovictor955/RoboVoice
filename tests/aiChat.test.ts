import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAIChatReply } from '../server/aiChat';
import { prepareAIReply } from '../src/utils/aiChat';

test('envia prompt, conhecimento e ferramentas para a Cerebras', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};
  globalThis.fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: null,
          tool_calls: [{
            id: 'search-1',
            type: 'function',
            function: { name: 'web_search', arguments: '{"query":"notícias de IA"}' },
          }],
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const result = await generateAIChatReply({
      provider: 'cerebras',
      apiKey: 'csk-example-key',
      model: 'gpt-oss-120b',
      messages: [{ role: 'user', content: 'Pesquise notícias de IA.' }],
      systemPrompt: 'Você é a Nina.',
      knowledge: 'A empresa se chama RoboVoice.',
      enableWebSearch: true,
      enableCamera: true,
    });
    const messages = capturedBody.messages as Array<{ role: string; content: string }>;
    const tools = capturedBody.tools as Array<{ function: { name: string } }>;

    assert.equal(capturedUrl, 'https://api.cerebras.ai/v1/chat/completions');
    assert.match(messages[0]?.content || '', /Você é a Nina/u);
    assert.match(messages[0]?.content || '', /RoboVoice/u);
    assert.deepEqual(tools.map((tool) => tool.function.name), ['web_search', 'take_photo']);
    assert.deepEqual(result.toolCalls, [{ id: 'search-1', name: 'web_search', arguments: { query: 'notícias de IA' } }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('devolve a foto ao modelo Gemini como entrada multimodal após a chamada', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody: Record<string, unknown> = {};
  globalThis.fetch = async (_input, init) => {
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'A foto foi capturada e mostra um ambiente iluminado.' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const result = await generateAIChatReply({
      provider: 'gemini',
      apiKey: 'AIza-example-key-long',
      model: 'gemini-3.5-flash-lite',
      messages: [{ role: 'user', content: 'Tire uma foto e diga o que vê.' }],
      enableWebSearch: false,
      enableCamera: true,
      toolHistory: [{
        calls: [{ id: 'photo-1', name: 'take_photo', arguments: { facing_mode: 'user' } }],
        results: [{
          callId: 'photo-1',
          name: 'take_photo',
          content: 'Foto capturada com sucesso.',
          imageDataUrl: 'data:image/jpeg;base64,/9j/2Q==',
        }],
      }],
    });
    const messages = capturedBody.messages as Array<Record<string, unknown>>;
    const imageMessage = messages.find((message) => Array.isArray(message.content));
    assert.ok(imageMessage);
    assert.equal(result.reply, 'A foto foi capturada e mostra um ambiente iluminado.');
    assert.equal(messages.some((message) => message.role === 'tool' && message.tool_call_id === 'photo-1'), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('o cliente descarta chamadas de ferramenta desconhecidas antes da interface', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    reply: '',
    model: 'openrouter/free',
    provider: 'openrouter',
    toolCalls: [
      { id: 'unsafe-1', name: 'open_camera_anyway', arguments: {} },
      { id: 'search-1', name: 'web_search', arguments: { query: 'RoboVoice' } },
      { id: '', name: 'take_photo', arguments: { facing_mode: 'user' } },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  try {
    const requestReply = prepareAIReply({
      provider: 'openrouter',
      model: 'openrouter/free',
      messages: [{ role: 'user', content: 'Pesquise RoboVoice.' }],
      systemPrompt: 'Responda em português.',
      knowledge: '',
      enableWebSearch: true,
      enableCamera: true,
    });
    const result = await requestReply();
    assert.deepEqual(result.toolCalls, [{
      id: 'search-1',
      name: 'web_search',
      arguments: { query: 'RoboVoice' },
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('usa visão e parâmetros de diálogo para o Qwen 3.8 na rota multi-nuvem', async (context) => {
  let captured: Record<string, unknown> | undefined;
  context.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    captured = JSON.parse(String(init?.body));
    return Response.json({ choices: [{ message: { content: 'Vejo um ambiente iluminado.' } }] });
  });
  await generateAIChatReply({
    provider: 'groq',
    model: 'qwen/qwen3.8-27b',
    apiKey: 'chave-ficticia',
    messages: [{ role: 'user', content: 'Tire uma foto e diga o que vê.' }],
    enableWebSearch: false,
    enableCamera: true,
    toolHistory: [{
      calls: [{ id: 'foto', name: 'take_photo', arguments: {} }],
      results: [{
        callId: 'foto', name: 'take_photo', content: 'Foto capturada.',
        imageDataUrl: 'data:image/jpeg;base64,/9j/2Q==',
      }],
    }],
  });
  assert.equal(captured?.model, 'qwen/qwen3.8-27b');
  assert.equal(captured?.reasoning_effort, 'none');
  assert.ok((captured?.messages as Array<{ content: unknown }>).some(({ content }) => Array.isArray(content)));
});

test('no mesmo turno, só a primeira rodada tenta a credencial revogada', async (context) => {
  const calls: Array<{ apiKey: string; toolHistory: unknown[] }> = [];
  context.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as typeof calls[number];
    calls.push(body);
    if (body.apiKey === 'revogada') return Response.json({ error: 'Chave inválida' }, { status: 401 });
    return Response.json({ reply: 'Concluído.' });
  });
  const requestReply = prepareAIReply({
    provider: 'cerebras',
    credentials: ['revogada', 'válida'].map((apiKey) => ({ id: apiKey, apiKey, label: apiKey })),
    messages: [{ role: 'user', content: 'Pesquise sobre áudio.' }],
    systemPrompt: 'Responda em português.',
    knowledge: '',
    enableWebSearch: true,
    enableCamera: false,
  });

  await requestReply();
  const results = [{
    calls: [{ id: 'search-1', name: 'web_search' as const, arguments: { query: 'áudio' } }],
    results: [{ callId: 'search-1', name: 'web_search' as const, content: 'Uma fonte.' }],
  }];
  await requestReply(results);
  assert.deepEqual(calls.map(({ apiKey }) => apiKey), ['revogada', 'válida', 'válida']);
  assert.deepEqual(calls[2].toolHistory, results);
});

test('preserva o Retry-After sem tentar outra chave quando o provedor retorna 429', async (context) => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Limite atingido.' }, {
    status: 429,
    headers: { 'retry-after': '12' },
  }));
  const requestReply = prepareAIReply({
    provider: 'groq',
    credentials: ['ativa', 'reserva'].map((apiKey) => ({ id: apiKey, apiKey, label: apiKey })),
    messages: [{ role: 'user', content: 'Oi.' }],
    systemPrompt: '',
    knowledge: '',
    enableWebSearch: false,
    enableCamera: false,
  });
  await assert.rejects(requestReply(), /12 segundos/u);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('rejeita a entrada inválida no servidor antes de chamar o provedor', async (context) => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(generateAIChatReply({
    provider: 'cerebras',
    apiKey: 'teste',
    model: 'gpt-oss-120b',
    messages: [{ role: 'assistant', content: 'Conversa sem pergunta.' }],
    enableCamera: false,
    enableWebSearch: false,
  }), { status: 400, code: 'ai_chat_message_missing' });
  assert.equal(fetchMock.mock.callCount(), 0);
});
