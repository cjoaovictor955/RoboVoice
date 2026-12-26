import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ConversationStage } from './VoiceChat';
import type { AvatarProfile, Expression, VisemeMorphTarget } from '../types';
import type {
  ConversationAppearance,
  ConversationEyeStyle,
  ConversationGestureStyle,
  EditableFacePartId,
} from '../utils/conversationAppearance';
import {
  auraGestureDuration,
  inferAuraGestureFromSpeech,
  inferAuraMoodFromSpeech,
  motionStyleMultiplier,
} from '../utils/faceBehavior';
import type { AuraGesture, AuraSpeechMood } from '../utils/faceBehavior';
import { facePartTranslate } from '../utils/faceLayout';

export interface GesturePreviewRequest {
  gesture: AuraGesture;
  token: number;
}

interface AuraPrimeFaceProps {
  profile: AvatarProfile;
  currentMorph: VisemeMorphTarget;
  expression: Expression;
  isSpeaking: boolean;
  audioLevel: number;
  stage: ConversationStage;
  appearance: ConversationAppearance;
  accent: string;
  secondaryAccent: string;
  glow: number;
  motionIntensity: number;
  spokenText?: string;
  fullscreen: boolean;
  previewGesture?: GesturePreviewRequest | null;
  faceEditor?: {
    active: boolean;
    selectedPart: EditableFacePartId | null;
    onPointerDown: (part: EditableFacePartId, event: React.PointerEvent<HTMLElement | SVGSVGElement>) => void;
    onScale: (part: EditableFacePartId, delta: number) => void;
  };
}

type AuraMood = Expression | AuraSpeechMood;

const FACE_GEOMETRY = {
  'soft-square': { width: 280, height: 300, radius: '36% 36% 42% 42% / 28% 28% 52% 52%', clip: undefined },
  oval: { width: 252, height: 304, radius: '48%', clip: undefined },
  round: { width: 280, height: 280, radius: '50%', clip: undefined },
  wide: { width: 298, height: 265, radius: '42% 42% 34% 34% / 34% 34% 48% 48%', clip: undefined },
  android: { width: 274, height: 300, radius: '30% 30% 46% 46% / 22% 22% 58% 58%', clip: undefined },
  shield: { width: 282, height: 304, radius: '34%', clip: 'polygon(12% 0,88% 0,100% 18%,94% 73%,75% 94%,50% 100%,25% 94%,6% 73%,0 18%)' },
} as const;

const GESTURE_LABELS: Record<AuraGesture, string> = {
  none: '',
  greet: 'A Aura está cumprimentando',
  confirm: 'A Aura está confirmando que concluiu',
  idea: 'A Aura teve uma ideia',
  care: 'A Aura demonstra acolhimento',
};

function colorWithAlpha(color: string, alpha: number): string {
  const normalized = color.trim().replace('#', '');
  const safeAlpha = Math.min(1, Math.max(0, alpha));
  if (!/^[\da-f]{6}$/iu.test(normalized)) return `rgba(34, 211, 238, ${safeAlpha})`;
  const value = Number.parseInt(normalized, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${safeAlpha})`;
}

function shellSurface(
  appearance: ConversationAppearance,
  accent: string,
  secondaryAccent: string,
): string {
  if (appearance.shellStyle === 'porcelain') {
    return [
      'linear-gradient(118deg, rgba(255,255,255,.94), rgba(203,213,225,.88) 36%, rgba(100,116,139,.78) 76%, rgba(30,41,59,.92))',
      `radial-gradient(circle at 34% 18%, ${colorWithAlpha(accent, 0.24)}, transparent 34%)`,
    ].join(',');
  }
  if (appearance.shellStyle === 'carbon') {
    return [
      'repeating-linear-gradient(135deg,rgba(255,255,255,.035) 0 2px,transparent 2px 7px)',
      `radial-gradient(circle at 45% 18%, ${colorWithAlpha(accent, 0.15)}, transparent 35%)`,
      'linear-gradient(155deg,#151b26,#05080e 64%,#010307)',
    ].join(',');
  }
  if (appearance.shellStyle === 'hologram') {
    return [
      `linear-gradient(180deg,${colorWithAlpha(accent, 0.11)},${colorWithAlpha(secondaryAccent, 0.035)})`,
      'repeating-linear-gradient(0deg,rgba(255,255,255,.035) 0 1px,transparent 1px 5px)',
      'rgba(3,8,16,.58)',
    ].join(',');
  }
  return [
    'linear-gradient(118deg,rgba(255,255,255,.14),transparent 20%,rgba(255,255,255,.035) 52%,transparent 72%)',
    `radial-gradient(circle at 36% 14%,${colorWithAlpha(accent, 0.2)},transparent 32%)`,
    `radial-gradient(circle at 70% 78%,${colorWithAlpha(secondaryAccent, 0.12)},transparent 42%)`,
    'linear-gradient(158deg,rgba(36,48,65,.98),rgba(8,13,22,.995) 58%,rgba(2,5,11,.99))',
  ].join(',');
}

function GestureGlyph({ gesture, accent, secondaryAccent }: {
  gesture: Exclude<AuraGesture, 'none'>;
  accent: string;
  secondaryAccent: string;
}) {
  if (gesture === 'idea') {
    return (
      <svg viewBox="0 0 120 140" className="h-full w-full overflow-visible" aria-hidden="true">
        <motion.circle cx="60" cy="54" r="29" fill={colorWithAlpha(accent, 0.08)} stroke={accent} strokeWidth="3" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.65 }} />
        <motion.path d="M45 55c0-9 6-17 15-17s15 8 15 17c0 7-4 11-8 16-3 3-4 7-4 11h-7c0-4-1-8-4-11-4-5-7-9-7-16Z" fill={colorWithAlpha(accent, 0.2)} stroke={accent} strokeWidth="3" strokeLinejoin="round" initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2 }} />
        <path d="M53 89h14M55 97h10" stroke={secondaryAccent} strokeWidth="4" strokeLinecap="round" />
        {[[-2, 52, 23, 52], [97, 52, 122, 52], [15, 11, 32, 28], [88, 28, 105, 11], [60, -5, 60, 20]].map((line, index) => (
          <motion.line key={index} x1={line[0]} y1={line[1]} x2={line[2]} y2={line[3]} stroke={index % 2 ? secondaryAccent : accent} strokeWidth="3" strokeLinecap="round" initial={{ opacity: 0, pathLength: 0 }} animate={{ opacity: 0.85, pathLength: 1 }} transition={{ delay: 0.35 + index * 0.08 }} />
        ))}
      </svg>
    );
  }

  if (gesture === 'care') {
    return (
      <svg viewBox="0 0 120 140" className="h-full w-full overflow-visible" aria-hidden="true">
        <motion.path d="M60 111 19 72C-4 48 10 18 36 18c12 0 20 6 24 15 4-9 12-15 24-15 26 0 40 30 17 54Z" fill={colorWithAlpha(secondaryAccent, 0.12)} stroke={secondaryAccent} strokeWidth="3.5" strokeLinejoin="round" initial={{ pathLength: 0, scale: 0.72 }} animate={{ pathLength: 1, scale: [0.72, 1.08, 1] }} transition={{ duration: 0.9 }} />
        <motion.path d="M31 62h17l7-15 12 31 8-16h15" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.5, duration: 0.55 }} />
      </svg>
    );
  }

  if (gesture === 'confirm') {
    return (
      <svg viewBox="0 0 120 150" className="h-full w-full overflow-visible" aria-hidden="true">
        <motion.path d="M42 67v65h44c13 0 21-9 23-20l7-35c2-10-4-18-14-18H75l6-28c3-13-4-22-13-23-7-1-10 4-12 11L41 59" fill={colorWithAlpha(accent, 0.12)} stroke={accent} strokeWidth="4" strokeLinejoin="round" initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.72 }} />
        <rect x="12" y="64" width="31" height="72" rx="12" fill={colorWithAlpha(secondaryAccent, 0.16)} stroke={secondaryAccent} strokeWidth="4" />
        <circle cx="27.5" cy="119" r="3.5" fill={accent} />
        <motion.path d="m68 94 10 10 22-27" fill="none" stroke={secondaryAccent} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.55, duration: 0.4 }} />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 130 160" className="h-full w-full overflow-visible" aria-hidden="true">
      <motion.path d="M36 76 25 42c-3-9 2-16 9-17 6-1 10 3 12 9l8 25-5-38c-1-9 4-15 11-15 6 0 10 5 11 12l4 38 2-35c1-8 6-13 12-12 7 1 10 7 9 15l-2 37 7-25c2-8 8-11 14-9 7 2 9 9 7 16l-10 42c-5 23-22 42-45 43-26 1-42-14-48-35L22 88c-3-9 1-17 8-19 6-2 11 2 15 10l8 15" fill={colorWithAlpha(accent, 0.12)} stroke={accent} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 0.75 }} />
      <path d="M45 80c14 8 31 7 43-1M51 96c13 5 25 4 36-2" fill="none" stroke={secondaryAccent} strokeWidth="2.5" strokeLinecap="round" opacity="0.72" />
    </svg>
  );
}

function ContextGesture({
  gesture,
  accent,
  secondaryAccent,
  fullscreen,
  gestureStyle,
}: {
  gesture: AuraGesture;
  accent: string;
  secondaryAccent: string;
  fullscreen: boolean;
  gestureStyle: ConversationGestureStyle;
}) {
  const reduceMotion = useReducedMotion();
  if (gesture === 'none') return null;
  const robotic = gestureStyle === 'robotic';
  const hologram = gestureStyle === 'hologram';
  return (
    <motion.div
      key={gesture}
      role="img"
      aria-label={GESTURE_LABELS[gesture]}
      className={`pointer-events-none absolute z-30 ${gesture === 'idea' ? 'right-0 -top-2' : '-right-3 top-[52%]'}`}
      initial={reduceMotion ? false : { opacity: 0, scale: 0.55, x: 24, y: 18 }}
      animate={reduceMotion ? { opacity: 1 } : gesture === 'greet'
        ? { opacity: 1, scale: fullscreen ? 1.08 : 0.9, x: 0, y: 0, rotate: [0, -12, 13, -9, 7, 0] }
        : { opacity: 1, scale: fullscreen ? 1.08 : 0.9, x: 0, y: [4, -3, 0], rotate: 0 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.68, x: 14, y: 10 }}
      transition={{ duration: reduceMotion ? 0 : gesture === 'greet' ? 1.35 : 0.72, ease: 'easeOut' }}
    >
      <div
        className={`relative h-28 w-24 sm:h-32 sm:w-28 ${robotic ? 'rounded-2xl border p-1.5' : hologram ? 'overflow-hidden rounded-[2rem] border border-dashed p-1 opacity-90' : ''}`}
        style={{
          filter: `drop-shadow(0 0 10px ${colorWithAlpha(accent, 0.6)}) drop-shadow(0 0 24px ${colorWithAlpha(secondaryAccent, 0.32)})`,
          borderColor: robotic || hologram ? colorWithAlpha(accent, hologram ? 0.48 : 0.28) : undefined,
          background: robotic
            ? `linear-gradient(145deg,${colorWithAlpha(accent, 0.08)},rgba(2,6,16,.45))`
            : hologram
              ? `repeating-linear-gradient(0deg,${colorWithAlpha(accent, 0.09)} 0 1px,transparent 1px 5px)`
              : undefined,
          clipPath: robotic ? 'polygon(12% 0,88% 0,100% 12%,100% 88%,88% 100%,12% 100%,0 88%,0 12%)' : undefined,
        }}
      >
        <span className="relative z-10 block h-full w-full"><GestureGlyph gesture={gesture} accent={accent} secondaryAccent={secondaryAccent} /></span>
        {robotic && <><span className="absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-current" style={{ color: accent }} /><span className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-current" style={{ color: secondaryAccent }} /></>}
        {hologram && <motion.span className="absolute inset-x-1 top-0 z-20 h-px bg-white/55" animate={{ y: [0, 112, 0], opacity: [0, 0.9, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }} />}
      </div>
    </motion.div>
  );
}

export const AuraPrimeFace: React.FC<AuraPrimeFaceProps> = ({
  profile,
  currentMorph,
  expression,
  isSpeaking,
  audioLevel,
  stage,
  appearance,
  accent,
  secondaryAccent,
  glow,
  motionIntensity,
  spokenText = '',
  fullscreen,
  previewGesture = null,
  faceEditor,
}) => {
  const reduceMotion = useReducedMotion();
  const gradientId = useId().replace(/:/gu, '');
  const [isBlinking, setIsBlinking] = useState(false);
  const [gesture, setGesture] = useState<AuraGesture>('none');
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const gestureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenTextRef = useRef('');
  const level = Math.min(1, Math.max(0, audioLevel));
  const behavior = (reduceMotion ? 0 : motionIntensity) * motionStyleMultiplier(appearance.motionStyle);
  const isListening = stage === 'listening' || stage === 'acquiring';
  const isThinking = stage === 'thinking' || stage === 'transcribing';
  const speechMood = useMemo(() => inferAuraMoodFromSpeech(spokenText), [spokenText]);
  const mood: AuraMood = isThinking ? 'thinking' : isListening ? 'focused' : isSpeaking ? (speechMood ?? 'talking') : expression;
  const geometry = FACE_GEOMETRY[appearance.faceShape];
  const hologram = appearance.shellStyle === 'hologram';
  const porcelain = appearance.shellStyle === 'porcelain';
  const editablePartProps = (part: EditableFacePartId) => {
    const transform = appearance.faceParts[part];
    const active = Boolean(faceEditor?.active);
    const selected = active && faceEditor?.selectedPart === part;
    return {
      style: {
        translate: facePartTranslate(part, transform),
        scale: transform.scale,
        cursor: active ? 'grab' : undefined,
        outline: selected ? `2px solid ${accent}` : active ? '1px dashed rgba(255,255,255,.2)' : undefined,
        outlineOffset: selected ? '6px' : '3px',
        touchAction: active ? 'none' : undefined,
        pointerEvents: active ? 'auto' : undefined,
      } as React.CSSProperties,
      onPointerDown: active ? (event: React.PointerEvent<HTMLElement | SVGSVGElement>) => faceEditor?.onPointerDown(part, event) : undefined,
      onWheel: active ? (event: React.WheelEvent<HTMLElement | SVGSVGElement>) => {
        event.preventDefault();
        event.stopPropagation();
        faceEditor?.onScale(part, event.deltaY < 0 ? 0.05 : -0.05);
      } : undefined,
    };
  };

  const showGesture = useCallback((nextGesture: AuraGesture) => {
    if (gestureTimerRef.current) clearTimeout(gestureTimerRef.current);
    setGesture(nextGesture);
    const duration = auraGestureDuration(nextGesture);
    if (duration > 0) gestureTimerRef.current = setTimeout(() => setGesture('none'), duration);
  }, []);

  useEffect(() => {
    if (!previewGesture || previewGesture.gesture === 'none') return;
    showGesture(previewGesture.gesture);
  }, [previewGesture, showGesture]);

  useEffect(() => {
    if (!isSpeaking) {
      lastSpokenTextRef.current = '';
      return;
    }
    const cleanText = spokenText.trim();
    if (!cleanText || cleanText === lastSpokenTextRef.current || appearance.gestureMode === 'off') return;
    lastSpokenTextRef.current = cleanText;
    const inferred = inferAuraGestureFromSpeech(cleanText);
    if (inferred !== 'none') showGesture(inferred);
  }, [appearance.gestureMode, isSpeaking, showGesture, spokenText]);

  useEffect(() => () => {
    if (gestureTimerRef.current) clearTimeout(gestureTimerRef.current);
  }, []);

  useEffect(() => {
    if (behavior === 0) {
      setIsBlinking(false);
      return;
    }
    let blinkTimer: ReturnType<typeof setTimeout> | null = null;
    let reopenTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const schedule = () => {
      const base = Math.max(2_000, profile.blinkInterval * 1_000);
      blinkTimer = setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);
        reopenTimer = setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);
          schedule();
        }, 105);
      }, (base * (0.72 + Math.random() * 0.58)) / Math.max(0.55, behavior));
    };
    schedule();
    return () => {
      cancelled = true;
      if (blinkTimer) clearTimeout(blinkTimer);
      if (reopenTimer) clearTimeout(reopenTimer);
    };
  }, [behavior, profile.blinkInterval]);

  useEffect(() => {
    if (behavior === 0 || isListening) {
      setGaze({ x: 0, y: 0 });
      return;
    }
    if (isThinking) {
      setGaze({ x: 4.5, y: -4.5 });
      return;
    }

    let gazeTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const scheduleGaze = () => {
      if (cancelled) return;
      const speakingRange = isSpeaking ? 2.2 : 4.8;
      const nextX = (Math.random() - 0.5) * speakingRange * 2;
      const nextY = (Math.random() - 0.56) * (isSpeaking ? 2.2 : 3.8);
      setGaze({ x: nextX, y: nextY });
      gazeTimer = setTimeout(scheduleGaze, (1_250 + Math.random() * 2_100) / Math.max(0.65, behavior));
    };
    gazeTimer = setTimeout(scheduleGaze, 650);
    return () => {
      cancelled = true;
      if (gazeTimer) clearTimeout(gazeTimer);
    };
  }, [behavior, isListening, isSpeaking, isThinking]);

  const mouth = useMemo(() => {
    const open = isSpeaking ? Math.min(1, Math.max(0.08, currentMorph.openY * 0.88 + level * 0.18)) : mood === 'surprised' ? 0.45 : 0.03;
    const smile = mood === 'happy' ? 9 : mood === 'confident' ? 6 : mood === 'caring' ? 3 : mood === 'sleepy' ? -2 : 0;
    const naturalWidth = isSpeaking ? Math.min(134, Math.max(66, 96 * currentMorph.scaleX)) : mood === 'happy' || mood === 'confident' ? 104 : 78;
    const width = Math.min(160, naturalWidth * appearance.mouthScale);
    const height = isSpeaking ? 7 + open * 43 : mood === 'surprised' ? 31 : smile ? 12 : 4;
    const left = 90 - width / 2;
    const right = 90 + width / 2;
    const middle = 39;
    const top = middle - height / 2 - smile * 0.22;
    const bottom = middle + height / 2 + smile * 0.68 + currentMorph.curve * 2;
    return {
      path: `M ${left} ${middle} Q 90 ${top - currentMorph.curve * 2 + smile} ${right} ${middle} Q 90 ${bottom + smile} ${left} ${middle} Z`,
      top,
      height,
      width,
    };
  }, [appearance.mouthScale, currentMorph, isSpeaking, level, mood]);

  const eyeScaleY = isBlinking
    ? 0.055
    : mood === 'sleepy'
      ? 0.4
      : mood === 'surprised'
        ? 1.16
        : mood === 'curious'
          ? 1.06
        : mood === 'focused'
          ? 0.78
          : mood === 'caring'
            ? 0.94
            : mood === 'confident'
              ? 0.9
          : mood === 'happy'
            ? 0.88
            : 1;

  const renderEye = (side: 'left' | 'right') => {
    const left = side === 'left';
    const style: ConversationEyeStyle = appearance.eyeStyle;
    const digital = style === 'digital' || style === 'pixel';
    const anime = style === 'anime';
    const minimal = style === 'minimal';
    const capsule = style === 'capsule';
    const eyeShape = minimal ? 'h-8 w-[4.6rem] rounded-[45%]' : anime ? 'h-[3.35rem] w-[4.7rem] rounded-[50%_50%_42%_42%]' : capsule ? 'h-10 w-[4.8rem] rounded-full' : digital ? 'h-11 w-[4.6rem] rounded-xl' : 'h-12 w-[4.65rem] rounded-[47%]';
    const pupilShape = minimal ? 'h-1.5 w-12 rounded-full' : digital ? 'h-5 w-9 rounded-md' : anime ? 'h-9 w-7 rounded-[48%]' : capsule ? 'h-3 w-10 rounded-full' : 'h-7 w-7 rounded-full';
    const gazeAnimation = isThinking
      ? { x: gaze.x, y: gaze.y, scale: 0.96 }
      : isListening
        ? { x: 0, y: 0, scale: 1.08 }
        : { x: gaze.x, y: gaze.y, scale: isSpeaking ? 1.03 + level * 0.06 : 1 };
    const sideEyeScaleY = eyeScaleY * (mood === 'thinking' ? (left ? 0.84 : 0.96) : 1);

    return (
      <div className="relative flex w-[5.25rem] items-center justify-center" style={{ transform: `scale(${appearance.eyeScale})` }}>
        <motion.div
          className={`relative flex items-center justify-center overflow-hidden border ${eyeShape}`}
          style={{
            borderColor: colorWithAlpha(left ? accent : secondaryAccent, minimal ? 0 : 0.42),
            background: minimal ? 'transparent' : porcelain
              ? 'radial-gradient(circle at 50% 45%,rgba(15,23,42,.88),rgba(2,6,23,.98))'
              : `radial-gradient(circle at 50% 44%,${colorWithAlpha(left ? accent : secondaryAccent, 0.17)},rgba(2,6,16,.96) 72%)`,
            boxShadow: minimal ? 'none' : `inset 0 0 18px rgba(0,0,0,.55), 0 0 ${12 * glow}px ${colorWithAlpha(left ? accent : secondaryAccent, 0.2 * glow)}`,
          }}
          animate={{ scaleY: sideEyeScaleY, rotate: mood === 'thinking' ? (left ? -2 : 2) : 0 }}
          transition={{ duration: isBlinking ? 0.055 : 0.2, ease: 'easeOut' }}
        >
          {!minimal && <span className="absolute inset-x-1 top-0 h-[25%] rounded-b-[50%] bg-gradient-to-b from-black/55 to-transparent" />}
          {!minimal && <span className={`absolute inset-x-1 bottom-0 rounded-t-[55%] bg-gradient-to-t from-black/55 to-transparent transition-all ${mood === 'happy' || mood === 'confident' ? 'h-[25%]' : mood === 'focused' || mood === 'caring' ? 'h-[17%]' : 'h-[10%]'}`} />}
          <motion.span
            className={`relative ${pupilShape}`}
            style={{
              background: digital
                ? `repeating-linear-gradient(90deg,${accent} 0 5px,${secondaryAccent} 5px 8px,transparent 8px 10px)`
                : minimal
                  ? `linear-gradient(90deg,${secondaryAccent},#fff,${accent})`
                  : `radial-gradient(circle at 34% 28%,#fff 0 8%,${left ? accent : secondaryAccent} 18%,${left ? secondaryAccent : accent} 62%,#020617 68%)`,
              boxShadow: `0 0 ${18 * glow}px ${colorWithAlpha(left ? accent : secondaryAccent, 0.7 * glow)}`,
            }}
            animate={behavior === 0 ? undefined : gazeAnimation}
            transition={{ duration: isThinking ? 0.45 : isListening ? 0.3 : 0.32, ease: 'easeOut' }}
          >
            {!digital && !minimal && <span className="absolute inset-[3px] rounded-[inherit] border border-white/25" />}
            {!digital && !minimal && <span className="absolute left-[25%] top-[15%] h-2 w-2 rounded-full bg-white/95 shadow-[0_0_6px_white]" />}
            {!digital && !minimal && <span className="absolute bottom-[18%] right-[20%] h-1 w-1 rounded-full bg-white/60" />}
          </motion.span>
          {!minimal && !digital && <span className="pointer-events-none absolute h-9 w-9 rounded-full border border-white/[0.07]" />}
          {style === 'pixel' && <span className="pointer-events-none absolute inset-0 opacity-25 [background-image:linear-gradient(rgba(255,255,255,.3)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.3)_1px,transparent_1px)] [background-size:7px_7px]" />}
        </motion.div>
      </div>
    );
  };

  const browRotation = mood === 'thinking' || mood === 'curious' ? 8 : mood === 'focused' ? -5 : mood === 'caring' ? -3 : mood === 'surprised' ? -9 : mood === 'happy' || mood === 'confident' ? 4 : 0;
  const headAnimate = behavior === 0 ? { rotate: 0, y: 0, scale: 1 } : isThinking
    ? { rotate: -2.4 * behavior, y: -2, scale: 1 }
    : isListening
      ? { rotate: 0, y: -2, scale: 1.015 }
      : isSpeaking
        ? { rotate: [0, -0.65 * behavior, 0, 0.45 * behavior, 0], y: [0, -1.4 * behavior, 0], scale: 1 }
        : { rotate: [0, 0.55 * behavior, 0, -0.45 * behavior, 0], y: [0, -2.3 * behavior, 0], scale: 1 };

  return (
    <div className="relative flex h-[350px] w-[344px] items-start justify-center">
      {appearance.showHalo && appearance.faceParts.halo.visible && (
        <motion.div
          aria-hidden="true"
          data-face-part="halo"
          className="absolute left-1/2 top-[44%] h-[285px] w-[285px] rounded-full border"
          style={{ borderColor: colorWithAlpha(accent, 0.16), boxShadow: `inset 0 0 54px ${colorWithAlpha(accent, 0.05)}, 0 0 ${48 * glow}px ${colorWithAlpha(secondaryAccent, 0.075)}`, ...editablePartProps('halo').style }}
          onPointerDown={editablePartProps('halo').onPointerDown}
          onWheel={editablePartProps('halo').onWheel}
          animate={behavior === 0 ? undefined : { rotate: 360, scale: isListening ? [1, 1.035, 1] : [1, 1.012, 1] }}
          transition={{ rotate: { duration: 28 / Math.max(0.5, behavior), repeat: Infinity, ease: 'linear' }, scale: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } }}
        >
          <span className="absolute inset-[16px] rounded-full border border-white/[0.035]" />
          <span className="absolute left-1/2 top-[-7px] h-3.5 w-px -translate-x-1/2 bg-gradient-to-b from-white/70 to-transparent" />
          {[0, 1, 2].map((index) => <span key={index} className="absolute h-2 w-2 rounded-full" style={{ left: `${14 + index * 34}%`, top: index === 1 ? '-4px' : `${24 + index * 18}%`, backgroundColor: index % 2 ? secondaryAccent : accent, boxShadow: `0 0 12px ${index % 2 ? secondaryAccent : accent}` }} />)}
        </motion.div>
      )}

      {appearance.showShoulders && appearance.faceParts.shoulders.visible && (
        <div aria-hidden="true" data-face-part="shoulders" className="absolute bottom-0 left-1/2 h-24 w-[330px] max-w-full overflow-hidden" {...editablePartProps('shoulders')}>
          <div className="absolute bottom-[-55px] left-1/2 h-36 w-[330px] -translate-x-1/2 rounded-[50%_50%_18%_18%] border border-white/10" style={{ background: porcelain ? `radial-gradient(circle at 50% 0,${colorWithAlpha(accent, 0.18)},transparent 30%),linear-gradient(145deg,#dbe4ed,#718096 52%,#202b3a)` : `radial-gradient(circle at 50% 0,${colorWithAlpha(accent, 0.12)},transparent 32%),linear-gradient(155deg,rgba(27,38,53,.92),rgba(3,7,14,.98))`, boxShadow: 'inset 0 1px rgba(255,255,255,.12)' }} />
          <div className="absolute bottom-10 left-1/2 h-12 w-16 -translate-x-1/2 rounded-b-2xl border-x border-white/10" style={{ background: porcelain ? `linear-gradient(90deg,#526173,${colorWithAlpha(accent, 0.2)},#526173)` : `linear-gradient(90deg,rgba(3,7,14,.98),${colorWithAlpha(accent, 0.12)},rgba(3,7,14,.98))` }} />
          <motion.span className="absolute bottom-[11px] left-1/2 h-2 w-2 -translate-x-1/2 rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 18px ${accent}` }} animate={behavior === 0 ? undefined : { opacity: [0.35, 1, 0.35], scale: [0.8, 1.15, 0.8] }} transition={{ duration: 2.4, repeat: Infinity }} />
        </div>
      )}

      <motion.div
        className="relative shrink-0"
        style={{ width: geometry.width, height: geometry.height, marginTop: 308 - geometry.height }}
        animate={headAnimate}
        transition={{ duration: behavior === 0 ? 0 : isSpeaking ? 1.35 : isThinking || isListening ? 0.55 : 6 / Math.max(0.58, behavior), repeat: behavior > 0 && (isSpeaking || (!isThinking && !isListening)) ? Infinity : 0, ease: 'easeInOut' }}
      >
        {appearance.faceParts.leftEar.visible && <div
          aria-hidden="true"
          className="absolute -left-4 top-[31%] h-24 w-8 rounded-[55%_20%_20%_55%] border"
          style={{ borderColor: colorWithAlpha(accent, 0.25), background: `linear-gradient(90deg,${colorWithAlpha(accent, 0.12)},rgba(3,7,14,.96))`, boxShadow: `0 0 20px ${colorWithAlpha(accent, isListening ? 0.32 : 0.12)}`, ...editablePartProps('leftEar').style }}
          onPointerDown={editablePartProps('leftEar').onPointerDown}
          onWheel={editablePartProps('leftEar').onWheel}
        >
          <motion.span className="absolute left-1/2 top-1/2 h-9 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: accent }} animate={isListening && behavior > 0 ? { scaleY: [0.45, 1, 0.45], opacity: [0.35, 1, 0.35] } : { opacity: 0.45 }} transition={{ duration: 0.9, repeat: Infinity }} />
        </div>}
        {appearance.faceParts.rightEar.visible && <div
          aria-hidden="true"
          className="absolute -right-4 top-[31%] h-24 w-8 rounded-[20%_55%_55%_20%] border"
          style={{ borderColor: colorWithAlpha(secondaryAccent, 0.25), background: `linear-gradient(90deg,rgba(3,7,14,.96),${colorWithAlpha(secondaryAccent, 0.12)})`, boxShadow: `0 0 20px ${colorWithAlpha(secondaryAccent, isListening ? 0.32 : 0.12)}`, ...editablePartProps('rightEar').style }}
          onPointerDown={editablePartProps('rightEar').onPointerDown}
          onWheel={editablePartProps('rightEar').onWheel}
        >
          <motion.span className="absolute left-1/2 top-1/2 h-9 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: secondaryAccent }} animate={isListening && behavior > 0 ? { scaleY: [1, 0.45, 1], opacity: [1, 0.35, 1] } : { opacity: 0.45 }} transition={{ duration: 0.9, repeat: Infinity }} />
        </div>}

        <div
          data-face-outline="aura"
          className="absolute inset-0 overflow-hidden border"
          style={{
            borderRadius: geometry.radius,
            clipPath: geometry.clip,
            borderColor: hologram ? colorWithAlpha(accent, 0.55) : 'rgba(255,255,255,.14)',
            background: shellSurface(appearance, accent, secondaryAccent),
            boxShadow: hologram
              ? `inset 0 0 34px ${colorWithAlpha(accent, 0.1)},0 0 ${38 * glow}px ${colorWithAlpha(accent, 0.17)}`
              : `inset 0 1px rgba(255,255,255,.16),inset 16px 0 38px ${colorWithAlpha(accent, 0.055)},inset -16px 0 38px ${colorWithAlpha(secondaryAccent, 0.05)},inset 0 -38px 75px rgba(0,0,0,.5),0 28px 70px rgba(0,0,0,.52),0 0 ${45 * glow}px ${colorWithAlpha(accent, 0.1)}`,
          }}
        >
          <div aria-hidden="true" className="absolute inset-[8px] rounded-[inherit] border border-white/[0.055]" />
          <div aria-hidden="true" className="absolute inset-x-[13%] top-3 h-px bg-gradient-to-r from-transparent via-white/28 to-transparent" />
          <div aria-hidden="true" className="absolute left-[8%] top-[18%] h-[56%] w-px bg-gradient-to-b from-transparent via-white/12 to-transparent" />
          <div aria-hidden="true" className="absolute right-[8%] top-[18%] h-[56%] w-px bg-gradient-to-b from-transparent via-white/8 to-transparent" />

          <div
            aria-hidden="true"
            className="absolute inset-x-[6%] top-[21%] h-[39%] rounded-[42%] border"
            style={{
              borderColor: colorWithAlpha(accent, porcelain ? 0.18 : 0.1),
              background: porcelain
                ? 'linear-gradient(180deg,rgba(255,255,255,.12),rgba(30,41,59,.08))'
                : `linear-gradient(180deg,rgba(1,4,10,.28),${colorWithAlpha(accent, 0.035)},rgba(1,4,10,.12))`,
              boxShadow: `inset 0 12px 28px rgba(0,0,0,.12),0 1px rgba(255,255,255,.04)`,
            }}
          />
          <div aria-hidden="true" className="absolute inset-x-[18%] bottom-[5%] h-[29%] rounded-[42%_42%_34%_34%] border border-white/[0.045] bg-gradient-to-b from-transparent to-black/10" />
          <span aria-hidden="true" className="absolute bottom-[8%] left-[12%] h-[29%] w-px -rotate-[14deg] bg-gradient-to-b from-transparent via-white/10 to-transparent" />
          <span aria-hidden="true" className="absolute bottom-[8%] right-[12%] h-[29%] w-px rotate-[14deg] bg-gradient-to-b from-transparent via-white/10 to-transparent" />

          {hologram && <motion.div aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-cyan-100/40" animate={behavior === 0 ? undefined : { y: [0, geometry.height, 0], opacity: [0, 0.8, 0] }} transition={{ duration: 4.5, repeat: Infinity, ease: 'linear' }} />}
        </div>

        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-[29%] grid w-[84%] -translate-x-1/2 grid-cols-2 items-center justify-items-center">
            {appearance.faceParts.leftBrow.visible && <motion.span data-face-part="leftBrow" className="absolute left-1/4 -top-5 h-4 w-14 rounded-[50%] border-t-[3px]" style={{ borderColor: accent, filter: `drop-shadow(0 0 5px ${colorWithAlpha(accent, 0.68)})`, ...editablePartProps('leftBrow').style }} onPointerDown={editablePartProps('leftBrow').onPointerDown} onWheel={editablePartProps('leftBrow').onWheel} animate={{ rotate: -browRotation, y: mood === 'surprised' ? -4 : 0, scaleX: mood === 'focused' ? 0.92 : 1 }} />}
            {appearance.faceParts.rightBrow.visible && <motion.span data-face-part="rightBrow" className="absolute left-3/4 -top-5 h-4 w-14 rounded-[50%] border-t-[3px]" style={{ borderColor: secondaryAccent, filter: `drop-shadow(0 0 5px ${colorWithAlpha(secondaryAccent, 0.68)})`, ...editablePartProps('rightBrow').style }} onPointerDown={editablePartProps('rightBrow').onPointerDown} onWheel={editablePartProps('rightBrow').onWheel} animate={{ rotate: browRotation, y: mood === 'surprised' ? -4 : 0, scaleX: mood === 'focused' ? 0.92 : 1 }} />}
            {appearance.faceParts.leftEye.visible && <div data-face-part="leftEye" className="col-start-1 row-start-1" {...editablePartProps('leftEye')}>{renderEye('left')}</div>}
            {appearance.faceParts.rightEye.visible && <div data-face-part="rightEye" className="col-start-2 row-start-1" {...editablePartProps('rightEye')}>{renderEye('right')}</div>}
          </div>

          <span aria-hidden="true" className="absolute left-[18%] top-[51%] h-4 w-12 rounded-full blur-lg" style={{ backgroundColor: colorWithAlpha(accent, mood === 'happy' || mood === 'caring' || mood === 'confident' ? 0.25 : 0.11) }} />
          <span aria-hidden="true" className="absolute right-[18%] top-[51%] h-4 w-12 rounded-full blur-lg" style={{ backgroundColor: colorWithAlpha(secondaryAccent, mood === 'happy' || mood === 'caring' || mood === 'confident' ? 0.25 : 0.11) }} />
          {appearance.faceParts.nose.visible && <span aria-hidden="true" data-face-part="nose" className="absolute left-1/2 top-[48%] flex h-9 w-8 justify-center" {...editablePartProps('nose')}><span className="h-full w-px bg-gradient-to-b from-white/25 to-transparent" /></span>}

          {appearance.faceParts.mouth.visible && <svg viewBox="0 0 180 82" data-face-part="mouth" className="absolute left-1/2 top-[57%] h-[82px] w-[72%] overflow-visible" aria-hidden="true" {...editablePartProps('mouth')}>
            <defs>
              <linearGradient id={`${gradientId}-mouth`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={accent} /><stop offset="1" stopColor={secondaryAccent} /></linearGradient>
              <filter id={`${gradientId}-glow`} x="-70%" y="-140%" width="240%" height="380%"><feGaussianBlur stdDeviation={(2.5 + level * 1.8) * glow} result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
              <clipPath id={`${gradientId}-clip`}><path d={mouth.path} /></clipPath>
            </defs>
            <path d={mouth.path} fill="rgba(1,4,10,.96)" stroke={`url(#${gradientId}-mouth)`} strokeWidth={isSpeaking ? 3.5 : 3} filter={`url(#${gradientId}-glow)`} />
            <rect x={90 - mouth.width * 0.31} y={mouth.top + 1.4} width={mouth.width * 0.62} height={Math.min(7, mouth.height * 0.23)} rx="3" fill={`rgba(255,255,255,${isSpeaking ? Math.min(0.72, currentMorph.teeth * 0.66) : 0})`} clipPath={`url(#${gradientId}-clip)`} />
            <ellipse cx="90" cy={mouth.top + mouth.height * 0.76} rx={mouth.width * 0.23} ry={Math.max(1, mouth.height * 0.12)} fill={colorWithAlpha('#fb7185', isSpeaking ? 0.32 : 0)} clipPath={`url(#${gradientId}-clip)`} />
          </svg>}

          <div aria-hidden="true" className="absolute bottom-[7%] left-1/2 flex -translate-x-1/2 items-end gap-1">
            {Array.from({ length: 9 }).map((_, index) => {
              const distance = Math.abs(index - 4);
              return <motion.span key={index} className="w-[3px] rounded-full" style={{ backgroundColor: index % 2 ? secondaryAccent : accent }} animate={{ height: isSpeaking ? 3 + level * (15 - distance * 1.8) : 3, opacity: isSpeaking ? 0.35 + level * 0.6 : 0.2 }} transition={{ duration: 0.1 }} />;
            })}
          </div>

        </div>

        {isThinking && (
          <motion.div aria-hidden="true" className="absolute -right-3 top-4 h-20 w-20 rounded-full border" style={{ borderColor: colorWithAlpha(secondaryAccent, 0.2) }} animate={behavior === 0 ? undefined : { rotate: 360 }} transition={{ duration: 3.6, repeat: Infinity, ease: 'linear' }}>
            {[0, 1, 2].map((index) => <span key={index} className="absolute h-2 w-2 rounded-full" style={{ left: index === 0 ? '8px' : index === 1 ? '54px' : '34px', top: index === 0 ? '22px' : index === 1 ? '18px' : '64px', backgroundColor: index === 1 ? secondaryAccent : accent, boxShadow: `0 0 10px ${index === 1 ? secondaryAccent : accent}` }} />)}
          </motion.div>
        )}

        <AnimatePresence mode="wait">
          <ContextGesture gesture={gesture} accent={accent} secondaryAccent={secondaryAccent} fullscreen={fullscreen} gestureStyle={appearance.gestureStyle} />
        </AnimatePresence>
      </motion.div>
    </div>
  );
};
