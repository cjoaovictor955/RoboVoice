import type { ServerCapabilities } from '../src/utils/serverCapabilities';

export function readServerCapabilities(env: Record<string, string | undefined>): ServerCapabilities {
  const hasKey = (name: string) => Boolean(env[name]?.trim());
  const groq = hasKey('GROQ_API_KEY');
  return {
    tts: {
      groq,
      azure: hasKey('AZURE_SPEECH_KEY'),
      openai: hasKey('OPENAI_API_KEY'),
      elevenlabs: hasKey('ELEVENLABS_API_KEY'),
    },
    ai: {
      groq,
      cerebras: hasKey('CEREBRAS_API_KEY'),
      openrouter: hasKey('OPENROUTER_API_KEY'),
      gemini: hasKey('GEMINI_API_KEY'),
      brave: hasKey('BRAVE_SEARCH_API_KEY'),
    },
  };
}
