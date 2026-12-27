import type { Expression, VisemeMorphTarget } from '../types';
import { getBrowserAudioCore } from './browserAudioCore';
import type { AuraSpeechMood } from './faceBehavior';

// The IDs and the order of both tuples are shared with audio-core/src/face.rs.
const MOODS = {
  neutral: 0, talking: 0, glitch: 0, happy: 1, confident: 2, caring: 3, sleepy: 4,
  surprised: 5, curious: 6, focused: 7, thinking: 8,
} satisfies Record<Expression | AuraSpeechMood, number>;

// Smile, vertical eye scale and brow angle for browsers without WebAssembly.
const EXPRESSIONS = [
  [0, 1, 0], [9, .88, 4], [6, .9, 4], [3, .94, -3], [-2, .4, 0],
  [0, 1.16, -9], [0, 1.06, 8], [0, .78, -5], [0, 1, 8],
] as const;

export function faceGeometry(
  model: 'prime' | 'legacy', mood: Expression | AuraSpeechMood, morph: VisemeMorphTarget,
  level: number, scale: number, speaking: boolean, idle: boolean, core = getBrowserAudioCore(),
) {
  const prime = model === 'prime';
  const { openY, scaleX, curve } = morph;
  const id = MOODS[mood] ?? 0;
  const frame = new Float64Array([prime ? 2 : 1, id, openY, scaleX, curve, level, scale, +speaking, +idle, 0]);
  if (!core?.runKernel('face', frame)) {
    const [smileAmount, eyes, brow] = EXPRESSIONS[id];
    const smile = prime ? smileAmount : mood === 'happy' || idle ? 7 : 0;
    const restWidth = !prime ? 82 : mood === 'happy' || mood === 'confident' ? 104 : 78;
    const base = speaking ? Math.min(prime ? 134 : 144, Math.max(prime ? 66 : 68, 96 * scaleX)) : restWidth;
    const width = prime ? Math.min(160, base * scale) : Math.min(158, Math.max(54, base * scale));
    const open = Math.min(1, Math.max(.08, openY * .88 + level * (prime ? .18 : .12)));
    const height = speaking ? 7 + open * (prime ? 43 : 48)
      : prime ? (mood === 'surprised' ? 31 : smile ? 12 : 4) : smile ? 13 : 4.5;
    const mid = prime ? 39 : speaking ? 47 : 43;
    const top = mid - height / 2 - smile * (prime ? .22 : .35);
    const bottom = prime ? mid + height / 2 + smile * .68 + curve * 2 : mid + height / 2 + curve * 3 + smile * .45;
    frame.set([90 - width / 2, 90 + width / 2, mid, top - curve * 2 + smile, bottom + smile, top, height, width, eyes, brow]);
  }
  const [, , , , , top, height, width, eyeScale, browRotation] = frame;
  const [left, right, mid, upper, lower] = Array.from(frame.subarray(0, 5), n => prime ? String(n) : n.toFixed(2));
  const path = `M ${left} ${mid} Q 90 ${upper} ${right} ${mid} Q 90 ${lower} ${left} ${mid} Z`;
  return { path, top, height, width, eyeScale, browRotation };
}
