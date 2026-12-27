import catalog from './voices.json' with { type: 'json' };
import { voiceList } from './voiceList';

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

const voices = {
  [GROQ_ENGLISH_MODEL]: voiceList(catalog.groq[GROQ_ENGLISH_MODEL]),
  [GROQ_ARABIC_MODEL]: voiceList(catalog.groq[GROQ_ARABIC_MODEL]),
};
export const GROQ_EMOTION_TAGS = catalog.directions;

export function getGroqModel(modelId: string): GroqModelOption | undefined {
  return GROQ_MODELS.find((model) => model.id === modelId);
}

export function getGroqVoicesForModel(modelId: string): GroqVoiceOption[] {
  if (modelId !== GROQ_ENGLISH_MODEL && modelId !== GROQ_ARABIC_MODEL) return [];
  return voices[modelId];
}

export function isGroqModelSupported(modelId: string): boolean {
  return Boolean(getGroqModel(modelId));
}

export function isGroqVoiceCompatible(modelId: string, voiceId: string): boolean {
  return getGroqVoicesForModel(modelId).some((voice) => voice.id === voiceId);
}

export function countCharacters(value: string): number {
  if (!/[\uD800-\uDBFF]/.test(value)) return value.length;
  let count = 0;
  for (const _ of value) count++;
  return count;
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
