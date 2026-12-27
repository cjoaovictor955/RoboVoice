import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAIChatReply } from '../server/aiChat';
import { planProvider } from '../server/speechRequest';
import { prepareAIReply } from '../src/utils/aiChat';

test('limita e projeta o histórico antes do WASM e envia as mesmas mensagens no Pages', async (t) => {
  const requests: Array<{ messages: Array<{ content: unknown }> }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ choices: [{ message: { content: 'ok' } }] });
  });
  let extra: unknown = 'campo-privado';
  for (let i = 0; i < 150; i++) extra = [extra];
  const params = {
    provider: 'groq' as const, model: 'qwen/qwen3.8-27b', apiKey: 'chave-ficticia',
    messages: [{ role: 'user', content: 'Pesquisar' }], enableWebSearch: true, enableCamera: false,
    toolHistory: [{
      extra, calls: [
        { id: 'a', name: 'web_search', arguments: { query: 'olá\ud800', extra } },
        null, null, { id: 'b', name: 'web_search' },
      ],
      results: [{ callId: 'a', name: 'web_search', content: '📷\ud800', extra }],
    }],
  };
  let planned = false;
  await generateAIChatReply(params, fields => {
    planned = true;
    assert.doesNotMatch(JSON.stringify(fields), /campo-privado|chave-ficticia/u);
    return planProvider('dialog', fields);
  });
  await generateAIChatReply(params);
  assert.ok(planned);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[0].messages[3]?.content, '📷\uFFFD');
  assert.match(JSON.stringify(requests[0].messages[2]), /olá\uFFFD/u);
});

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

test('processa texto e ferramentas no WASM em paridade com o Pages, mesmo sem histórico', async (t) => {
  const query = '📷'.repeat(301);
  const message = {
    content: [{ text: ' Olá ' }, { type: 'image', content: 'imagem' }, { type: 'text', content: 'CEP! ' }],
    tool_calls: [
      { id: 'fora', function: { name: 'inexistente' } },
      { id: 'id inválido', function: { name: 'web_search', arguments: JSON.stringify({ query, private: 'extra' }) } },
      { id: 'foto', function: { name: 'take_photo', arguments: { facing_mode: 'environment', extra: 'privado' } } },
      { id: 'quarta', function: { name: 'web_search' } },
    ],
  };
  let body = JSON.stringify({ choices: [{ message }], search: true, photo: true });
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  const params = {
    provider: 'groq' as const, model: 'qwen/qwen3.8-27b', apiKey: 'teste',
    messages: [{ role: 'user', content: 'Olá' }], enableWebSearch: true, enableCamera: true,
  };
  const server = await generateAIChatReply(params, { planProvider });
  assert.deepEqual(server, await generateAIChatReply(params));
  assert.equal(server.reply, 'Olá CEP!');
  assert.deepEqual(server.toolCalls, [
    { id: 'tool-call-2', name: 'web_search', arguments: { query: '📷'.repeat(300) } },
    { id: 'foto', name: 'take_photo', arguments: { facing_mode: 'environment' } },
  ]);
  const disabled = { ...params, enableCamera: false, enableWebSearch: false };
  assert.deepEqual((await generateAIChatReply(disabled, { planProvider })).toolCalls, []);
  for (const invalid of ['{', ' '.repeat(2 * 1024 * 1024 + 1025) + body]) {
    body = invalid;
    await assert.rejects(generateAIChatReply(params, { planProvider }), { status: 502, code: 'groq_invalid_response' });
  }
  body = '{}';
  await assert.rejects(generateAIChatReply(params, { planProvider }), { status: 502, code: 'groq_empty_reply' });
});

test('classifica erros de chave sem revelar as mensagens do provedor', async (t) => {
  const params = {
    provider: 'groq' as const, model: 'qwen/qwen3.8-27b', apiKey: 'teste',
    messages: [{ role: 'user', content: 'Olá' }], enableWebSearch: false, enableCamera: false,
  };
  let detail = 'Invalid API key: privada';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: detail }, { status: 400 }));
  await assert.rejects(generateAIChatReply(params, { planProvider }), { status: 401, code: 'groq_invalid_api_key' });
  detail = 'outra mensagem privada';
  await assert.rejects(generateAIChatReply(params, { planProvider }), (e: unknown) =>
    e instanceof Error && !e.message.includes('privada') && 'code' in e && e.code === 'groq_invalid_request');
});
