import { planProvider, providerText } from './speechRequest';

const BRAVE_SEARCH_ENDPOINT = 'https://api.search.brave.com/res/v1/web/search';
const WEB_SEARCH_TIMEOUT_MS = 20_000;

export interface BraveWebResult {
  title: string;
  url: string;
  description: string;
  age?: string;
}

export class WebSearchUpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'WebSearchUpstreamError';
  }
}

function safeHttpUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2_048) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : '';
  } catch {
    return '';
  }
}

export async function searchBraveWeb(params: {
  apiKey: string;
  query: string;
  signal?: AbortSignal;
}): Promise<BraveWebResult[]> {
  const query = planProvider('query', { query: providerText(params.query) ?? '' });
  if (!query) throw new WebSearchUpstreamError('A consulta de pesquisa está vazia.', 400, 'brave_query_missing');
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(params.signal?.reason);
  if (params.signal?.aborted) abortFromCaller();
  else params.signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), WEB_SEARCH_TIMEOUT_MS);
  try {
    const url = new URL(BRAVE_SEARCH_ENDPOINT);
    url.searchParams.set('q', query);
    url.searchParams.set('count', '6');
    url.searchParams.set('search_lang', 'pt-br');
    url.searchParams.set('safesearch', 'moderate');
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': params.apiKey,
      },
    });
    if (!response.ok) {
      const { status, code, error } = planProvider('search_error', { status: response.status });
      const retry = status === 429 ? response.headers.get('retry-after') || undefined : undefined;
      await response.body?.cancel();
      throw new WebSearchUpstreamError(error, status, code, retry);
    }
    const payload = await response.json() as {
      web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown; age?: unknown }> };
    };
    const results = Array.isArray(payload.web?.results) ? payload.web.results : [];
    return planProvider('results', {
      results: results.slice(0, 6).map((result) => ({
        url: safeHttpUrl(result?.url),
        title: providerText(result?.title),
        description: providerText(result?.description),
        age: providerText(result?.age),
      })),
    });
  } catch (error) {
    if (error instanceof WebSearchUpstreamError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new WebSearchUpstreamError('A pesquisa na Web demorou demais.', 504, 'brave_search_timeout');
    }
    throw new WebSearchUpstreamError('Não foi possível conectar ao Brave Search.', 502, 'brave_search_unreachable');
  } finally {
    clearTimeout(timeout);
    params.signal?.removeEventListener('abort', abortFromCaller);
  }
}
