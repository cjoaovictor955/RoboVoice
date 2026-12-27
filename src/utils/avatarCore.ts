import type { AvatarProfile, MouthStyle, VisemeMorphTarget, VisemeType } from '../types';
import { getBrowserAudioCore } from './browserAudioCore';

// ABI de avatar.rs. O cabeçalho de 15 campos é seguido por 15 LEDs e 55 pontos da boca.
const MOUTH: Record<MouthStyle, number> = {
  cyber_viseme: 0, spectrum_equalizer: 1, matrix_dots: 2, neon_aperture: 3, segmented_bars: 4,
};
const SHAPE: Record<VisemeType, number> = {
  REST: 0, AA: 1, SURPRISE: 1, EE: 2, OO: 3, FV: 4, MBP: 4, TH_SZ: 4, SMILE: 4,
};

export function avatarFrame(
  profile: Pick<AvatarProfile, 'mouthStyle' | 'eyeStyle'>, morph: VisemeMorphTarget, viseme: VisemeType,
  level: number, speaking: boolean, motion: boolean, blink: boolean, look: { x: number; y: number },
  glow: number, core = getBrowserAudioCore(),
) {
  const { openY, scaleX, curve, teeth, glowBoost } = morph;
  const style = MOUTH[profile.mouthStyle] ?? 0;
  const eye = profile.eyeStyle === 'segmented_led' ? 1 : profile.eyeStyle === 'pixel_matrix' ? 2 : 0;
  const shape = SHAPE[viseme] ?? 4;
  const frame = new Float64Array(15 + 15 + 55);
  const eyes = frame.subarray(15, eye === 2 ? 27 : 30);
  const mouth = frame.subarray(30);
  if (core) {
    frame.set([openY, scaleX, curve, teeth, glowBoost, level, +speaking, +motion, look.x, look.y, glow,
      style, eye, +blink, shape]);
  }

  if (!core?.runKernel('avatar', frame)) {
    const w = 90 * scaleX;
    const h = Math.max(4, 35 * openY);
    frame.set([
      speaking && motion ? level * 6 : 0, look.x * 14, look.y * 10,
      12 * glow * (1 + level * 0.4), 14 * glowBoost * (1 + level * 0.5),
      150 - w, 150 + w, 60 - h - curve * 12, 60 + h + curve * 14,
      150 - w * 0.7, 150 + w * 0.7, Math.max(2, 8 * openY), teeth * 0.85,
      Math.max(24, 2 * w * (speaking ? 0.9 : 0.4)), Math.max(6, 60 * openY),
    ]);
    if (eye) {
      for (let i = 0; i < eyes.length; i++) {
        const lit = blink ? Math.floor(i / (eyes.length / 3)) === 1 : eye === 2 || (i % 5 > 0 && i % 5 < 4);
        if (lit) eyes[i] = speaking && eye === 1 ? 1 + Math.sin(i + level * 10) * 0.2 : 1;
      }
    }
    if (style === 1) {
      for (let i = 0; i < 15; i++) {
        const weight = 1 - Math.abs(i - 7) / 7;
        mouth[i] = speaking ? Math.max(6, Math.sin(i * 0.8 + level * 12) * 45 * openY + 8) : Math.max(4, weight * 12);
        mouth[15 + i] = 0.4 + weight * 0.6;
      }
    } else if (style === 2) {
      for (let i = 0; i < mouth.length; i++) {
        const x = Math.abs(i % 11 - 5);
        const y = Math.abs(Math.floor(i / 11) - 2);
        mouth[i] = Number(shape === 1 ? x <= 3 : shape === 2 ? y <= 1 : shape === 3 ? x <= 2 && x + y > 0
          : x <= 4 && y <= Number(shape !== 0 && speaking));
      }
    } else if (style === 4) {
      mouth.set([0.4, 0.7, 1, 1.2, 1, 0.7, 0.4].map(k => Math.max(6, 48 * openY * k * (speaking ? 1 : 0.2))));
    }
  }
  const [bounce, pupilX, pupilY, eyeGlow, mouthGlow, left, right, top, bottom, toothL, toothR, radius,
    toothOpacity, width, height] = frame;
  return { bounce, pupilX, pupilY, eyeGlow, mouthGlow, left, right, top, bottom, toothL, toothR, radius,
    toothOpacity, width, height, eyes, mouth };
}
