import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSearchUpstreamError, searchBraveWeb } from '../server/webSearch';

test('limita título, descrição e idade por pontos de código e mantém o primeiro grupo de seis', async (t) => {
  const url = 'https://example.org/';
  const symbols = '📷'.repeat(701);
  const valid = { title: symbols, description: symbols, age: symbols, url };
  const invalid = { ...valid, url: 'data:text/plain,x' };
  const fixture = [valid, invalid, invalid, invalid, invalid, invalid, valid];
  let query = '';
  t.mock.method(globalThis, 'fetch', async (input: URL) => {
    query = input.searchParams.get('q') || '';
    return Response.json({ web: { results: fixture } });
  });
  const results = await searchBraveWeb({ apiKey: 'test', query: '   <a>🌙</a>   x  < y\uD800' });
  assert.equal(query, '🌙 x < y\uFFFD');
  assert.deepEqual(results, [{ title: '📷'.repeat(240), description: '📷'.repeat(700), age: '📷'.repeat(80), url }]);
});

test('não envia uma pesquisa vazia após retirar marcação', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(searchBraveWeb({ apiKey: 'test', query: ' <p></p> ' }), {
    code: 'brave_query_missing', status: 400,
  });
  assert.equal(fetch.mock.callCount(), 0);
});

test('normaliza resultados seguros devolvidos pelo Brave Search', async () => {
  const originalFetch = globalThis.fetch;
  let token = '';
  globalThis.fetch = async (input, init) => {
    token = new Headers(init?.headers).get('X-Subscription-Token') || '';
    assert.match(String(input), /api\.search\.brave\.com/u);
    return new Response(JSON.stringify({
      web: {
        results: [
          { title: '<b>Fonte confiável</b>', url: 'https://example.com/noticia', description: '<p>Resumo atual.</p>' },
          { title: 'URL bloqueada', url: 'javascript:alert(1)', description: 'Não deve aparecer.' },
        ],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const results = await searchBraveWeb({ apiKey: 'brave-example-key', query: 'notícia atual' });
    assert.equal(token, 'brave-example-key');
    assert.deepEqual(results, [{
      title: 'Fonte confiável',
      url: 'https://example.com/noticia',
      description: 'Resumo atual.',
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('classifica chave inválida do Brave para permitir failover seguro', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
  try {
    await assert.rejects(
      searchBraveWeb({ apiKey: 'invalid-example-key', query: 'teste' }),
      (error: unknown) => error instanceof WebSearchUpstreamError
        && error.status === 401
        && error.code === 'brave_invalid_api_key',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('erros de busca preservam códigos e prazo sem expor o corpo do provedor', async (t) => {
  let http = 0;
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: 'credencial privada' }, { status: http, headers: { 'retry-after': '7' } }));
  for (const [upstream, status, code] of [
    [403, 403, 'brave_access_denied'], [429, 429, 'brave_rate_limit'],
    [422, 400, 'brave_search_error'], [503, 502, 'brave_search_error'],
  ] as const) {
    http = upstream;
    await assert.rejects(searchBraveWeb({ apiKey: 'teste', query: 'teste' }), (e: unknown) =>
      e instanceof WebSearchUpstreamError && e.status === status && e.code === code
      && e.retryAfter === (status === 429 ? '7' : undefined) && !e.message.includes('privada'));
  }
});
