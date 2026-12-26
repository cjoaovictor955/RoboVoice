import { Expression, VisemeMorphTarget, VisemeType } from '../types';
import type { AudioCore } from './audioCore';
import { getBrowserAudioCore } from './browserAudioCore';

export const VISEME_TARGETS: Record<VisemeType, VisemeMorphTarget> = {
  REST: {
    openY: 0.06,
    scaleX: 0.85,
    roundness: 0.15,
    curve: 0.0,
    teeth: 0.0,
    glowBoost: 1.0,
  },
  AA: {
    openY: 0.85,
    scaleX: 1.1,
    roundness: 0.75,
    curve: 0.15,
    teeth: 0.3,
    glowBoost: 1.6,
  },
  EE: {
    openY: 0.35,
    scaleX: 1.45,
    roundness: 0.35,
    curve: 0.45,
    teeth: 0.85,
    glowBoost: 1.5,
  },
  OO: {
    openY: 0.75,
    scaleX: 0.65,
    roundness: 0.95,
    curve: 0.05,
    teeth: 0.0,
    glowBoost: 1.5,
  },
  FV: {
    openY: 0.22,
    scaleX: 1.05,
    roundness: 0.3,
    curve: 0.1,
    teeth: 0.8,
    glowBoost: 1.3,
  },
  TH_SZ: {
    openY: 0.2,
    scaleX: 1.3,
    roundness: 0.2,
    curve: 0.3,
    teeth: 1.0,
    glowBoost: 1.4,
  },
  MBP: {
    openY: 0.02,
    scaleX: 0.85,
    roundness: 0.1,
    curve: 0.0,
    teeth: 0.0,
    glowBoost: 1.1,
  },
  SMILE: {
    openY: 0.3,
    scaleX: 1.35,
    roundness: 0.6,
    curve: 0.85,
    teeth: 0.6,
    glowBoost: 1.7,
  },
  SURPRISE: {
    openY: 0.95,
    scaleX: 0.8,
    roundness: 0.9,
    curve: 0.0,
    teeth: 0.1,
    glowBoost: 1.8,
  },
};

export interface TimedViseme {
  viseme: VisemeType;
  durationMs: number;
  label: string;
}

// Ordem definida pelo classificador Rust em audio-core/src/lib.rs.
const PHONEMES = [
  { viseme: 'REST', label: 'Pausa' },
  { viseme: 'AA', label: 'A [Aberto]' },
  { viseme: 'EE', label: 'E/I [Agudo]' },
  { viseme: 'OO', label: 'O/U [Redondo]' },
  { viseme: 'MBP', label: 'M/B/P [Labial]' },
  { viseme: 'FV', label: 'F/V [Fricativo]' },
  { viseme: 'TH_SZ', label: 'S/T/D/R [Dental]' },
  { viseme: 'SURPRISE', label: '! [Surpresa]' },
  { viseme: 'TH_SZ', label: 'CH' },
  { viseme: 'TH_SZ', label: 'SH' },
  { viseme: 'TH_SZ', label: 'SS' },
  { viseme: 'TH_SZ', label: 'RR' },
  { viseme: 'EE', label: 'LH' },
  { viseme: 'EE', label: 'NH' },
] satisfies Array<Omit<TimedViseme, 'durationMs'>>;

const DIGRAPH_CODES = new Map([['ch', 8], ['sh', 9], ['ss', 10], ['rr', 11], ['lh', 12], ['nh', 13]]);

function letterCode(letter: string): number {
  if (letter.length !== 1) return 0;
  if ('aáàâãä'.includes(letter)) return 1;
  if ('eéêiíy'.includes(letter)) return 2;
  if ('oóôõöuúüw'.includes(letter)) return 3;
  if ('mbp'.includes(letter)) return 4;
  if ('fv'.includes(letter)) return 5;
  if ('szcçtdnlrjgxkq'.includes(letter)) return 6;
  if ('!?¡¿'.includes(letter)) return 7;
  return 0;
}

/** Maps a single character or digraph into its corresponding robotic viseme. */
export function charToViseme(char: string, nextChar = ''): { viseme: VisemeType; label: string } {
  const letter = char.toLowerCase();
  const digraph = DIGRAPH_CODES.get(letter + nextChar.toLowerCase());
  if (digraph !== undefined) return PHONEMES[digraph];
  return letter === 'h' ? { viseme: 'REST', label: 'H [Silencioso]' } : PHONEMES[letterCode(letter)];
}

function phonemeCodesJs(word: string): number[] {
  const codes: number[] = [];
  let last: VisemeType | undefined;
  for (let index = 0; index < word.length; index += 1) {
    const first = word[index].toLowerCase();
    if (first === 'h') continue;
    const second = word[index + 1]?.toLowerCase() ?? '';
    const digraph = DIGRAPH_CODES.get(first + second);
    const code = digraph ?? letterCode(first);
    if (digraph !== undefined) index += 1;
    const { viseme } = PHONEMES[code];
    if (last !== viseme || viseme === 'AA' || viseme === 'OO') {
      codes.push(code);
      last = viseme;
    }
  }
  return codes;
}

function phonemeWeight(viseme: VisemeType): number {
  if (viseme === 'AA' || viseme === 'OO') return 16;
  if (viseme === 'EE') return 14;
  if (viseme === 'MBP') return 7;
  if (viseme === 'TH_SZ') return 9;
  return 10;
}

/** Converts a spoken word into timed visemes. */
export function wordToVisemes(
  word: string,
  totalDurationMs: number,
  core: AudioCore | null = getBrowserAudioCore(),
): TimedViseme[] {
  const clean = word.trim();
  if (core && clean.length <= 4096 && totalDurationMs >= 0 && totalDurationMs < 0xFFFF_FFFF) {
    const { codes, durations } = core.phonemeTiming(clean, totalDurationMs);
    return codes.length > 0
      ? Array.from(codes, (code, index) => ({ ...PHONEMES[code], durationMs: durations[index] }))
      : [{ ...PHONEMES[0], durationMs: totalDurationMs }];
  }
  const codes = phonemeCodesJs(clean);
  if (!codes.length) return [{ ...PHONEMES[0], durationMs: totalDurationMs }];

  let totalWeight = 0;
  for (const code of codes) totalWeight += phonemeWeight(PHONEMES[code].viseme);

  const items: TimedViseme[] = [];
  for (const code of codes) {
    const item = PHONEMES[code];
    items.push({
      ...item,
      durationMs: Math.max(30, Math.round((phonemeWeight(item.viseme) / totalWeight) * totalDurationMs)),
    });
  }
  return items;
}

/**
 * Smooth Linear/Spring Interpolation between two VisemeMorphTargets
 */
export function interpolateVisemes(
  from: VisemeMorphTarget,
  to: VisemeMorphTarget,
  t: number
): VisemeMorphTarget {
  // Smoothstep easing
  const smoothT = t * t * (3 - 2 * t);
  return {
    openY: from.openY + (to.openY - from.openY) * smoothT,
    scaleX: from.scaleX + (to.scaleX - from.scaleX) * smoothT,
    roundness: from.roundness + (to.roundness - from.roundness) * smoothT,
    curve: from.curve + (to.curve - from.curve) * smoothT,
    teeth: from.teeth + (to.teeth - from.teeth) * smoothT,
    glowBoost: from.glowBoost + (to.glowBoost - from.glowBoost) * smoothT,
  };
}

/**
 * Get eye shape modifications based on active emotional expression
 */
export function getExpressionEyeMod(expression: Expression): {
  leftEyeScaleY: number;
  rightEyeScaleY: number;
  leftEyeRotation: number;
  rightEyeRotation: number;
  leftEyeOffset: { x: number; y: number };
  rightEyeOffset: { x: number; y: number };
  glowMultiplier: number;
  browAngle: number;
} {
  switch (expression) {
    case 'happy':
      return {
        leftEyeScaleY: 0.6,
        rightEyeScaleY: 0.6,
        leftEyeRotation: -6,
        rightEyeRotation: 6,
        leftEyeOffset: { x: 0, y: -4 },
        rightEyeOffset: { x: 0, y: -4 },
        glowMultiplier: 1.4,
        browAngle: -12,
      };
    case 'talking':
      return {
        leftEyeScaleY: 1.05,
        rightEyeScaleY: 1.05,
        leftEyeRotation: 0,
        rightEyeRotation: 0,
        leftEyeOffset: { x: 0, y: 0 },
        rightEyeOffset: { x: 0, y: 0 },
        glowMultiplier: 1.3,
        browAngle: 0,
      };
    case 'surprised':
      return {
        leftEyeScaleY: 1.4,
        rightEyeScaleY: 1.4,
        leftEyeRotation: 0,
        rightEyeRotation: 0,
        leftEyeOffset: { x: 0, y: -6 },
        rightEyeOffset: { x: 0, y: -6 },
        glowMultiplier: 1.8,
        browAngle: 15,
      };
    case 'focused':
      return {
        leftEyeScaleY: 0.75,
        rightEyeScaleY: 0.75,
        leftEyeRotation: 8,
        rightEyeRotation: -8,
        leftEyeOffset: { x: 0, y: 2 },
        rightEyeOffset: { x: 0, y: 2 },
        glowMultiplier: 1.5,
        browAngle: -18,
      };
    case 'thinking':
      return {
        leftEyeScaleY: 0.9,
        rightEyeScaleY: 1.1,
        leftEyeRotation: -5,
        rightEyeRotation: -2,
        leftEyeOffset: { x: 6, y: -8 },
        rightEyeOffset: { x: 6, y: -8 },
        glowMultiplier: 1.2,
        browAngle: -8,
      };
    case 'sleepy':
      return {
        leftEyeScaleY: 0.25,
        rightEyeScaleY: 0.25,
        leftEyeRotation: 0,
        rightEyeRotation: 0,
        leftEyeOffset: { x: 0, y: 8 },
        rightEyeOffset: { x: 0, y: 8 },
        glowMultiplier: 0.6,
        browAngle: 5,
      };
    case 'glitch':
      return {
        leftEyeScaleY: 1.3,
        rightEyeScaleY: 0.3,
        leftEyeRotation: -12,
        rightEyeRotation: 18,
        leftEyeOffset: { x: -4, y: 2 },
        rightEyeOffset: { x: 4, y: -2 },
        glowMultiplier: 2.2,
        browAngle: 25,
      };
    case 'neutral':
    default:
      return {
        leftEyeScaleY: 1.0,
        rightEyeScaleY: 1.0,
        leftEyeRotation: 0,
        rightEyeRotation: 0,
        leftEyeOffset: { x: 0, y: 0 },
        rightEyeOffset: { x: 0, y: 0 },
        glowMultiplier: 1.0,
        browAngle: 0,
      };
  }
}
