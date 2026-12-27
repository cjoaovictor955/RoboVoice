import { isGitHubPages } from './runtimeMode';

export interface TtsServerStatus {
  groq: boolean;
  azure: boolean;
  openai: boolean;
  elevenlabs: boolean;
}

export interface AIProviderServerStatus {
  groq: boolean;
  cerebras: boolean;
  openrouter: boolean;
  gemini: boolean;
  brave: boolean;
}

export interface ServerCapabilities {
  tts: TtsServerStatus;
  ai: AIProviderServerStatus;
}

export const PAGES_CAPABILITIES: ServerCapabilities = {
  tts: { groq: false, azure: false, openai: false, elevenlabs: false },
  ai: { groq: false, cerebras: false, openrouter: false, gemini: false, brave: false },
};

let pendingCapabilities: Promise<ServerCapabilities> | undefined;

export function getServerCapabilities(): Promise<ServerCapabilities> {
  if (isGitHubPages()) return Promise.resolve(PAGES_CAPABILITIES);
  if (pendingCapabilities) return pendingCapabilities;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  pendingCapabilities = fetch('/api/capabilities', { signal: controller.signal })
    .then((response) => {
      if (!response.ok) throw new Error('Não foi possível consultar os provedores configurados no servidor.');
      return response.json() as Promise<ServerCapabilities>;
    })
    .finally(() => {
      clearTimeout(timeout);
      pendingCapabilities = undefined;
    });
  return pendingCapabilities;
}
