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

function cleanText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') return '';
  return Array.from(value.replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, maxChars).join('');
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

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const payload = await response.json() as { message?: string; error?: { message?: string } | string };
    if (typeof payload.error === 'string') return payload.error;
    return payload.error?.message || payload.message || '';
  } catch {
    return '';
  }
}

export async function searchBraveWeb(params: {
  apiKey: string;
  query: string;
  signal?: AbortSignal;
}): Promise<BraveWebResult[]> {
  const query = cleanText(params.query, 300);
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
      const detail = await readErrorDetail(response);
      const retryAfter = response.headers.get('retry-after') || undefined;
      if (response.status === 401) {
        throw new WebSearchUpstreamError('A chave do Brave Search é inválida ou foi revogada.', 401, 'brave_invalid_api_key');
      }
      if (response.status === 429) {
        throw new WebSearchUpstreamError('O limite gratuito do Brave Search foi atingido.', 429, 'brave_rate_limit', retryAfter);
      }
      if (response.status === 403) {
        throw new WebSearchUpstreamError('A conta do Brave Search não tem acesso à pesquisa Web.', 403, 'brave_access_denied');
      }
      throw new WebSearchUpstreamError(
        detail || 'O Brave Search não conseguiu concluir a pesquisa.',
        response.status >= 500 ? 502 : 400,
        'brave_search_error',
      );
    }
    const payload = await response.json() as {
      web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown; age?: unknown }> };
    };
    const results = Array.isArray(payload.web?.results) ? payload.web.results : [];
    return results.slice(0, 6).flatMap((result): BraveWebResult[] => {
      const title = cleanText(result.title, 240);
      const urlValue = safeHttpUrl(result.url);
      if (!title || !urlValue) return [];
      const description = cleanText(result.description, 700);
      const age = cleanText(result.age, 80);
      return [{ title, url: urlValue, description, ...(age ? { age } : {}) }];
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
