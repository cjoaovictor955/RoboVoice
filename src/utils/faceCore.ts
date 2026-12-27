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

type Model = 'prime' | 'legacy';
type Mood = Expression | AuraSpeechMood;

function project(
  model: Model, mood: Mood, morph: VisemeMorphTarget,
  level: number, scale: number, speaking: boolean, idle: boolean, core: ReturnType<typeof getBrowserAudioCore>, glow?: number, listening = false,
) {
  const prime = model === 'prime';
  const { openY, scaleX, curve } = morph;
  const id = MOODS[mood] ?? 0;
  const frame = new Float64Array(glow === undefined ? 10 : 32);
  frame.set([prime ? 2 : 1, id, openY, scaleX, curve, level, scale, +speaking, +idle, glow === undefined ? 0 : morph.teeth]);
  if (glow !== undefined) frame.set([glow, +listening], 10);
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
    if (glow !== undefined) {
      const active = speaking || (!prime && listening);
      const [half, offset, depth, cap, opacity, tongue, radius, tint, stroke, blur] = prime
        ? [.31, 1.4, .23, .72, .66, .76, .12, .32, 3.5, 2.5]
        : [.34, 1.5, .24, .68, .62, .72, .13, .34, 3.2, 2.8];
      frame.set([
        90 - width * half, top + offset, width * (2 * half), Math.min(7, height * depth),
        speaking ? Math.min(cap, morph.teeth * opacity) : 0, top + height * tongue, width * .23,
        Math.max(1, height * radius), speaking ? tint : 0, speaking ? stroke : 3, (blur + level * 1.8) * glow,
        prime && !speaking ? .2 : (prime ? .35 : .28) + (active ? level * .6 : 0), speaking ? 1.03 + level * .06 : 1,
      ], 10);
      const center = prime ? 4 : 3;
      for (let i = 0; i <= center * 2; i++) {
        const peak = (prime ? 15 : 14) - Math.abs(i - center) * (prime ? 1.8 : 2);
        frame[23 + i] = 3 + (active ? level * peak : 0);
      }
    }
  }
  return frame;
}

function contour(frame: Float64Array, prime: boolean) {
  const [, , , , , top, height, width, eyeScale, browRotation] = frame;
  const at = (i: number) => prime ? frame[i] : frame[i].toFixed(2);
  const left = at(0), right = at(1), mid = at(2), upper = at(3), lower = at(4);
  const path = `M ${left} ${mid} Q 90 ${upper} ${right} ${mid} Q 90 ${lower} ${left} ${mid} Z`;
  return { path, top, height, width, eyeScale, browRotation };
}

export function faceGeometry(
  model: Model, mood: Mood, morph: VisemeMorphTarget, level: number, scale: number,
  speaking: boolean, idle: boolean, core = getBrowserAudioCore(),
) {
  return contour(project(model, mood, morph, level, scale, speaking, idle, core), model === 'prime');
}

// The complete frame also carries the interior, light and meter in one synchronous call.
export function faceFrame(
  model: Model, mood: Mood, morph: VisemeMorphTarget, level: number, scale: number,
  speaking: boolean, idle: boolean, glow: number, listening: boolean, core = getBrowserAudioCore(),
) {
  const frame = project(model, mood, morph, level, scale, speaking, idle, core, glow, listening);
  const prime = model === 'prime';
  const [x, y, width, height, toothOpacity, cy, rx, ry, tongueOpacity, strokeWidth, blur, opacity, pupilScale] = frame.subarray(10);
  return { ...contour(frame, prime), teeth: { x, y, width, height }, toothOpacity, tongue: { cy, rx, ry },
    tongueOpacity, strokeWidth, blur, opacity, pupilScale, bars: frame.subarray(23, prime ? 32 : 30) };
}
