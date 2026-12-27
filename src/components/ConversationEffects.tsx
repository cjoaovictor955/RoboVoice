import { motion } from 'motion/react';
import { Camera, Search } from 'lucide-react';
import type { ConversationToolActivity } from '../utils/cameraCapture';
import { colorWithAlpha } from '../utils/conversationAppearance';

interface EffectsProps {
  accent: string;
  secondaryAccent: string;
  motionIntensity: number;
  level: number;
  isReactive: boolean;
  isThinking: boolean;
}

export function FaceParticles({ accent, secondaryAccent, motionIntensity, level, isReactive, isThinking }: EffectsProps) {
  return Array.from({ length: 10 }, (_, index) => (
    <motion.span
      key={`particle-${index}`}
      aria-hidden="true"
      className="pointer-events-none absolute -z-[5] h-1 w-1 rounded-full"
      style={{
        left: `${8 + ((index * 17) % 84)}%`,
        top: `${16 + ((index * 23) % 70)}%`,
        backgroundColor: index % 2 ? secondaryAccent : accent,
        boxShadow: `0 0 12px ${index % 2 ? secondaryAccent : accent}`,
      }}
      animate={motionIntensity === 0 ? undefined : {
        y: [0, -10 - (index % 4) * 4, 0],
        opacity: [0.12, isThinking ? 0.85 : 0.42, 0.12],
        scale: [0.7, isReactive ? 1.5 + level : 1.15, 0.7],
      }}
      transition={{ duration: 3.2 + (index % 5) * 0.6, delay: index * 0.15, repeat: Infinity, ease: 'easeInOut' }}
    />
  ));
}

interface SceneProps extends EffectsProps {
  isFullscreen: boolean;
  glow: number;
  showRings: boolean;
  toolActivity: ConversationToolActivity;
  activityTitle: string;
}

export function FaceScene({
  accent, secondaryAccent, motionIntensity, level, isReactive, isThinking, isFullscreen,
  glow, showRings, toolActivity, activityTitle,
}: SceneProps) {
  const isSearchingWeb = toolActivity.kind === 'searching';
  const isCapturingPhoto = toolActivity.kind === 'capturing-photo';
  const ringScale = 1 + (isReactive ? level * 0.055 * motionIntensity : isThinking ? 0.018 * motionIntensity : 0);

  return <>
    {!isFullscreen && (isSearchingWeb || isCapturingPhoto) && (
      <motion.div
        key={toolActivity.kind}
        role="status"
        className={`absolute left-2 top-3 z-20 max-w-[min(72%,320px)] overflow-hidden rounded-2xl border px-3 py-2.5 backdrop-blur-xl sm:left-5 sm:top-5 ${isSearchingWeb ? 'border-sky-300/25 bg-sky-950/65' : 'border-fuchsia-300/25 bg-fuchsia-950/60'}`}
        initial={{ opacity: 0, x: -18, scale: 0.96 }}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        exit={{ opacity: 0, x: -12, scale: 0.96 }}
      >
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-current/20">
            <motion.span className="absolute inset-0 rounded-full border border-current/35" animate={{ scale: [0.7, 1.45], opacity: [0.8, 0] }} transition={{ duration: 1.4, repeat: Infinity }} />
            {isSearchingWeb ? <Search className="h-4 w-4 text-sky-200" /> : <Camera className="h-4 w-4 text-fuchsia-200" />}
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white">{activityTitle}</p>
            <p className="mt-0.5 truncate text-[9px] text-slate-400">{isSearchingWeb ? toolActivity.query : 'A câmera será fechada assim que a imagem estiver pronta.'}</p>
          </div>
        </div>
        <motion.div className={`absolute inset-x-0 bottom-0 h-px ${isSearchingWeb ? 'bg-sky-300' : 'bg-fuchsia-300'}`} animate={{ x: ['-100%', '100%'] }} transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }} />
      </motion.div>
    )}

    {showRings && [1, 0.84, 0.68].map((ring, index) => (
      <motion.div
        key={ring}
        aria-hidden="true"
        className={`absolute aspect-square rounded-full border ${isFullscreen ? 'w-[min(88vh,88vw)] max-w-[760px]' : 'w-[92%] max-w-[390px]'}`}
        style={{
          borderColor: colorWithAlpha(index === 1 ? secondaryAccent : accent, (0.11 - index * 0.02) * Math.max(0.2, glow)),
          scale: ring,
        }}
        animate={{
          scale: ring * (ringScale + index * (isReactive ? level * 0.009 * motionIntensity : 0)),
          opacity: isReactive ? 0.5 + level * 0.35 : 0.3 - index * 0.05,
        }}
        transition={{ duration: motionIntensity === 0 ? 0 : 0.18, ease: 'easeOut' }}
      />
    ))}
  </>;
}
