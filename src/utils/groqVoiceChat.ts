import {
  GROQ_DEFAULT_CHAT_MODEL,
  GROQ_TRANSCRIPTION_MODEL,
  GroqChatMessage,
  normalizeGroqChatMessages,
} from './groqChatConfig';
import {
  GroqCredential,
  GroqCredentialAttemptState,
  readGroqProxyError,
  runWithGroqCredentialFailover,
} from './groqCredentials';
import { isGitHubPages } from './runtimeMode';

function recordingFilename(mimeType: string): string {
  if (mimeType.includes('ogg')) return 'fala.ogg';
  if (mimeType.includes('mp4')) return 'fala.m4a';
  if (mimeType.includes('mpeg')) return 'fala.mp3';
  if (mimeType.includes('wav')) return 'fala.wav';
  return 'fala.webm';
}

export function selectRecordingMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/webm',
  ];
  return candidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType)) || '';
}

export async function transcribeGroqVoice(params: {
  apiKey?: string;
  credentials?: GroqCredential[];
  onCredentialStateChange?: (state: GroqCredentialAttemptState) => void;
  audio: Blob;
  signal?: AbortSignal;
  model?: string;
}): Promise<string> {
  if (params.audio.size === 0) throw new Error('A gravação ficou vazia. Tente falar novamente.');
  const credentials = params.credentials?.length
    ? params.credentials
    : params.apiKey?.trim()
      ? [{ id: 'single-key', label: 'Chave informada', apiKey: params.apiKey.trim() }]
      : [];

  return await runWithGroqCredentialFailover(credentials, async (credential) => {
    if (isGitHubPages()) {
      const { directTranscription } = await import('./pagesProviders');
      return directTranscription({
        apiKey: credential?.apiKey,
        audio: params.audio,
        signal: params.signal,
        model: params.model,
      });
    }
    const form = new FormData();
    form.append('audio', params.audio, recordingFilename(params.audio.type));
    if (credential?.apiKey) form.append('apiKey', credential.apiKey);
    form.append('model', params.model || GROQ_TRANSCRIPTION_MODEL);

    let response: Response;
    try {
      response = await fetch('/api/voice-chat/groq/transcribe', {
        method: 'POST',
        body: form,
        signal: params.signal,
      });
    } catch (error) {
      if (params.signal?.aborted) throw error;
      throw new Error('O servidor de transcrição não está acessível.');
    }
    if (!response.ok) {
      throw await readGroqProxyError(response, 'Não foi possível transcrever sua fala.');
    }
    const payload = await response.json() as { text?: string };
    const text = payload.text?.trim() || '';
    if (!text) throw new Error('Nenhuma fala foi identificada. Tente novamente mais perto do microfone.');
    return text;
  }, params.onCredentialStateChange);
}

export async function requestGroqVoiceReply(params: {
  apiKey?: string;
  credentials?: GroqCredential[];
  onCredentialStateChange?: (state: GroqCredentialAttemptState) => void;
  model?: string;
  messages: GroqChatMessage[];
  signal?: AbortSignal;
}): Promise<{ reply: string; model: string }> {
  const messages = normalizeGroqChatMessages(params.messages);
  if (messages.length === 0) throw new Error('Digite ou fale uma mensagem para conversar.');

  const credentials = params.credentials?.length
    ? params.credentials
    : params.apiKey?.trim()
      ? [{ id: 'single-key', label: 'Chave informada', apiKey: params.apiKey.trim() }]
      : [];

  return await runWithGroqCredentialFailover(credentials, async (credential) => {
    if (isGitHubPages()) {
      const { directGroqReply } = await import('./pagesProviders');
      return directGroqReply({ apiKey: credential?.apiKey, messages, signal: params.signal, model: params.model });
    }
    let response: Response;
    try {
      response = await fetch('/api/voice-chat/groq/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: params.signal,
        body: JSON.stringify({
          ...(credential?.apiKey ? { apiKey: credential.apiKey } : {}),
          model: params.model || GROQ_DEFAULT_CHAT_MODEL,
          messages,
        }),
      });
    } catch (error) {
      if (params.signal?.aborted) throw error;
      throw new Error('O servidor de conversa não está acessível.');
    }
    if (!response.ok) {
      throw await readGroqProxyError(response, 'O modelo não conseguiu responder.');
    }
    const payload = await response.json() as { reply?: string; model?: string };
    const reply = payload.reply?.trim() || '';
    if (!reply) throw new Error('O modelo respondeu sem texto. Tente novamente.');
    return { reply, model: payload.model || params.model || GROQ_DEFAULT_CHAT_MODEL };
  }, params.onCredentialStateChange);
}
