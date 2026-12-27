import { getGroqModelTermsUrl } from '../src/utils/groqConfig';

export const GROQ_API_BASE_URL = 'https://api.groq.com/openai/v1';
const GROQ_REQUEST_TIMEOUT_MS = 45_000;
const GROQ_VOICE_CHAT_TIMEOUT_MS = 60_000;

export class GroqUpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly retryAfter?: string,
    public readonly actionUrl?: string,
  ) {
    super(message);
    this.name = 'GroqUpstreamError';
  }
}

export async function requestWithTimeout<T>(
  url: string,
  init: RequestInit,
  consume: (response: Response) => Promise<T>,
  voice?: 'transcrição' | 'resposta',
): Promise<T> {
  const controller = new AbortController();
  const callerSignal = init.signal;
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), voice ? GROQ_VOICE_CHAT_TIMEOUT_MS : GROQ_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return await consume(response);
  } catch (error) {
    if (error instanceof GroqUpstreamError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      if (voice) throw new GroqUpstreamError(`O Groq demorou demais para concluir a ${voice}.`, 504, 'groq_voice_chat_timeout');
      throw new GroqUpstreamError('O Groq demorou demais para responder. Tente novamente.', 504, 'groq_timeout');
    }
    if (voice) throw new GroqUpstreamError(`Não foi possível conectar ao serviço de ${voice} do Groq.`, 502, 'groq_voice_chat_unreachable');
    throw new GroqUpstreamError('Não foi possível conectar ao Groq. Verifique sua conexão e tente novamente.', 502, 'groq_unreachable');
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

async function extractUpstreamMessage(response: Response): Promise<string> {
  const raw = await response.text();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    return parsed?.error?.message || parsed?.message || '';
  } catch {
    return raw.slice(0, 300);
  }
}

export interface FriendlyGroqError {
  message: string;
  code: string;
  actionUrl?: string;
}

export function classifyGroqError(status: number, detail: string, modelId?: string): FriendlyGroqError {
  if (/requires terms acceptance|accept the terms|terms acceptance/i.test(detail)) {
    return {
      message: 'Este modelo exige que o administrador da organização aceite os termos no Groq. Clique em "Aceitar termos deste modelo" no painel e tente novamente.',
      code: 'groq_terms_required',
      actionUrl: modelId ? getGroqModelTermsUrl(modelId) : 'https://console.groq.com/playground',
    };
  }
  if (/blocked at the organization level/i.test(detail)) {
    return {
      message: 'Este modelo está bloqueado nas permissões da organização Groq. Peça ao proprietário da organização para liberá-lo.',
      code: 'groq_model_blocked_org',
      actionUrl: 'https://console.groq.com/settings/limits',
    };
  }
  if (/blocked at the project level/i.test(detail)) {
    return {
      message: 'Este modelo está bloqueado nas permissões do projeto Groq. Peça ao administrador do projeto para liberá-lo.',
      code: 'groq_model_blocked_project',
      actionUrl: 'https://console.groq.com/settings/project/limits',
    };
  }
  if (status === 400 || status === 422) {
    return { message: detail || 'O Groq recusou os parâmetros de voz enviados.', code: 'groq_invalid_request' };
  }
  if (status === 401) return { message: 'A chave da API do Groq é inválida ou foi revogada.', code: 'groq_invalid_api_key' };
  if (status === 403) return { message: 'Esta chave não tem acesso ao modelo de voz selecionado no Groq.', code: 'groq_model_forbidden' };
  if (status === 404) return { message: 'O modelo de voz selecionado não está disponível no Groq.', code: 'groq_model_not_found' };
  if (status === 429) return { message: 'O limite de uso do Groq foi atingido. Aguarde o período indicado e tente novamente.', code: 'groq_rate_limit' };
  if (status >= 500) return { message: 'O serviço de voz do Groq está temporariamente indisponível.', code: 'groq_upstream_unavailable' };
  return { message: detail || `O Groq recusou a solicitação com o código ${status}.`, code: 'groq_api_error' };
}

export async function assertSuccessfulResponse(response: Response, modelId?: string): Promise<void> {
  if (response.ok) return;
  const detail = await extractUpstreamMessage(response);
  const friendlyError = classifyGroqError(response.status, detail, modelId);
  throw new GroqUpstreamError(
    friendlyError.message,
    response.status,
    friendlyError.code,
    response.headers.get('retry-after') || undefined,
    friendlyError.actionUrl,
  );
}

export async function validateGroqAccess(apiKey: string, signal?: AbortSignal): Promise<string[]> {
  const payload = await requestWithTimeout(`${GROQ_API_BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  }, async (response) => {
    await assertSuccessfulResponse(response);
    try {
      return await response.json() as { data?: Array<{ id?: string }> };
    } catch {
      throw new GroqUpstreamError('O Groq devolveu uma lista de modelos inválida.', 502, 'groq_invalid_models_response');
    }
  });
  return Array.isArray(payload.data)
    ? payload.data.map((model) => model.id).filter((id): id is string => Boolean(id))
    : [];
}
