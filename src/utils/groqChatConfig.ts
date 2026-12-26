import { truncateUnicode } from './unicodeText';

export const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3-turbo';
export const GROQ_TRANSCRIPTION_MODELS = [
  {
    id: GROQ_TRANSCRIPTION_MODEL,
    name: 'Whisper Large V3 Turbo',
    description: 'Mais rápido e econômico para conversa contínua',
  },
  {
    id: 'whisper-large-v3',
    name: 'Whisper Large V3',
    description: 'Maior precisão para gravações difíceis',
  },
] as const;
export const GROQ_DEFAULT_CHAT_MODEL = 'openai/gpt-oss-20b';
export const GROQ_QWEN_CHAT_MODEL = 'qwen/qwen3.8-27b';
export const GROQ_MAX_CHAT_MESSAGES = 16;
export const GROQ_MAX_MESSAGE_CHARS = 2_000;

export type GroqChatRole = 'user' | 'assistant';

export interface GroqChatMessage {
  role: GroqChatRole;
  content: string;
}

export interface GroqChatModelOption {
  id: string;
  name: string;
  description: string;
  badge: string;
  preview?: boolean;
}

export const GROQ_CHAT_MODELS: GroqChatModelOption[] = [
  {
    id: GROQ_DEFAULT_CHAT_MODEL,
    name: 'GPT-OSS 20B',
    description: 'Mais rápido e econômico para conversa por voz',
    badge: 'Recomendado',
  },
  {
    id: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B',
    description: 'Respostas mais elaboradas, com um pouco mais de latência',
    badge: 'Maior qualidade',
  },
  {
    id: GROQ_QWEN_CHAT_MODEL,
    name: 'Qwen 3.8 27B',
    description: 'Modelo multilíngue com ferramentas e análise de imagens',
    badge: 'Prévia',
    preview: true,
  },
];

export const BRAZILIAN_VOICE_SYSTEM_PROMPT = [
  'Você é a Aura, uma assistente de voz brasileira prestativa, inteligente e natural.',
  'Responda sempre em português brasileiro fluente, com vocabulário cotidiano e sem imitar sotaques regionais de forma caricata.',
  'Como a resposta será falada em voz alta, não use Markdown, listas com marcadores, links extensos, emojis nem formatação visual.',
  'Prefira respostas diretas de uma a três frases curtas, com ritmo de conversa, e só aprofunde quando o usuário pedir.',
  'Evite repetir a pergunta, introduções genéricas e encerramentos artificiais; quando fizer sentido, termine com uma pergunta curta.',
  'Escreva abreviações, símbolos e números de um jeito fácil de pronunciar.',
  'Não alegue ter acessado agenda, arquivos, contatos, internet ou outros serviços e não diga que executou ações fora desta conversa.',
  'Se o usuário pedir mais detalhes, você pode responder de forma mais completa.',
].join(' ');

export function isGroqChatModelSupported(modelId: string): boolean {
  return GROQ_CHAT_MODELS.some((model) => model.id === modelId);
}

export function isGroqTranscriptionModelSupported(modelId: string): boolean {
  return GROQ_TRANSCRIPTION_MODELS.some((model) => model.id === modelId);
}

export function normalizeGroqChatMessages(value: unknown): GroqChatMessage[] {
  if (!Array.isArray(value)) return [];

  const recent: GroqChatMessage[] = [];
  let oldestUser = -1;
  for (let index = value.length - 1; index >= 0 && recent.length < GROQ_MAX_CHAT_MESSAGES; index -= 1) {
    const message: unknown = value[index];
    if (!message || typeof message !== 'object') continue;
    const { role, content } = message as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    const text = truncateUnicode(content, GROQ_MAX_MESSAGE_CHARS);
    if (!text) continue;
    if (role === 'user') oldestUser = recent.length;
    recent.push({ role, content: text });
  }
  recent.length = oldestUser + 1;
  return recent.reverse();
}
