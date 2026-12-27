import { useMemo } from 'react';
import { motion } from 'motion/react';
import type { Expression, VisemeMorphTarget } from '../types';
import type { ConversationStage } from './VoiceChat';
import type { ConversationAppearance, EditableFacePartId, partBindings } from '../utils/conversationAppearance';
import { colorWithAlpha, faceSides } from '../utils/conversationAppearance';
import { getExpressionEyeMod } from '../utils/phonemeEngine';
import { faceFrame } from '../utils/faceCore';
import { ArticulatedMouth, useBlink } from './FaceFeatures';

const FACE_SHAPES = {
  'soft-square': { width: 252, ratio: '252 / 270', radius: '66px' },
  oval: { width: 244, ratio: '244 / 286', radius: '48%' },
  round: { width: 258, ratio: '1 / 1', radius: '9999px' },
  wide: { width: 276, ratio: '276 / 254', radius: '58px' },
  android: { width: 258, ratio: '258 / 278', radius: '42px 42px 86px 86px' },
  shield: { width: 266, ratio: '266 / 282', radius: '52px 52px 96px 96px' },
} as const;

interface ClassicFaceProps {
  appearance: ConversationAppearance;
  faceOnly: boolean;
  currentMorph: VisemeMorphTarget;
  visibleExpression: Expression;
  stage: ConversationStage;
  isSpeaking: boolean;
  level: number;
  glow: number;
  motionIntensity: number;
  accent: string;
  secondaryAccent: string;
  mouthClipId: string;
  editableFacePartProps: ReturnType<typeof partBindings>;
}

export default function ClassicConversationFace({
  appearance, faceOnly, currentMorph, visibleExpression, stage, isSpeaking, level,
  glow, motionIntensity, accent, secondaryAccent, mouthClipId, editableFacePartProps,
}: ClassicFaceProps) {
  const eyeMod = useMemo(() => getExpressionEyeMod(visibleExpression), [visibleExpression]);
  const isListening = stage === 'listening';
  const isThinking = stage === 'transcribing' || stage === 'thinking';
  const isReactive = isSpeaking || isListening;
  const isEvolved = appearance.faceMode === 'evolved';
  const faceShape = FACE_SHAPES[!isEvolved && (appearance.faceShape === 'android' || appearance.faceShape === 'shield')
    ? 'soft-square'
    : appearance.faceShape];
  const isBlinking = useBlink('legacy', motionIntensity);
  const mouth = !faceOnly || appearance.faceParts.mouth.visible
    ? faceFrame('legacy', visibleExpression, currentMorph, level, appearance.mouthScale, isSpeaking,
      stage === 'idle', glow, isListening)
    : null;
  const renderConversationMouth = (className: string, editablePart?: EditableFacePartId) =>
    mouth && <ArticulatedMouth frame={mouth} id={mouthClipId} primary={accent} secondary={secondaryAccent}
      className={className} {...(editablePart ? editableFacePartProps(editablePart) : {})} />;

  const renderEye = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const scaleY = isBlinking
      ? 0.06
      : (isLeft ? eyeMod.leftEyeScaleY : eyeMod.rightEyeScaleY);
    const rotation = isLeft ? eyeMod.leftEyeRotation * 0.35 : eyeMod.rightEyeRotation * 0.35;
    const pupilTravel = isLeft ? 1 : -1;
    const eyeStyle = !isEvolved && (appearance.eyeStyle === 'anime' || appearance.eyeStyle === 'pixel')
      ? 'orb'
      : appearance.eyeStyle;
    return (
      <div className="flex w-20 shrink-0 items-center justify-center" style={{ transform: `scale(${appearance.eyeScale})` }}>
        <motion.div
          aria-hidden="true"
          className="rv-classic-eye" data-lens={eyeStyle}
          animate={{ scaleY, rotate: rotation, y: isThinking && isLeft ? -2 * motionIntensity : 0 }}
          transition={{ duration: isBlinking ? 0.06 : 0.18, ease: 'easeOut' }}
        >
          <motion.div
            className="rv-face-iris"
            animate={motionIntensity === 0 ? undefined : isThinking
              ? { x: [0, 5 * pupilTravel * motionIntensity, -3 * pupilTravel * motionIntensity, 0], scale: [1, 0.96, 1] }
              : isReactive
                ? { scale: [1, 1.05 + level * 0.06 * motionIntensity, 1] }
                : { x: [0, 1.5 * pupilTravel * motionIntensity, 0] }}
            transition={{
              duration: isThinking ? 2.2 : isReactive ? 0.8 : 4.8,
              repeat: motionIntensity === 0 ? 0 : Infinity,
              ease: 'easeInOut',
            }}
          >
            {(eyeStyle === 'orb' || eyeStyle === 'anime') && <span className="absolute left-[32%] top-[22%] h-1.5 w-1.5 rounded-full bg-white/90" />}
          </motion.div>
          {eyeStyle !== 'minimal' && <span className="absolute inset-x-5 top-1 h-px rounded-full bg-white/15" />}
        </motion.div>
      </div>
    );
  };

  const sides = faceSides(accent, secondaryAccent);
  const browRotation = visibleExpression === 'thinking' ? -8 : visibleExpression === 'surprised' ? -4 : visibleExpression === 'focused' ? 9 : 2;

  return faceOnly ? (
    <motion.div
      data-face-outline="features"
      className="relative h-[292px] w-[390px]"
      animate={motionIntensity === 0 ? undefined : { y: isSpeaking ? [0, -1.5, 0] : [0, -2.5, 0] }}
      transition={{ duration: isSpeaking ? 0.9 : 4.5, repeat: motionIntensity === 0 ? 0 : Infinity, ease: 'easeInOut' }}
      aria-label="Somente os elementos faciais do robô"
    >
      {sides.map(({ ear, color, left }) => {
        if (!appearance.faceParts[ear].visible) return null;
        const pulse = left ? { scaleY: [.88, 1.08, .88], opacity: [.65, 1, .65] }
          : { scaleY: [1.08, .88, 1.08], opacity: [1, .65, 1] };
        return <motion.div key={ear} aria-hidden="true"
          className={`rv-ear top-[34%] ${left ? 'left-0 rounded-[55%_22%_22%_55%]' : 'right-0 rounded-[22%_55%_55%_22%]'}`}
          {...editableFacePartProps(ear, {
            borderColor: colorWithAlpha(color, .58),
            background: colorWithAlpha(color, .08),
            boxShadow: `0 0 20px ${colorWithAlpha(color, .28 * glow)}`,
          })}
          animate={isListening && motionIntensity > 0 ? pulse : { opacity: .82 }}
          transition={{ duration: .9, repeat: Infinity, ease: 'easeInOut' }}>
          <span className="rv-ear-light h-10" style={{ backgroundColor: color, boxShadow: `0 0 10px ${color}` }} />
        </motion.div>;
      })}
      {sides.map(({ brow, color, left }) => appearance.faceParts[brow].visible && (
        <motion.span key={brow} aria-hidden="true"
          className={`rv-brow-arc top-[20%] w-16 border-t-[4px] ${left ? 'left-[32%]' : 'left-[68%]'}`}
          {...editableFacePartProps(brow, { borderColor: color, filter: `drop-shadow(0 0 6px ${colorWithAlpha(color, .74)})` })}
          animate={{ rotate: left ? browRotation : -browRotation, y: visibleExpression === 'surprised' ? -5 : 0 }} />
      ))}

      <div className="absolute inset-x-[14%] top-[27%] grid grid-cols-2 items-center justify-items-center">
        {appearance.faceParts.leftEye.visible && <div data-face-part="leftEye" className="col-start-1 row-start-1" {...editableFacePartProps('leftEye')}>{renderEye('left')}</div>}
        {appearance.faceParts.rightEye.visible && <div data-face-part="rightEye" className="col-start-2 row-start-1" {...editableFacePartProps('rightEye')}>{renderEye('right')}</div>}
      </div>

      {appearance.faceParts.nose.visible && <div aria-hidden="true" data-face-part="nose" className="absolute left-1/2 top-[48%] h-12 w-9" {...editableFacePartProps('nose')}>
        <span className="absolute left-1/2 top-0 h-8 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-cyan-100/45 to-cyan-100/75" />
        <span className="absolute bottom-0 left-1/2 h-3 w-7 -translate-x-1/2 rounded-b-full border-b-2 border-l border-r" style={{ borderColor: colorWithAlpha(accent, 0.58), filter: `drop-shadow(0 0 5px ${colorWithAlpha(accent, 0.5)})` }} />
      </div>}

      {appearance.faceParts.mouth.visible && renderConversationMouth('absolute left-1/2 top-[61%] h-[100px] w-[62%] overflow-visible', 'mouth')}
    </motion.div>
  ) : (
    <motion.div
      data-face-outline="legacy"
      className="relative shrink-0 overflow-hidden border border-white/10"
      style={{
        width: faceShape.width,
        aspectRatio: faceShape.ratio,
        borderRadius: faceShape.radius,
        background: [
          'radial-gradient(circle at 50% 20%, rgba(255,255,255,0.13), transparent 35%)',
          `radial-gradient(circle at 50% 68%, ${colorWithAlpha(accent, 0.13 * glow)}, transparent 55%)`,
          'linear-gradient(155deg, rgba(29,39,55,0.99), rgba(7,11,19,0.99) 74%)',
        ].join(', '),
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -24px 60px rgba(0,0,0,0.42), 0 24px 70px rgba(0,0,0,0.42), 0 0 ${45 * glow}px ${colorWithAlpha(accent, 0.08 * glow)}`,
      }}
      animate={motionIntensity === 0 ? { y: 0 } : { y: isSpeaking ? [0, -1.5 * motionIntensity, 0] : [0, -2.5 * motionIntensity, 0] }}
      transition={{ duration: isSpeaking ? 0.9 : 4.5, repeat: motionIntensity === 0 ? 0 : Infinity, ease: 'easeInOut' }}
    >
      <div className="absolute left-1/2 top-4 h-1 w-16 -translate-x-1/2 rounded-full bg-white/5" />
      <div className="absolute inset-x-[10%] top-[24%] grid grid-cols-2 justify-items-center">
        {renderEye('left')}
        {renderEye('right')}
      </div>
      <div
        aria-hidden="true"
        className="absolute left-1/2 top-[50%] h-[12%] w-px -translate-x-1/2 rounded-full"
        style={{ background: `linear-gradient(to bottom, ${colorWithAlpha(accent, 0.28)}, transparent)` }}
      />
      <span aria-hidden="true" className="absolute left-[12%] top-[57%] h-4 w-11 rounded-full blur-md" style={{ backgroundColor: colorWithAlpha(secondaryAccent, (isSpeaking ? 0.22 : 0.13) * glow) }} />
      <span aria-hidden="true" className="absolute right-[12%] top-[57%] h-4 w-11 rounded-full blur-md" style={{ backgroundColor: colorWithAlpha(accent, (isSpeaking ? 0.22 : 0.13) * glow) }} />
      {renderConversationMouth('absolute left-1/2 top-[69%] h-[34%] w-[77%] -translate-x-1/2 -translate-y-1/2 overflow-visible')}

      <div className="absolute bottom-[9%] left-1/2 flex -translate-x-1/2 items-end gap-1" aria-hidden="true">
        {mouth && Array.from(mouth.bars, (height, index) => (
          <span key={index} className="w-1 rounded-full transition-[height,opacity] duration-100"
            style={{ height, opacity: mouth.opacity, backgroundColor: accent }} />
        ))}
      </div>
    </motion.div>
  );
}
