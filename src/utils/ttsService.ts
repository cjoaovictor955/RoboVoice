import catalog from './voices.json' with { type: 'json' };
import { voiceList } from './voiceList';
import {
  GROQ_ENGLISH_MODEL,
  GROQ_MAX_TOTAL_CHARS,
  countCharacters,
  isGroqModelSupported,
  isGroqVoiceCompatible,
} from './groqConfig';
import {
  GroqCredential,
  GroqCredentialAttemptState,
  GroqProxyError,
  readGroqProxyError,
  runWithGroqCredentialFailover,
} from './groqCredentials';
import {
  AZURE_DEFAULT_REGION,
  AZURE_DEFAULT_VOICE,
  isAzureRegionValid,
  isAzureVoiceSupported,
  normalizeAzureRegion,
} from './azureSpeech';
import { isGitHubPages } from './runtimeMode';

function requireSpeechServer(): void {
  if (isGitHubPages()) {
    throw new Error('A síntese em nuvem precisa de um servidor. Escolha Voz do sistema ou use o app para Windows.');
  }
}

export {
  AZURE_DEFAULT_REGION,
  AZURE_DEFAULT_VOICE,
  AZURE_PT_BR_VOICES,
} from './azureSpeech';

export {
  GROQ_EMOTION_TAGS,
  GROQ_MAX_INPUT_CHARS,
  GROQ_MAX_TOTAL_CHARS,
  GROQ_MODELS,
  getGroqModel,
  getGroqVoicesForModel,
} from './groqConfig';
export type { GroqModelOption, GroqVoiceOption } from './groqConfig';

export interface OpenAIVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  desc: string;
}

export const OPENAI_VOICES: OpenAIVoiceOption[] = voiceList(catalog.openai);

export interface ElevenLabsVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  desc: string;
}

export const ELEVENLABS_VOICES: ElevenLabsVoiceOption[] = voiceList(catalog.elevenlabs);

export interface ElevenLabsModelOption {
  id: string;
  name: string;
  description: string;
  recommendedFor: string;
}

export interface ElevenLabsAccountVoice {
  id: string;
  name: string;
  category: string;
  gender: string;
  accent: string;
}

export const ELEVENLABS_MODELS: ElevenLabsModelOption[] = catalog.elevenModels;

const ELEVENLABS_MODEL_IDS = new Set(ELEVENLABS_MODELS.map((model) => model.id));

export function isElevenLabsModelSupported(modelId: string): boolean {
  return ELEVENLABS_MODEL_IDS.has(modelId);
}

export async function listElevenLabsVoices(apiKey = ''): Promise<ElevenLabsAccountVoice[]> {
  requireSpeechServer();
  let response: Response;
  try {
    response = await fetch('/api/tts/elevenlabs/voices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    });
  } catch {
    throw new Error('O servidor local de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }
  if (!response.ok) {
    throw new Error(await readProxyError(response, 'Não foi possível consultar as vozes da ElevenLabs.'));
  }
  const payload = await response.json() as { voices?: ElevenLabsAccountVoice[] };
  return Array.isArray(payload.voices) ? payload.voices : [];
}

interface ApiErrorPayload {
  error?: string;
  code?: string;
}

async function readProxyError(response: Response, fallback: string): Promise<string> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const payload = await response.json().catch(() => null) as ApiErrorPayload | null;
    if (payload?.error) return payload.error;
  } else {
    const message = (await response.text().catch(() => '')).trim();
    if (message && !message.startsWith('<!DOCTYPE') && !message.startsWith('<html')) return message.slice(0, 300);
  }
  return fallback;
}

export interface GroqServerStatus {
  hasServerApiKey: boolean;
}

export type { TtsServerStatus } from './serverCapabilities';

export interface GroqConnectionResult {
  ok: boolean;
  availableModels: string[];
}

export async function getGroqServerStatus(): Promise<GroqServerStatus> {
  if (isGitHubPages()) return { hasServerApiKey: false };
  let response: Response;
  try {
    response = await fetch('/api/tts/groq/status');
  } catch {
    throw new Error('O servidor de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }
  if (!response.ok) {
    throw new Error(await readProxyError(response, 'Não foi possível consultar a configuração do Groq.'));
  }
  return await response.json() as GroqServerStatus;
}


export async function testGroqConnection(options: {
  credentials?: GroqCredential[];
  apiKey?: string;
  onCredentialStateChange?: (state: GroqCredentialAttemptState) => void;
} = {}): Promise<GroqConnectionResult> {
  const credentials = options.credentials?.length
    ? options.credentials
    : options.apiKey?.trim()
      ? [{ id: 'single-key', label: 'Chave informada', apiKey: options.apiKey.trim() }]
      : [];

  return await runWithGroqCredentialFailover(credentials, async (credential) => {
    if (isGitHubPages()) {
      const { directGroqValidation } = await import('./pagesProviders');
      return directGroqValidation(credential?.apiKey);
    }
    let response: Response;
    try {
      response = await fetch('/api/tts/groq/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credential?.apiKey ? { apiKey: credential.apiKey } : {}),
      });
    } catch {
      throw new Error('O servidor de voz não está acessível. Inicie o aplicativo com "npm run dev".');
    }
    if (!response.ok) {
      throw await readGroqProxyError(response, 'Não foi possível validar o acesso ao Groq.');
    }
    return await response.json() as GroqConnectionResult;
  }, options.onCredentialStateChange);
}

// Helper: Synthesize with Groq
export async function synthesizeGroqAudio(params: {
  apiKey?: string;
  credentials?: GroqCredential[];
  onCredentialStateChange?: (state: GroqCredentialAttemptState) => void;
  model?: string;
  voice?: string;
  input: string;
  speed?: number;
  signal?: AbortSignal;
}): Promise<Blob> {
  requireSpeechServer();
  const {
    apiKey = '',
    credentials: suppliedCredentials,
    onCredentialStateChange,
    model = GROQ_ENGLISH_MODEL,
    voice = 'autumn',
    input,
    speed = 1.0,
    signal,
  } = params;

  if (!input || !input.trim()) {
    throw new Error('O texto para sintetizar não pode estar vazio.');
  }
  if (countCharacters(input.trim()) > GROQ_MAX_TOTAL_CHARS) {
    throw new Error(`O Groq aceita até ${GROQ_MAX_TOTAL_CHARS} caracteres por síntese neste aplicativo.`);
  }
  if (!isGroqModelSupported(model)) {
    throw new Error('O modelo de voz selecionado não é compatível com o Groq.');
  }
  if (!isGroqVoiceCompatible(model, voice)) {
    throw new Error('A voz selecionada não pertence ao idioma do modelo escolhido.');
  }
  if (!Number.isFinite(speed) || speed < 0.5 || speed > 5) {
    throw new Error('A velocidade da voz do Groq deve estar entre 0,5 e 5.');
  }

  const credentials = suppliedCredentials?.length
    ? suppliedCredentials
    : apiKey.trim()
      ? [{ id: 'single-key', label: 'Chave informada', apiKey: apiKey.trim() }]
      : [];

  try {
    return await runWithGroqCredentialFailover(credentials, async (credential) => {
      const response = await fetch('/api/tts/groq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          ...(credential?.apiKey ? { apiKey: credential.apiKey } : {}),
          model,
          voice,
          input: input.trim(),
          speed,
        }),
      });

      if (!response.ok) {
        throw await readGroqProxyError(response, `Falha ao gerar voz no Groq (código ${response.status}).`);
      }

      const audio = await response.blob();
      if (audio.size === 0) throw new Error('O Groq não devolveu dados de áudio.');
      return audio;
    }, onCredentialStateChange);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof GroqProxyError) throw error;
    if (error instanceof Error && !/Failed to fetch|fetch failed/iu.test(error.message)) throw error;
    throw new Error('O servidor de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }
}

interface SpeechRequest {
  apiKey?: string;
  signal?: AbortSignal;
}
interface SpokenInput extends SpeechRequest {
  input: string;
  voice?: string;
  speed?: number;
}

const providers = { openai: 'a OpenAI', elevenlabs: 'a ElevenLabs', azure: 'o Azure Speech' };

async function proxyVoice(provider: keyof typeof providers, { apiKey, signal }: SpeechRequest, payload: object) {
  const name = providers[provider];
  const key = apiKey?.trim();
  let response: Response;
  try {
    response = await fetch('/api/tts/' + provider, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ apiKey: key || undefined, ...payload }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('O servidor local de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }
  if (!response.ok) {
    throw new Error(await readProxyError(response, `Falha ao gerar voz com ${name} (código ${response.status}).`));
  }
  const audio = await response.blob();
  if (!audio.size) throw new Error(name[0].toUpperCase() + name.slice(1) + ' não devolveu dados de áudio.');
  return audio;
}

function speechInput(text: string) {
  requireSpeechServer();
  if (!text.trim()) throw new Error('O texto para sintetizar não pode estar vazio.');
  return text.trim();
}

export async function synthesizeOpenAIAudio(params: SpokenInput & { model?: string }) {
  const { model = 'tts-1', voice = 'alloy', speed = 1 } = params;
  return proxyVoice('openai', params, { model, voice, input: speechInput(params.input), speed });
}

export async function synthesizeElevenLabsAudio(params: SpeechRequest & {
  voiceId?: string; text: string; modelId?: string;
}) {
  const { voiceId = '21m00Tcm4TlvDq8ikWAM', modelId = 'eleven_multilingual_v2' } = params;
  const text = speechInput(params.text);
  if (!isElevenLabsModelSupported(modelId)) throw new Error('O modelo de voz da ElevenLabs não é compatível com este aplicativo.');
  return proxyVoice('elevenlabs', params, { voiceId, text, modelId });
}

export async function synthesizeAzureAudio(params: SpokenInput & { region?: string }) {
  const { region = AZURE_DEFAULT_REGION, voice = AZURE_DEFAULT_VOICE, speed = 1 } = params;
  const input = speechInput(params.input);
  const normalized = normalizeAzureRegion(region);
  if (!isAzureRegionValid(normalized)) throw new Error('A região do Azure Speech é inválida.');
  if (!isAzureVoiceSupported(voice)) throw new Error('A voz brasileira selecionada não é compatível com o Azure Speech.');
  return proxyVoice('azure', params, { region: normalized, voice, input, speed });
}
