import { getBrowserAudioCore } from './browserAudioCore';
import type { ConversationStage } from '../components/VoiceChat';
import type { Expression, VisemeMorphTarget } from '../types';
import type { AuraSpeechMood } from './faceBehavior';

export type TabletPose = 'welcome' | 'rest' | 'curious' | 'attentive' | 'ready' | 'thinking' | 'gentle' | 'delighted' | 'sleepy' | 'surprised';

export function tabletPose(stage: ConversationStage, expression: Expression, mood: AuraSpeechMood | null): TabletPose {
  switch (stage) {
    case 'listening': case 'acquiring': return 'attentive';
    case 'ready': return 'ready';
    case 'transcribing': case 'thinking': return 'thinking';
    case 'speaking':
      if (mood === 'happy') return 'delighted';
      if (mood === 'caring') return 'gentle';
      if (mood === 'curious') return 'curious';
      if (mood === 'focused') return 'attentive';
      return 'rest';
    case 'idle':
      if (expression === 'happy') return 'welcome';
      if (expression === 'thinking' || expression === 'surprised' || expression === 'sleepy') return expression;
      if (expression === 'focused') return 'attentive';
      if (expression === 'glitch') return 'curious';
      return 'rest';
  }
}

export function touchGaze(x: number, y: number, width: number, height: number) {
  const axis = (point: number, size: number) => size > 0 ? Math.max(-1, Math.min(1, 2 * point / size - 1)) : 0;
  return { x: axis(x, width), y: axis(y, height), wink: x < width / 2 ? 'left' : 'right' };
}

// Keep the top and bottom lips together for closed consonants, even when audio is loud.
export function tabletLips(morph: VisemeMorphTarget, level: number, core = getBrowserAudioCore()) {
  if (core) {
    const frame = new Float64Array([0, morph.openY, morph.scaleX, morph.roundness, morph.curve, morph.teeth, level]);
    if (core.runKernel('face', frame)) {
      const [halfWidth, opening, bend, teeth] = frame;
      return { halfWidth, opening, bend, teeth };
    }
  }
  const open = Math.max(0, Math.min(1, morph.openY));
  const roundness = Math.min(1, Math.max(0, morph.roundness));
  const halfWidth = Math.min(62, Math.max(19, 45 * morph.scaleX - roundness * 5));
  const opening = open * (35 + 7 * Math.max(0, Math.min(1, level)));
  const bend = 8 + morph.curve * 13;
  return { halfWidth, opening, bend, teeth: Math.min(1, Math.max(0, morph.teeth)) };
}
