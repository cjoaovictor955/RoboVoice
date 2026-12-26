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

export const OPENAI_VOICES: OpenAIVoiceOption[] = [
  { id: 'alloy', name: 'Alloy', gender: 'female', desc: 'Voz neutra, equilibrada e natural em PT-BR' },
  { id: 'nova', name: 'Nova', gender: 'female', desc: 'Feminina calorosa, expressiva e vibrante em PT-BR' },
  { id: 'shimmer', name: 'Shimmer', gender: 'female', desc: 'Feminina suave, límpida e calma' },
  { id: 'echo', name: 'Echo', gender: 'male', desc: 'Masculino suave, acolhedor e claro em PT-BR' },
  { id: 'onyx', name: 'Onyx', gender: 'male', desc: 'Masculino profundo, autoritário e grave' },
  { id: 'fable', name: 'Fable', gender: 'male', desc: 'Masculino expressivo, ótimo para histórias e robôs' },
];

export interface ElevenLabsVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  desc: string;
}

export const ELEVENLABS_VOICES: ElevenLabsVoiceOption[] = [
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel', gender: 'female', desc: 'Calma e natural em PT-BR' },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam', gender: 'male', desc: 'Grave, narração ultra realista em PT-BR' },
  { id: 'ErXwobaYiN019PkySvjV', name: 'Antoni', gender: 'male', desc: 'Jovem, versátil e conversacional' },
  { id: 'TxGEqnHWrfWFTfGW9XjX', name: 'Josh', gender: 'male', desc: 'Profundo e enérgico' },
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella', gender: 'female', desc: 'Expressiva e calorosa em PT-BR' },
];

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

export const ELEVENLABS_MODELS: ElevenLabsModelOption[] = [
  {
    id: 'eleven_flash_v2_5',
    name: 'Flash v2.5',
    description: 'Baixa latência e suporte multilíngue',
    recommendedFor: 'Conversa em tempo real',
  },
  {
    id: 'eleven_multilingual_v2',
    name: 'Multilingual v2',
    description: 'Maior estabilidade e expressão em textos longos',
    recommendedFor: 'Narração em português',
  },
  {
    id: 'eleven_v3',
    name: 'Eleven v3',
    description: 'Modelo mais expressivo, com interpretação emocional',
    recommendedFor: 'Personagens e conteúdo criativo',
  },
];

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

// Helper: Synthesize with OpenAI (Excellent for PT-BR)
export async function synthesizeOpenAIAudio(params: {
  apiKey?: string;
  model?: string;
  voice?: string;
  input: string;
  speed?: number;
  signal?: AbortSignal;
}): Promise<Blob> {
  requireSpeechServer();
  const { apiKey = '', model = 'tts-1', voice = 'alloy', input, speed = 1.0, signal } = params;
  if (!input.trim()) throw new Error('O texto para sintetizar não pode estar vazio.');

  let response: Response;
  try {
    response = await fetch('/api/tts/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        model,
        voice,
        input: input.trim(),
        speed,
      }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('O servidor local de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }

  if (!response.ok) {
    throw new Error(await readProxyError(response, `Falha ao gerar voz com a OpenAI (código ${response.status}).`));
  }

  const audio = await response.blob();
  if (audio.size === 0) throw new Error('A OpenAI não devolveu dados de áudio.');
  return audio;
}

// Helper: Synthesize with ElevenLabs (Top tier for PT-BR)
export async function synthesizeElevenLabsAudio(params: {
  apiKey?: string;
  voiceId?: string;
  text: string;
  modelId?: string;
  signal?: AbortSignal;
}): Promise<Blob> {
  requireSpeechServer();
  const { apiKey = '', voiceId = '21m00Tcm4TlvDq8ikWAM', text, modelId = 'eleven_multilingual_v2', signal } = params;
  if (!text.trim()) throw new Error('O texto para sintetizar não pode estar vazio.');
  if (!isElevenLabsModelSupported(modelId)) throw new Error('O modelo de voz da ElevenLabs não é compatível com este aplicativo.');

  let response: Response;
  try {
    response = await fetch('/api/tts/elevenlabs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        voiceId,
        text: text.trim(),
        modelId,
      }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('O servidor local de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }

  if (!response.ok) {
    throw new Error(await readProxyError(response, `Falha ao gerar voz com a ElevenLabs (código ${response.status}).`));
  }

  const audio = await response.blob();
  if (audio.size === 0) throw new Error('A ElevenLabs não devolveu dados de áudio.');
  return audio;
}

// Azure Speech oferece vozes neurais pt-BR e uma camada gratuita mensal (F0).
export async function synthesizeAzureAudio(params: {
  apiKey?: string;
  region?: string;
  voice?: string;
  input: string;
  speed?: number;
  signal?: AbortSignal;
}): Promise<Blob> {
  requireSpeechServer();
  const {
    apiKey = '',
    region = AZURE_DEFAULT_REGION,
    voice = AZURE_DEFAULT_VOICE,
    input,
    speed = 1,
    signal,
  } = params;
  const normalizedRegion = normalizeAzureRegion(region);
  if (!input.trim()) throw new Error('O texto para sintetizar não pode estar vazio.');
  if (!isAzureRegionValid(normalizedRegion)) throw new Error('A região do Azure Speech é inválida.');
  if (!isAzureVoiceSupported(voice)) throw new Error('A voz brasileira selecionada não é compatível com o Azure Speech.');

  let response: Response;
  try {
    response = await fetch('/api/tts/azure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        region: normalizedRegion,
        voice,
        input: input.trim(),
        speed,
      }),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('O servidor local de voz não está acessível. Inicie o aplicativo com "npm run dev".');
  }

  if (!response.ok) {
    throw new Error(await readProxyError(response, `Falha ao gerar voz com o Azure Speech (código ${response.status}).`));
  }
  const audio = await response.blob();
  if (audio.size === 0) throw new Error('O Azure Speech não devolveu dados de áudio.');
  return audio;
}
