import { getBrowserAudioCore } from './browserAudioCore';
export type AuraGesture = 'none' | 'greet' | 'confirm' | 'idea' | 'care';
export type FaceMotionStyle = 'calm' | 'natural' | 'expressive';
export type FaceGestureMode = 'contextual' | 'off';
export type AuraSpeechMood = 'happy' | 'confident' | 'curious' | 'caring' | 'focused';

function normalizeSpeech(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/gu, ' ')
    .trim();
}

const GREETING_CUES = /(?:^|[.!?]\s*)(?:oi|ola|bom dia|boa tarde|boa noite|bem-vind[oa]s?)(?:\b|[!,.])/u;
const CONFIRM_CUES = /\b(?:pronto|consegui|concluido|finalizado|resolvido|feito|deu certo|sucesso|tudo certo)\b/u;
const IDEA_CUES = /\b(?:tive uma ideia|uma ideia|minha sugestao|eu sugiro|podemos tentar|recomendo|uma alternativa)\b/u;
const CARE_CUES = /\b(?:fico feliz|conte comigo|estou com voce|sinto muito|meus parabens|parabens|obrigad[oa]|vai ficar tudo bem)\b/u;
const POSITIVE_CUES = /\b(?:otimo|excelente|maravilhos[oa]|que bom|fico feliz|parabens|boa noticia)\b/u;
const CAUTION_CUES = /\b(?:atencao|cuidado|alerta|importante|nao e seguro|nao posso|risco)\b/u;
const CURIOUS_CUES = /\b(?:e se|por que|como podemos|vamos explorar|vale investigar|curiosidade)\b/u;
const CARING_CUES = /\b(?:conte comigo|estou com voce|sinto muito|vai ficar tudo bem|posso te ajudar)\b/u;

export function inferAuraGestureFromSpeech(value: string, core = getBrowserAudioCore()): AuraGesture {
  const speech = normalizeSpeech(value);
  if (!speech) return 'none';
  const code = core?.speechContext(speech);
  if (code != null) return (['none', 'greet', 'confirm', 'idea', 'care'] as const)[(code >>> 8) & 255];
  if (GREETING_CUES.test(speech)) return 'greet';
  if (CONFIRM_CUES.test(speech)) return 'confirm';
  if (IDEA_CUES.test(speech)) return 'idea';
  if (CARE_CUES.test(speech)) return 'care';
  return 'none';
}

export function inferAuraMoodFromSpeech(value: string, core = getBrowserAudioCore()): AuraSpeechMood | null {
  const speech = normalizeSpeech(value);
  if (!speech) return null;
  const code = core?.speechContext(speech);
  if (code != null) return ([null, 'happy', 'confident', 'curious', 'caring', 'focused'] as const)[code >>> 16];
  if (CARING_CUES.test(speech)) return 'caring';
  if (CAUTION_CUES.test(speech)) return 'focused';
  if (IDEA_CUES.test(speech) || CURIOUS_CUES.test(speech)) return 'curious';
  if (CONFIRM_CUES.test(speech)) return 'confident';
  if (GREETING_CUES.test(speech) || POSITIVE_CUES.test(speech)) return 'happy';
  return null;
}

export function auraGestureDuration(gesture: AuraGesture): number {
  if (gesture === 'greet') return 2_250;
  if (gesture === 'confirm') return 2_050;
  if (gesture === 'idea') return 2_650;
  if (gesture === 'care') return 2_450;
  return 0;
}

export function motionStyleMultiplier(style: FaceMotionStyle): number {
  if (style === 'calm') return 0.62;
  if (style === 'expressive') return 1.28;
  return 0.92;
}
