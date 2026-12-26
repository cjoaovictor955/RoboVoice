import {
  AIChatMessage,
  AIProviderId,
  AIToolCall,
  AIToolRound,
  getAIProvider,
  normalizeAIChatMessages,
} from './aiProviders';
import {
  ProviderCredential,
  ProviderCredentialAttemptState,
  readAIProxyError,
  runWithProviderCredentialFailover,
} from './providerCredentials';
import { isGitHubPages } from './runtimeMode';

export interface AIReplyResult {
  reply: string;
  model: string;
  provider: AIProviderId;
  toolCalls: AIToolCall[];
}

export interface WebSearchResult {
  title: string;
  url: string;
  description: string;
  age?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeToolCalls(value: unknown): AIToolCall[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!isRecord(candidate)) return [];
    const name = candidate.name;
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    if (!id || (name !== 'web_search' && name !== 'take_photo')) return [];
    return [{
      id,
      name,
      arguments: isRecord(candidate.arguments) ? candidate.arguments : {},
    } satisfies AIToolCall];
  }).slice(0, 4);
}

export function prepareAIReply(params: {
  provider: AIProviderId;
  model?: string;
  credentials?: ProviderCredential[];
  onCredentialStateChange?: (state: ProviderCredentialAttemptState) => void;
  messages: AIChatMessage[];
  systemPrompt: string;
  knowledge: string;
  enableWebSearch: boolean;
  enableCamera: boolean;
  signal?: AbortSignal;
}): (toolHistory?: AIToolRound[]) => Promise<AIReplyResult> {
  const messages = normalizeAIChatMessages(params.messages);
  if (messages.length === 0) throw new Error('Digite ou fale uma mensagem para conversar.');
  const provider = getAIProvider(params.provider);
  const model = params.model || provider.defaultModel;
  let credentials = params.credentials || [];
  const context = {
    provider: provider.id,
    model,
    messages,
    systemPrompt: params.systemPrompt,
    knowledge: params.knowledge,
    tools: { webSearch: params.enableWebSearch, camera: params.enableCamera },
  };

  return (toolHistory = []) => runWithProviderCredentialFailover(credentials, async (credential) => {
    params.signal?.throwIfAborted?.();
    if (isGitHubPages()) {
      const { directAIReply } = await import('./pagesProviders');
      return directAIReply({
        provider: context.provider,
        model,
        messages,
        systemPrompt: context.systemPrompt,
        knowledge: context.knowledge,
        enableWebSearch: context.tools.webSearch,
        enableCamera: context.tools.camera,
        toolHistory,
        apiKey: credential?.apiKey,
        signal: params.signal,
      });
    }
    let response: Response;
    try {
      response = await fetch('/api/ai/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: params.signal,
        body: JSON.stringify({ ...context, apiKey: credential?.apiKey, toolHistory }),
      });
    } catch (error) {
      if (params.signal?.aborted) throw error;
      throw new Error(`O servidor de conversa da ${provider.shortName} não está acessível.`);
    }
    if (!response.ok) {
      throw await readAIProxyError(response, `A ${provider.shortName} não conseguiu responder.`);
    }
    const payload = await response.json() as Partial<AIReplyResult>;
    const toolCalls = normalizeToolCalls(payload.toolCalls);
    const reply = typeof payload.reply === 'string' ? payload.reply.trim() : '';
    if (!reply && toolCalls.length === 0) throw new Error('O modelo respondeu sem texto nem ação. Tente novamente.');
    return {
      reply,
      model: typeof payload.model === 'string' && payload.model.trim() ? payload.model : model,
      provider: provider.id,
      toolCalls,
    };
  }, (state) => {
    if (state.rejectedIds.length > 0) {
      credentials = credentials.filter(({ id }) => !state.rejectedIds.includes(id));
    }
    params.onCredentialStateChange?.(state);
  });
}

export async function searchWebWithBrave(params: {
  query: string;
  credentials?: ProviderCredential[];
  onCredentialStateChange?: (state: ProviderCredentialAttemptState) => void;
  signal?: AbortSignal;
}): Promise<WebSearchResult[]> {
  const query = params.query.trim();
  if (!query) throw new Error('A ferramenta de pesquisa recebeu uma busca vazia.');
  if (isGitHubPages()) throw new Error('A pesquisa na Web precisa de um servidor. Use o app para Windows.');
  return await runWithProviderCredentialFailover(params.credentials || [], async (credential) => {
    let response: Response;
    try {
      response = await fetch('/api/tools/web-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: params.signal,
        body: JSON.stringify({
          query,
          ...(credential?.apiKey ? { apiKey: credential.apiKey } : {}),
        }),
      });
    } catch (error) {
      if (params.signal?.aborted) throw error;
      throw new Error('O servidor de pesquisa na Web não está acessível.');
    }
    if (!response.ok) throw await readAIProxyError(response, 'A pesquisa na Web não pôde ser concluída.');
    const payload = await response.json() as { results?: WebSearchResult[] };
    return Array.isArray(payload.results) ? payload.results : [];
  }, params.onCredentialStateChange);
}
