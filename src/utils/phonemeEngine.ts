import { Expression, VisemeMorphTarget, VisemeType } from '../types';
import type { AudioCore } from './audioCore';
import { getBrowserAudioCore } from './browserAudioCore';

function mouth(openY: number, scaleX: number, roundness: number, curve: number, teeth: number, glowBoost: number) {
  return { openY, scaleX, roundness, curve, teeth, glowBoost };
}

export const VISEME_TARGETS: Record<VisemeType, VisemeMorphTarget> = {
  REST: mouth(0.06, 0.85, 0.15, 0, 0, 1),
  AA: mouth(0.85, 1.1, 0.75, 0.15, 0.3, 1.6),
  EE: mouth(0.35, 1.45, 0.35, 0.45, 0.85, 1.5),
  OO: mouth(0.75, 0.65, 0.95, 0.05, 0, 1.5),
  FV: mouth(0.22, 1.05, 0.3, 0.1, 0.8, 1.3),
  TH_SZ: mouth(0.2, 1.3, 0.2, 0.3, 1, 1.4),
  MBP: mouth(0.02, 0.85, 0.1, 0, 0, 1.1),
  SMILE: mouth(0.3, 1.35, 0.6, 0.85, 0.6, 1.7),
  SURPRISE: mouth(0.95, 0.8, 0.9, 0, 0.1, 1.8),
};

export interface TimedViseme {
  viseme: VisemeType;
  durationMs: number;
  label: string;
}

// Ordem definida pelo classificador Rust em audio-core/src/lib.rs.
export const PHONEMES = [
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
    if (!codes.length) return [{ ...PHONEMES[0], durationMs: totalDurationMs }];
    const result = new Array<TimedViseme>(codes.length);
    for (let i = 0; i < codes.length; i++) {
      const { viseme, label } = PHONEMES[codes[i]];
      result[i] = { viseme, label, durationMs: durations[i] };
    }
    return result;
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
  return blendVisemes(from, to, t * t * (3 - 2 * t));
}

// O resultado só contém números copiados. Uma chamada reentrante precisa
// de um bloco próprio até a primeira terminar de calcular a pose.
let blendScratch: Float64Array | undefined;

export function advanceVisemes(
  from: VisemeMorphTarget, to: VisemeMorphTarget, speed: number, core: AudioCore | null = getBrowserAudioCore(),
) {
  // Dois vetores de seis canais e a velocidade. O último campo recebe o erro máximo.
  const data = blendScratch ?? new Float64Array(13);
  blendScratch = undefined;
  data[0] = from.openY;
  data[1] = from.scaleX;
  data[2] = from.roundness;
  data[3] = from.curve;
  data[4] = from.teeth;
  data[5] = from.glowBoost;
  data[6] = to.openY;
  data[7] = to.scaleX;
  data[8] = to.roundness;
  data[9] = to.curve;
  data[10] = to.teeth;
  data[11] = to.glowBoost;
  data[12] = speed;
  if (!core?.runKernel('avatar', data)) {
    data[12] = 0;
    for (let i = 0; i < 6; i++) {
      data[i] += (data[i + 6] - data[i]) * speed;
      data[12] = Math.max(data[12], Math.abs(data[i + 6] - data[i]));
    }
  }
  blendScratch = data;
  return { morph: mouth(data[0], data[1], data[2], data[3], data[4], data[5]), remainingDifference: data[12] };
}

export function blendVisemes(from: VisemeMorphTarget, to: VisemeMorphTarget, smoothT: number): VisemeMorphTarget {
  return advanceVisemes(from, to, smoothT).morph;
}

function eyes(leftEyeScaleY: number, rightEyeScaleY: number, leftEyeRotation: number, rightEyeRotation: number,
  lx: number, ly: number, rx: number, ry: number, glowMultiplier: number, browAngle: number) {
  return { leftEyeScaleY, rightEyeScaleY, leftEyeRotation, rightEyeRotation,
    leftEyeOffset: { x: lx, y: ly }, rightEyeOffset: { x: rx, y: ry }, glowMultiplier, browAngle };
}

// Configurações compartilhadas pelas prévias. O desenho apenas lê estes valores.
const expressionEyes = {
  happy: eyes(0.6, 0.6, -6, 6, 0, -4, 0, -4, 1.4, -12),
  neutral: eyes(1, 1, 0, 0, 0, 0, 0, 0, 1, 0),
  glitch: eyes(1.3, 0.3, -12, 18, -4, 2, 4, -2, 2.2, 25),
  sleepy: eyes(0.25, 0.25, 0, 0, 0, 8, 0, 8, 0.6, 5),
  focused: eyes(0.75, 0.75, 8, -8, 0, 2, 0, 2, 1.5, -18),
  thinking: eyes(0.9, 1.1, -5, -2, 6, -8, 6, -8, 1.2, -8),
  talking: eyes(1.05, 1.05, 0, 0, 0, 0, 0, 0, 1.3, 0),
  surprised: eyes(1.4, 1.4, 0, 0, 0, -6, 0, -6, 1.8, 15),
} satisfies Record<Expression, ReturnType<typeof eyes>>;

export function getExpressionEyeMod(expression: Expression) {
  return expressionEyes[expression] ?? expressionEyes.neutral;
}
