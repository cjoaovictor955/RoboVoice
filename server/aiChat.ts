import definitions from './tools.json' with { type: 'json' };
import {
  AIProviderId,
  AIToolCall,
  AIToolName,
  buildAssistantSystemPrompt,
  getAIModel,
  getAIProvider,
  normalizeAIChatMessages,
  truncateUnicode,
} from '../src/utils/aiProviders';
import { GROQ_QWEN_CHAT_MODEL } from '../src/utils/groqChatConfig';
import { providerText } from '../src/utils/unicodeText';

const validCallId = /^[A-Za-z0-9_.:-]{1,160}$/u;
const AI_CHAT_TIMEOUT_MS = 70_000;
const MAX_TOOL_RESULT_CHARS = 12_000;
const MAX_IMAGE_DATA_URL_CHARS = 1_100_000;

const PROVIDER_ENDPOINTS: Record<AIProviderId, string> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
};

interface ToolContext {
  rounds: ReturnType<typeof projectHistory>;
  search: boolean;
  photo: boolean;
  vision: boolean;
}
type ToolPlanner = (fields: ToolContext) => Record<string, unknown>[];

export class AIChatUpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'AIChatUpstreamError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function readProviderError(response: Response): Promise<string> {
  const raw = await response.text();
  if (!raw) return '';
  try {
    const payload = JSON.parse(raw) as {
      error?: string | { message?: string; status?: string };
      message?: string;
    };
    if (typeof payload.error === 'string') return payload.error;
    return payload.error?.message || payload.error?.status || payload.message || '';
  } catch {
    return raw.slice(0, 500);
  }
}

function providerError(
  providerId: AIProviderId,
  status: number,
  detail: string,
  retryAfter?: string,
): AIChatUpstreamError {
  const provider = getAIProvider(providerId);
  const invalidKey = status === 401
    || (status === 400 && /api.?key.+(invalid|not valid)|invalid.+api.?key/iu.test(detail));
  if (invalidKey) {
    return new AIChatUpstreamError(
      `A chave da ${provider.shortName} é inválida ou foi revogada.`,
      401,
      `${providerId}_invalid_api_key`,
    );
  }
  if (status === 429) {
    return new AIChatUpstreamError(
      `O limite gratuito da ${provider.shortName} foi atingido. Aguarde antes de tentar novamente.`,
      429,
      `${providerId}_rate_limit`,
      retryAfter,
    );
  }
  if (status === 403) {
    return new AIChatUpstreamError(
      `Esta conta da ${provider.shortName} não tem acesso ao modelo selecionado.`,
      403,
      `${providerId}_access_denied`,
    );
  }
  if (status === 404) {
    return new AIChatUpstreamError(
      `O modelo selecionado não está disponível na ${provider.shortName}.`,
      404,
      `${providerId}_model_unavailable`,
    );
  }
  if (status === 400 || status === 422) {
    return new AIChatUpstreamError(
      detail || `A ${provider.shortName} recusou a solicitação enviada.`,
      status,
      `${providerId}_invalid_request`,
    );
  }
  if (status >= 500) {
    return new AIChatUpstreamError(
      `A ${provider.shortName} está temporariamente indisponível.`,
      502,
      `${providerId}_unavailable`,
    );
  }
  return new AIChatUpstreamError(
    detail || `A ${provider.shortName} não conseguiu concluir a resposta.`,
    status,
    `${providerId}_chat_error`,
  );
}

function extractTextContent(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (!Array.isArray(value)) return '';
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    if (typeof item.text === 'string') return [item.text];
    if (item.type === 'text' && typeof item.content === 'string') return [item.content];
    return [];
  }).join('').trim();
}

function safeToolArguments(name: AIToolName, value: unknown): Record<string, unknown> {
  if (!isRecord(value)) return {};
  if (name === 'web_search') {
    const query = typeof value.query === 'string' ? truncateUnicode(value.query, 300) : '';
    return query ? { query } : {};
  }
  const facingMode = value.facing_mode === 'environment' ? 'environment' : 'user';
  return { facing_mode: facingMode };
}

function parseToolCalls(
  value: unknown,
  enabledTools: Set<AIToolName>,
): AIToolCall[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 3).flatMap((item, index): AIToolCall[] => {
    if (!isRecord(item) || !isRecord(item.function)) return [];
    const name = item.function.name;
    if ((name !== 'web_search' && name !== 'take_photo') || !enabledTools.has(name)) return [];
    let parsedArguments: unknown = {};
    if (typeof item.function.arguments === 'string') {
      try {
        parsedArguments = JSON.parse(item.function.arguments);
      } catch {
        parsedArguments = {};
      }
    } else if (isRecord(item.function.arguments)) {
      parsedArguments = item.function.arguments;
    }
    const id = typeof item.id === 'string' && validCallId.test(item.id)
      ? item.id
      : `tool-call-${index + 1}`;
    return [{ id, name, arguments: safeToolArguments(name, parsedArguments) }];
  });
}

// O histórico é externo. Não repasse objetos inteiros, mesmo em campos ignorados.
// Mantenha posições inválidas para não promover a quarta chamada nem pular resultados.
function projectHistory(value: unknown, allowImages: boolean) {
  const firstThree = (items: unknown): Record<string, unknown>[] => Array.isArray(items)
    ? Array.from(items.slice(0, 3), item => isRecord(item) ? item : {}) : [];
  return firstThree(value).map(round => ({
    calls: firstThree(round.calls).map(call => {
      const id = providerText(call.id), name = providerText(call.name);
      const args = call.arguments;
      if (isRecord(args)) {
        if (name === 'web_search') return { id, name, arguments: { query: providerText(args.query) } };
        if (name === 'take_photo') return { id, name, arguments: { facing_mode: providerText(args.facing_mode) } };
      }
      return { id, name };
    }),
    results: firstThree(round.results).map(result => ({
      callId: providerText(result.callId), name: providerText(result.name),
      content: providerText(result.content),
      imageDataUrl: allowImages && result.name === 'take_photo' ? providerText(result.imageDataUrl) : undefined,
    })),
  }));
}

// O Pages conversa diretamente com o provedor e também precisa funcionar
// sem o módulo local do servidor. Use os mesmos limites e vínculos do Rust.
const directHistory: ToolPlanner = ({ rounds, search, photo, vision }) => {
  const messages: Record<string, unknown>[] = [];
  for (const round of rounds) {
    const calls = round.calls.flatMap(item => {
      if (!item.id || !validCallId.test(item.id)) return [];
      const { name, id } = item;
      if (!(name === 'web_search' && search || name === 'take_photo' && photo)) return [];
      return [{ id, type: 'function', function: { name, arguments: JSON.stringify(safeToolArguments(name, item.arguments)) } }];
    });
    const pending = new Map(calls.map(call => [call.id, call.function.name]));
    if (!calls.length || pending.size !== calls.length) continue;
    const results = [], images = [];
    for (const item of round.results.slice(0, calls.length)) {
      if (!item.callId || typeof item.content !== 'string'
        || !pending.has(item.callId) || item.name !== pending.get(item.callId)) break;
      pending.delete(item.callId);
      results.push({ role: 'tool', tool_call_id: item.callId, name: item.name,
        content: truncateUnicode(item.content, MAX_TOOL_RESULT_CHARS) });
      const url = item.imageDataUrl;
      if (vision && item.name === 'take_photo' && typeof url === 'string' && url.length <= MAX_IMAGE_DATA_URL_CHARS
        && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/u.test(url)) {
        images.push({ role: 'user', content: [
          { type: 'text', text: 'Esta é a foto recém-capturada pela ferramenta. Analise-a somente se isso fizer parte do pedido.' },
          { type: 'image_url', image_url: { url } },
        ] });
      }
    }
    if (!pending.size) messages.push({ role: 'assistant', content: null, tool_calls: calls }, ...results, ...images);
  }
  return messages;
};

async function fetchProviderCompletion(params: {
  provider: AIProviderId;
  apiKey: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(params.signal?.reason);
  if (params.signal?.aborted) abortFromCaller();
  else params.signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), AI_CHAT_TIMEOUT_MS);
  try {
    const response = await fetch(PROVIDER_ENDPOINTS[params.provider], {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        ...(params.provider === 'openrouter' ? { 'X-OpenRouter-Title': 'RoboVoice Studio' } : {}),
      },
      body: JSON.stringify(params.body),
    });
    if (!response.ok) {
      const detail = await readProviderError(response);
      throw providerError(
        params.provider,
        response.status,
        detail,
        response.headers.get('retry-after') || undefined,
      );
    }
    try {
      return await response.json() as Record<string, unknown>;
    } catch {
      throw new AIChatUpstreamError(
        `A ${getAIProvider(params.provider).shortName} devolveu uma resposta inválida.`,
        502,
        `${params.provider}_invalid_response`,
      );
    }
  } catch (error) {
    if (error instanceof AIChatUpstreamError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new AIChatUpstreamError(
        `A ${getAIProvider(params.provider).shortName} demorou demais para responder.`,
        504,
        `${params.provider}_timeout`,
      );
    }
    throw new AIChatUpstreamError(
      `Não foi possível conectar à ${getAIProvider(params.provider).shortName}.`,
      502,
      `${params.provider}_unreachable`,
    );
  } finally {
    clearTimeout(timeout);
    params.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export async function generateAIChatReply(params: {
  provider: AIProviderId;
  apiKey: string;
  model: string;
  messages: unknown;
  systemPrompt?: unknown;
  knowledge?: unknown;
  enableWebSearch: boolean;
  enableCamera: boolean;
  toolHistory?: unknown;
  signal?: AbortSignal;
}, history: ToolPlanner = directHistory): Promise<{ reply: string; model: string; provider: AIProviderId; toolCalls: AIToolCall[] }> {
  const model = getAIModel(params.provider, params.model);
  if (!model) {
    throw new AIChatUpstreamError('O modelo de conversa selecionado não é suportado.', 400, 'ai_model_invalid');
  }
  const search = model.supportsTools && params.enableWebSearch;
  const photo = model.supportsTools && params.enableCamera;
  const enabledTools = new Set<AIToolName>();
  if (search) enabledTools.add('web_search');
  if (photo) enabledTools.add('take_photo');
  const messages = normalizeAIChatMessages(params.messages);
  if (messages.at(-1)?.role !== 'user') {
    throw new AIChatUpstreamError('Envie uma mensagem para iniciar a conversa.', 400, 'ai_chat_message_missing');
  }
  const vision = !!model.supportsVision;
  const rounds = enabledTools.size ? projectHistory(params.toolHistory, photo && vision) : [];
  const extra = rounds.length ? history({ rounds, search, photo, vision }) : [];
  const content = buildAssistantSystemPrompt({ systemPrompt: params.systemPrompt,
    knowledge: params.knowledge, enableWebSearch: search, enableCamera: photo });
  const tools = definitions.filter(t => enabledTools.has(t.function.name as AIToolName));
  const body: Record<string, unknown> = {
    model: params.model,
    messages: [{ role: 'system', content }, ...messages, ...extra],
    temperature: 0.7,
    max_tokens: 480,
    ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
  };
  if (params.provider === 'groq' && params.model === GROQ_QWEN_CHAT_MODEL) {
    body.reasoning_effort = 'none';
    body.reasoning_format = 'hidden';
    body.top_p = 0.8;
  }

  const payload = await fetchProviderCompletion({
    provider: params.provider,
    apiKey: params.apiKey,
    body,
    signal: params.signal,
  });
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = isRecord(choices[0]) ? choices[0] : {};
  const responseMessage = isRecord(firstChoice.message) ? firstChoice.message : {};
  const reply = extractTextContent(responseMessage.content);
  const toolCalls = parseToolCalls(responseMessage.tool_calls, enabledTools);
  if (!reply && toolCalls.length === 0) {
    throw new AIChatUpstreamError(
      `A ${getAIProvider(params.provider).shortName} respondeu sem texto nem ação.`,
      502,
      `${params.provider}_empty_reply`,
    );
  }
  return { reply, model: params.model, provider: params.provider, toolCalls };
}
