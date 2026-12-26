import { GroqUpstreamError } from './groqRequests';
import {
  BRAZILIAN_VOICE_SYSTEM_PROMPT,
  GROQ_DEFAULT_CHAT_MODEL,
  GROQ_QWEN_CHAT_MODEL,
  GROQ_TRANSCRIPTION_MODEL,
  GroqChatMessage,
  isGroqChatModelSupported,
  isGroqTranscriptionModelSupported,
} from '../src/utils/groqChatConfig';

const GROQ_API_BASE_URL = 'https://api.groq.com/openai/v1';
const GROQ_VOICE_CHAT_TIMEOUT_MS = 60_000;

async function readGroqError(response: Response): Promise<string> {
  const raw = await response.text();
  if (!raw) return '';
  try {
    const payload = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    if (typeof payload.error === 'string') return payload.error;
    return payload.error?.message || payload.message || '';
  } catch {
    return raw.slice(0, 400);
  }
}

function voiceChatErrorMessage(status: number, detail: string, operation: 'transcrição' | 'resposta'): string {
  if (status === 400 || status === 422) return detail || `O Groq recusou os dados enviados para ${operation}.`;
  if (status === 401) return 'A chave da API do Groq é inválida ou foi revogada.';
  if (status === 403) return `Esta conta não tem acesso ao modelo usado para ${operation}.`;
  if (status === 413) return 'A gravação ultrapassou o tamanho aceito pelo Groq.';
  if (status === 429) return 'O limite gratuito do Groq foi atingido. Aguarde um pouco e tente novamente.';
  if (status >= 500) return `O serviço de ${operation} do Groq está temporariamente indisponível.`;
  return detail || `O Groq não conseguiu concluir a ${operation}.`;
}

async function groqRequest<T>(
  path: string,
  apiKey: string,
  init: RequestInit,
  operation: 'transcrição' | 'resposta',
  consume: (response: Response) => Promise<T>,
  callerSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), GROQ_VOICE_CHAT_TIMEOUT_MS);
  try {
    const response = await fetch(`${GROQ_API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...init.headers,
      },
    });
    if (response.ok) return await consume(response);

    const detail = await readGroqError(response);
    throw new GroqUpstreamError(
      voiceChatErrorMessage(response.status, detail, operation),
      response.status,
      operation === 'transcrição' ? 'groq_transcription_error' : 'groq_chat_error',
      response.headers.get('retry-after') || undefined,
    );
  } catch (error) {
    if (error instanceof GroqUpstreamError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new GroqUpstreamError(
        `O Groq demorou demais para concluir a ${operation}.`,
        504,
        'groq_voice_chat_timeout',
      );
    }
    throw new GroqUpstreamError(
      `Não foi possível conectar ao serviço de ${operation} do Groq.`,
      502,
      'groq_voice_chat_unreachable',
    );
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

function extensionForMimeType(mimeType: string): string {
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
  if (mimeType.includes('wav')) return 'wav';
  return 'webm';
}

export async function transcribeGroqRecording(params: {
  apiKey: string;
  audio: Blob | Buffer;
  mimeType: string;
  signal?: AbortSignal;
  model?: string;
}): Promise<string> {
  const form = new FormData();
  const mimeType = params.mimeType || 'audio/webm';
  const filename = `gravacao.${extensionForMimeType(mimeType)}`;
  const { audio } = params;
  if (audio instanceof Blob) {
    form.append('file', audio.type === mimeType ? audio : audio.slice(0, audio.size, mimeType), filename);
  } else {
    const bytes = audio.buffer instanceof ArrayBuffer
      ? new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength)
      : Uint8Array.from(audio);
    form.append('file', new Blob([bytes], { type: mimeType }), filename);
  }
  form.append(
    'model',
    params.model && isGroqTranscriptionModelSupported(params.model)
      ? params.model
      : GROQ_TRANSCRIPTION_MODEL,
  );
  form.append('language', 'pt');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  form.append('prompt', 'Conversa natural em português brasileiro. Preserve nomes próprios e pontuação.');

  const payload = await groqRequest('/audio/transcriptions', params.apiKey, {
    method: 'POST',
    body: form,
  }, 'transcrição', async (response) => {
    try {
      return await response.json() as { text?: string };
    } catch {
      throw new GroqUpstreamError(
        'O Groq devolveu uma transcrição inválida.',
        502,
        'groq_invalid_transcription_response',
      );
    }
  }, params.signal);
  const text = payload.text?.trim() || '';
  if (!text) {
    throw new GroqUpstreamError('Nenhuma fala foi identificada na gravação.', 422, 'groq_empty_transcription');
  }
  return text;
}

export async function generateGroqVoiceReply(params: {
  apiKey: string;
  model?: string;
  messages: GroqChatMessage[];
  signal?: AbortSignal;
}): Promise<{ reply: string; model: string }> {
  let model = params.model && isGroqChatModelSupported(params.model)
    ? params.model
    : GROQ_DEFAULT_CHAT_MODEL;
  const requestCompletion = async (selectedModel: string) => {
    const modelOptions = selectedModel === GROQ_QWEN_CHAT_MODEL
      ? { reasoning_effort: 'none', reasoning_format: 'hidden', top_p: 0.8 }
      : { reasoning_effort: 'low' };

    return await groqRequest('/chat/completions', params.apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: selectedModel,
        messages: [
          { role: 'system', content: BRAZILIAN_VOICE_SYSTEM_PROMPT },
          ...params.messages,
        ],
        temperature: 0.7,
        max_completion_tokens: 220,
        ...modelOptions,
      }),
    }, 'resposta', async (response) => {
      try {
        return await response.json() as {
          choices?: Array<{ message?: { content?: string } }>;
        };
      } catch {
        throw new GroqUpstreamError(
          'O Groq devolveu uma resposta de conversa inválida.',
          502,
          'groq_invalid_chat_response',
        );
      }
    }, params.signal);
  };

  let payload: Awaited<ReturnType<typeof requestCompletion>>;
  try {
    payload = await requestCompletion(model);
  } catch (error) {
    const canUseProductionFallback = model !== GROQ_DEFAULT_CHAT_MODEL
      && error instanceof GroqUpstreamError
      && (error.status === 403 || error.status === 404);
    if (!canUseProductionFallback) throw error;
    model = GROQ_DEFAULT_CHAT_MODEL;
    payload = await requestCompletion(model);
  }
  const reply = payload.choices?.[0]?.message?.content?.trim() || '';
  if (!reply) {
    throw new GroqUpstreamError('O modelo do Groq respondeu sem texto.', 502, 'groq_empty_chat_reply');
  }
  return { reply, model };
}
