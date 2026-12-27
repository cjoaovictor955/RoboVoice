import catalog from './voices.json' with { type: 'json' };
import { voiceList } from './voiceList';
export const AZURE_DEFAULT_REGION = 'brazilsouth';
export const AZURE_DEFAULT_VOICE = 'pt-BR-FranciscaNeural';

export interface AzureVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  description: string;
}

export const AZURE_PT_BR_VOICES: AzureVoiceOption[] = voiceList(catalog.azure);

const AZURE_VOICE_IDS = new Set(AZURE_PT_BR_VOICES.map((voice) => voice.id));

export function isAzureVoiceSupported(voiceId: string): boolean {
  return AZURE_VOICE_IDS.has(voiceId);
}

export function normalizeAzureRegion(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isAzureRegionValid(value: unknown): value is string {
  const region = normalizeAzureRegion(value);
  return /^[a-z][a-z0-9]{1,31}$/u.test(region);
}

export function escapeSsmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function azureSpeechRate(speed: number): string {
  const safeSpeed = Number.isFinite(speed) ? Math.min(2, Math.max(0.5, speed)) : 1;
  const percentage = Math.round((safeSpeed - 1) * 100);
  return `${percentage >= 0 ? '+' : ''}${percentage}%`;
}

export function buildAzureSsml(text: string, voiceId: string, speed = 1): string {
  if (!isAzureVoiceSupported(voiceId)) throw new Error('A voz brasileira selecionada não é compatível com o Azure Speech.');
  const cleanText = text.trim();
  if (!cleanText) throw new Error('O texto para sintetizar não pode estar vazio.');
  return [
    '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="pt-BR">',
    `<voice name="${voiceId}"><prosody rate="${azureSpeechRate(speed)}">`,
    escapeSsmlText(cleanText),
    '</prosody></voice></speak>',
  ].join('');
}
