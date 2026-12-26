// This chunk is requested only on the static site. Use the existing provider
// adapters with fixed HTTPS endpoints and the visitor's session key.
import { AIChatUpstreamError, generateAIChatReply } from '../../server/aiChat';
import { GroqUpstreamError, validateGroqAccess } from '../../server/groqRequests';
import { generateGroqVoiceReply, transcribeGroqRecording } from '../../server/groqVoiceChat';
import { AIProxyError } from './providerCredentials';
import { GroqProxyError } from './groqCredentials';

type DirectRequest = { apiKey?: string; signal?: AbortSignal };

function checkCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Operação cancelada.', 'AbortError');
}

// Provider error bodies may echo request data, so only expose known messages.
function directErrorMessage(error: AIChatUpstreamError | GroqUpstreamError): string {
  if (error.code === 'groq_empty_transcription') return 'Nenhuma fala foi identificada. Tente novamente mais perto do microfone.';
  switch (error.status) {
    case 401: return 'A chave do provedor é inválida ou foi revogada.';
    case 429: return 'Limite de uso atingido. Aguarde antes de tentar novamente.';
    case 403:
    case 404: return 'O modelo selecionado não está disponível para esta conta.';
    case 504: return 'O provedor demorou para responder. Tente novamente.';
    default: return 'Não foi possível concluir a solicitação direta ao provedor. Confira a conexão ou use o app para Windows.';
  }
}

async function directRequest<T>(
  params: DirectRequest,
  ErrorType: typeof AIProxyError | typeof GroqProxyError,
  send: (apiKey: string) => Promise<T>,
): Promise<T> {
  checkCancellation(params.signal);
  const key = params.apiKey?.trim();
  if (!key) throw new Error('Adicione uma chave do provedor para usar a IA no GitHub Pages.');
  try {
    const result = await send(key);
    checkCancellation(params.signal);
    return result;
  } catch (error) {
    checkCancellation(params.signal);
    if (error instanceof AIChatUpstreamError || error instanceof GroqUpstreamError) {
      throw new ErrorType(directErrorMessage(error), error.status, error.code, error.retryAfter);
    }
    throw new Error('Falha ao processar a resposta do provedor. Tente novamente no app para Windows.');
  }
}

export function directAIReply(params: Omit<Parameters<typeof generateAIChatReply>[0], 'apiKey'> & DirectRequest) {
  return directRequest(params, AIProxyError, (apiKey) => generateAIChatReply({ ...params, apiKey }));
}

export function directTranscription(params: DirectRequest & { audio: Blob; model?: string }) {
  if (params.audio.size > 15 * 1024 * 1024) throw new Error('A gravação ultrapassou o limite de 15 MB.');
  return directRequest(params, GroqProxyError, (apiKey) =>
    transcribeGroqRecording({ ...params, apiKey, mimeType: params.audio.type }));
}

export function directGroqReply(params: Omit<Parameters<typeof generateGroqVoiceReply>[0], 'apiKey'> & DirectRequest) {
  return directRequest(params, GroqProxyError, (apiKey) => generateGroqVoiceReply({ ...params, apiKey }));
}

export function directGroqValidation(apiKey?: string) {
  return directRequest({ apiKey }, GroqProxyError, async (key) => ({
    ok: true,
    availableModels: await validateGroqAccess(key),
  }));
}
