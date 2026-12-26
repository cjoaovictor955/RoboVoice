import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSearchUpstreamError, searchBraveWeb } from '../server/webSearch';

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
