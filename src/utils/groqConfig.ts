export const GROQ_ENGLISH_MODEL = 'canopylabs/orpheus-v1-english';
export const GROQ_ARABIC_MODEL = 'canopylabs/orpheus-arabic-saudi';
export const GROQ_MAX_INPUT_CHARS = 200;
// Mantém uma síntese completa dentro do limite por minuto do plano gratuito.
export const GROQ_MAX_TOTAL_CHARS = 1200;

export interface GroqVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  desc: string;
  lang: string;
  recommendedFor?: string;
}

export interface GroqModelOption {
  id: string;
  name: string;
  lang: string;
  defaultVoice: string;
  supportsVocalDirections: boolean;
  termsUrl: string;
}

export function getGroqModelTermsUrl(modelId: string): string {
  return `https://console.groq.com/playground?model=${encodeURIComponent(modelId)}`;
}

const ENGLISH_VOICES: GroqVoiceOption[] = [
  { id: 'autumn', name: 'Autumn', gender: 'female', desc: 'Expressiva, clara e dinâmica', lang: 'Inglês', recommendedFor: 'Narração e diálogos vívidos' },
  { id: 'diana', name: 'Diana', gender: 'female', desc: 'Profissional, nítida e articulada', lang: 'Inglês', recommendedFor: 'Avisos e tutoriais' },
  { id: 'hannah', name: 'Hannah', gender: 'female', desc: 'Calorosa, suave e amigável', lang: 'Inglês', recommendedFor: 'Assistente pessoal' },
  { id: 'austin', name: 'Austin', gender: 'male', desc: 'Enérgico, confiante e jovem', lang: 'Inglês', recommendedFor: 'Apresentações e personagens ativos' },
  { id: 'daniel', name: 'Daniel', gender: 'male', desc: 'Equilibrado, firme e confiável', lang: 'Inglês', recommendedFor: 'Leitura técnica' },
  { id: 'troy', name: 'Troy', gender: 'male', desc: 'Grave, robusto e cinematográfico', lang: 'Inglês', recommendedFor: 'Narração profunda' },
];

const ARABIC_VOICES: GroqVoiceOption[] = [
  { id: 'abdullah', name: 'Abdullah', gender: 'male', desc: 'Natural e articulada no dialeto saudita', lang: 'Árabe saudita' },
  { id: 'fahad', name: 'Fahad', gender: 'male', desc: 'Firme e clara no dialeto saudita', lang: 'Árabe saudita' },
  { id: 'sultan', name: 'Sultan', gender: 'male', desc: 'Marcante e expressiva no dialeto saudita', lang: 'Árabe saudita' },
  { id: 'lulwa', name: 'Lulwa', gender: 'female', desc: 'Suave e natural no dialeto saudita', lang: 'Árabe saudita' },
  { id: 'noura', name: 'Noura', gender: 'female', desc: 'Clara e acolhedora no dialeto saudita', lang: 'Árabe saudita' },
  { id: 'aisha', name: 'Aisha', gender: 'female', desc: 'Expressiva e natural no dialeto saudita', lang: 'Árabe saudita' },
];

export const GROQ_MODELS: GroqModelOption[] = [
  {
    id: GROQ_ENGLISH_MODEL,
    name: 'Orpheus v1 — inglês expressivo',
    lang: 'Inglês',
    defaultVoice: 'autumn',
    supportsVocalDirections: true,
    termsUrl: getGroqModelTermsUrl(GROQ_ENGLISH_MODEL),
  },
  {
    id: GROQ_ARABIC_MODEL,
    name: 'Orpheus — dialeto árabe saudita',
    lang: 'Árabe saudita',
    defaultVoice: 'abdullah',
    supportsVocalDirections: false,
    termsUrl: getGroqModelTermsUrl(GROQ_ARABIC_MODEL),
  },
];

const GROQ_VOICES_BY_MODEL: Record<string, GroqVoiceOption[]> = {
  [GROQ_ENGLISH_MODEL]: ENGLISH_VOICES,
  [GROQ_ARABIC_MODEL]: ARABIC_VOICES,
};

export const GROQ_EMOTION_TAGS = [
  { tag: '[cheerful]', label: 'Alegre 😄', desc: 'Tom animado e positivo' },
  { tag: '[whisper]', label: 'Sussurro 🤫', desc: 'Tom suave e confidencial' },
  { tag: '[excited]', label: 'Entusiasmado ⚡', desc: 'Voz rápida e enérgica' },
  { tag: '[calm]', label: 'Calmo 🌿', desc: 'Cadência serena e pausada' },
  { tag: '[sad]', label: 'Melancólico 🥺', desc: 'Tom emotivo e baixo' },
  { tag: '[curious]', label: 'Curioso 🧐', desc: 'Entonação questionadora' },
];

export function getGroqModel(modelId: string): GroqModelOption | undefined {
  return GROQ_MODELS.find((model) => model.id === modelId);
}

export function getGroqVoicesForModel(modelId: string): GroqVoiceOption[] {
  return GROQ_VOICES_BY_MODEL[modelId] || [];
}

export function isGroqModelSupported(modelId: string): boolean {
  return Boolean(getGroqModel(modelId));
}

export function isGroqVoiceCompatible(modelId: string, voiceId: string): boolean {
  return getGroqVoicesForModel(modelId).some((voice) => voice.id === voiceId);
}

export function countCharacters(value: string): number {
  return Array.from(value).length;
}

/**
 * Divide textos longos em trechos aceitos pelo Orpheus, priorizando pausas
 * naturais e sem cortar pares substitutos Unicode ao meio.
 */
export function splitGroqText(input: string, maxChars = GROQ_MAX_INPUT_CHARS): string[] {
  if (!Number.isInteger(maxChars) || maxChars < 1) {
    throw new Error('O limite de caracteres deve ser um número inteiro positivo.');
  }

  let remaining = Array.from(input.trim());
  const chunks: string[] = [];
  const minimumNaturalBreak = Math.max(1, Math.floor(maxChars * 0.75));

  const findBreak = (pattern: RegExp): number => {
    for (let index = maxChars; index >= minimumNaturalBreak; index -= 1) {
      if (pattern.test(remaining[index - 1] || '')) return index;
    }
    return -1;
  };

  while (remaining.length > maxChars) {
    let splitAt = findBreak(/[.!?。！？؟\n]/u);
    if (splitAt < 0) splitAt = findBreak(/[,;:،؛]/u);
    if (splitAt < 0) splitAt = findBreak(/\s/u);
    if (splitAt < 1) splitAt = maxChars;

    const chunk = remaining.slice(0, splitAt).join('').trim();
    if (chunk) chunks.push(chunk);
    remaining = remaining.slice(splitAt);
    while (remaining.length > 0 && /\s/u.test(remaining[0])) remaining.shift();
  }

  const finalChunk = remaining.join('').trim();
  if (finalChunk) chunks.push(finalChunk);
  return chunks;
}

/**
 * Mantém a direção vocal do Orpheus em todos os trechos de uma fala longa.
 * Sem isso, somente o primeiro trecho recebe, por exemplo, `[calm]`, e os
 * seguintes podem mudar de entonação de forma perceptível.
 */
export function splitGroqSpeechText(input: string, repeatVocalDirection: boolean): string[] {
  const cleanInput = input.trim();
  if (!repeatVocalDirection) return splitGroqText(cleanInput);

  const directionMatch = cleanInput.match(/^\[([a-z]{2,20})\]\s+/iu);
  const supportedDirections = new Set(GROQ_EMOTION_TAGS.map(({ tag }) => tag.toLowerCase()));
  const direction = directionMatch?.[0].trim() || '';
  if (!direction || !supportedDirections.has(direction.toLowerCase())) {
    return splitGroqText(cleanInput);
  }

  const body = cleanInput.slice(directionMatch?.[0].length || 0).trim();
  if (!body) return [direction];
  const bodyLimit = GROQ_MAX_INPUT_CHARS - countCharacters(direction) - 1;
  return splitGroqText(body, bodyLimit).map((chunk) => `${direction} ${chunk}`);
}
