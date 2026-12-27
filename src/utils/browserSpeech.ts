import { getBrowserAudioCore } from './browserAudioCore';
export interface BrowserVoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  default?: boolean;
  localService?: boolean;
}

export interface SpeechSegment {
  text: string;
  start: number;
}

function normalizedLanguage(language: string): string {
  return language.trim().toLowerCase().replace(/_/gu, '-');
}

function voiceScore(voice: BrowserVoiceLike): number {
  const language = normalizedLanguage(voice.lang);
  const name = voice.name.toLowerCase();
  let score = language === 'pt-br' ? 100 : 55;

  // As vozes marcadas como "Natural" normalmente são as opções mais fluidas
  // oferecidas pelo próprio sistema. A voz padrão continua sendo um bom
  // desempate quando não existe uma opção desse tipo.
  if (name.includes('natural')) score += 36;
  if (name.includes('online')) score += 12;
  if (voice.default) score += 10;
  if (voice.localService) score += 4;
  return score;
}

export function listPortugueseVoices<T extends BrowserVoiceLike>(voices: T[]): T[] {
  return voices
    .filter((voice) => normalizedLanguage(voice.lang).startsWith('pt'))
    .map((voice, index) => ({ voice, index, score: voiceScore(voice) }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ voice }) => voice);
}

// A lista do navegador pode priorizar vozes online. Na repetição preferimos
// uma voz instalada e deixamos o sistema escolher quando a lista vem vazia.
export function selectReplayVoice<T extends BrowserVoiceLike>(portugueseVoices: readonly T[], selectedURI: string): T | null {
  return portugueseVoices.find((voice) => voice.localService && voice.voiceURI === selectedURI)
    ?? portugueseVoices.find((voice) => voice.localService)
    ?? null;
}

export function prepareTextForSpeech(text: string, core = getBrowserAudioCore()): string {
  // Respostas simples (inclusive as já preparadas) não precisam passar pelas
  // transformações de Markdown, emojis, pausas ou pela memória do WASM.
  if (!/[^ -~\u00c0-\u00ff]|[*_`]| [ .,!?;:]|:\/\/|^ *(?:[#>+\-]|\d)/.test(text)) return text.trim();
  const plain = text.replace(/```[\s\S]*?```/gu, '\n\nO trecho de código está na conversa.\n\n');
  const native = plain.includes('://')
    ? core?.scanText(plain, 0, 'links')
    : /[\n*_`]/.test(plain) ? core?.scanText(plain, 0, 'inline') : null;
  if (native?.count === 1) return native.text;
  const labeled = native?.text ?? (plain.includes('](') ? plain.replace(/!?\[([^\]\n]+)\]\(https?:\/\/[^\s)]+\)/giu, '$1') : plain);
  const formatted = native?.text ?? labeled
    .replace(/https?:\/\/[^\s<>()]+/giu, (link) => 'link enviado' + (link.match(/[^.,!?;:]([.,!?;:]+)$/u)?.[1] || ''))
    .replace(/^[ \t]*(?:#{1,6}|>+|[-*+•▪◦]|\d+[.)])[ \t]+/gmu, '\n\n');
  const styled = native?.count === 2 ? formatted : formatted
    .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__|`([^`\n]+)`/gu, (_match, bold, underscore, inlineCode) => bold ?? underscore ?? inlineCode)
    .replace(/(^|\s)(?:\*([^*\n]+)\*|_([^_\n]+)_)(?=$|[\s.,!?;:])/gu, (_match, spacing, italic, underscore) => spacing + (italic ?? underscore));
  const spoken = styled.replace(/[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*/gu, ' ');
  if (spoken.length >= 512 && core && /\s\s|\s[.,!?;:]|[^\S ]/u.test(spoken)) {
    const compact = core.scanText(spoken, 0, 'pauses');
    if (compact) return compact.text;
  }
  return spoken
    .replace(/([^\s.!?;:,])[^\S\r\n]*\r?\n[^\S\r\n]*\r?\n\s*/gu, '$1. ')
    .replace(/[^\S\r\n]+/gu, ' ')
    .replace(/ ([.,!?;:])/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function segmentSpeechText(text: string, maxChars = 520, core = getBrowserAudioCore()): SpeechSegment[] {
  const cleanText = prepareTextForSpeech(text, core);
  if (!cleanText) return [];
  if (cleanText.length <= maxChars) return [{ text: cleanText, start: 0 }];

  const native = core?.segments(cleanText, maxChars);
  if (native) return Array.from(native, item => {
    const start = item & 0xffff;
    return { start, text: cleanText.slice(start, item >>> 16) };
  });

  const segments: SpeechSegment[] = [];
  let cursor = 0;

  while (cursor < cleanText.length) {
    while (/\s/u.test(cleanText[cursor] || '')) cursor += 1;
    if (cursor >= cleanText.length) break;

    let end = Math.min(cleanText.length, cursor + maxChars);
    if (end < cleanText.length) {
      const candidate = cleanText.slice(cursor, end);
      const sentenceBreak = Math.max(
        candidate.lastIndexOf('. '),
        candidate.lastIndexOf('! '),
        candidate.lastIndexOf('? '),
      );
      const softBreak = Math.max(
        candidate.lastIndexOf('; '),
        candidate.lastIndexOf(': '),
        candidate.lastIndexOf(', '),
      );
      const wordBreak = candidate.lastIndexOf(' ');
      const minimumUsefulBreak = Math.floor(maxChars * 0.42);

      if (sentenceBreak >= minimumUsefulBreak) end = cursor + sentenceBreak + 1;
      else if (softBreak >= minimumUsefulBreak) end = cursor + softBreak + 1;
      else if (wordBreak > 0) end = cursor + wordBreak;
      else if (end > cursor + 1 && /[\uD800-\uDBFF]/u.test(cleanText[end - 1])) end--;
    }

    const segmentText = cleanText.slice(cursor, end).trim();
    if (segmentText) segments.push({ text: segmentText, start: cursor });
    cursor = Math.max(end, cursor + 1);
  }

  return segments;
}

export function estimateSpeechDurationMs(text: string, rate = 1): number {
  const wordCount = text.match(/[\p{L}\p{N}]+/gu)?.length || 0;
  const safeRate = Math.min(1.5, Math.max(0.6, rate));
  // Aproximação usada apenas quando o navegador não emite limites de palavra.
  // A reprodução do áudio nunca depende desta estimativa.
  return Math.max(600, (wordCount / (165 * safeRate)) * 60_000);
}
