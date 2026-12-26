export const AZURE_DEFAULT_REGION = 'brazilsouth';
export const AZURE_DEFAULT_VOICE = 'pt-BR-FranciscaNeural';

export interface AzureVoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male';
  description: string;
}

export const AZURE_PT_BR_VOICES: AzureVoiceOption[] = [
  { id: 'pt-BR-FranciscaNeural', name: 'Francisca', gender: 'female', description: 'Voz neural brasileira; estilo calmo disponível' },
  { id: 'pt-BR-BrendaNeural', name: 'Brenda', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-ElzaNeural', name: 'Elza', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-GiovannaNeural', name: 'Giovanna', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-LeilaNeural', name: 'Leila', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-LeticiaNeural', name: 'Leticia', gender: 'female', description: 'Voz infantil brasileira' },
  { id: 'pt-BR-ManuelaNeural', name: 'Manuela', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-ThalitaNeural', name: 'Thalita', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-YaraNeural', name: 'Yara', gender: 'female', description: 'Voz neural brasileira' },
  { id: 'pt-BR-AntonioNeural', name: 'Antonio', gender: 'male', description: 'Voz neural brasileira' },
  { id: 'pt-BR-DonatoNeural', name: 'Donato', gender: 'male', description: 'Voz neural brasileira' },
  { id: 'pt-BR-FabioNeural', name: 'Fabio', gender: 'male', description: 'Voz neural brasileira' },
  { id: 'pt-BR-HumbertoNeural', name: 'Humberto', gender: 'male', description: 'Voz neural brasileira' },
  { id: 'pt-BR-JulioNeural', name: 'Julio', gender: 'male', description: 'Voz neural brasileira' },
  { id: 'pt-BR-NicolauNeural', name: 'Nicolau', gender: 'male', description: 'Voz neural brasileira' },
  { id: 'pt-BR-ValerioNeural', name: 'Valerio', gender: 'male', description: 'Voz neural brasileira' },
];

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
