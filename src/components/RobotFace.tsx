import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Economy } from '../utils/economy';
import { AvatarProfile, Expression, VisemeMorphTarget, VisemeType } from '../types';
import { avatarFrame } from '../utils/avatarCore';
import { getExpressionEyeMod } from '../utils/phonemeEngine';
import { lockBodyScroll } from '../utils/modalAccessibility';
import { useFaceStageScale } from '../utils/useFaceStageScale';
import { Activity, Maximize, Minimize, ScanFace } from 'lucide-react';

interface RobotFaceProps {
  profile: AvatarProfile;
  activeViseme: VisemeType;
  currentMorph: VisemeMorphTarget;
  expression: Expression;
  isSpeaking: boolean;
  audioLevel: number; // 0 to 1
  activeWord?: string;
  onEyeClick?: () => void;
  faceOnly: boolean;
  onFaceOnlyChange: (faceOnly: boolean) => void;
  className?: string;
}

export const RobotFace: React.FC<RobotFaceProps> = ({
  profile,
  activeViseme,
  currentMorph,
  expression,
  isSpeaking,
  audioLevel,
  activeWord,
  onEyeClick,
  faceOnly,
  onFaceOnlyChange,
  className = '',
}) => {
  const economy = React.useContext(Economy);
  const reduceMotion = useReducedMotion() || economy;
  const containerRef = useRef<HTMLDivElement>(null);
  const stageAreaRef = useRef<HTMLDivElement>(null);
  const artworkRef = useRef<HTMLDivElement>(null);
  const [isBlinking, setIsBlinking] = useState(false);
  const [lookPos, setLookPos] = useState({ x: 0, y: 0 }); // -1 to 1
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const isFullscreen = nativeFullscreen || cssFullscreen;
  const faceScale = useFaceStageScale(stageAreaRef, artworkRef, isFullscreen ? 1.85 : 1, isFullscreen);

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      setNativeFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const unlockScroll = lockBodyScroll();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCssFullscreen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => {
      unlockScroll();
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    const container = containerRef.current;
    if (!container) return;
    if (isFullscreen) {
      setCssFullscreen(false);
      if (nativeFullscreen && document.exitFullscreen && document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // fullscreenchange preserva o estado real quando o navegador recusa a saída.
        }
      }
      return;
    }

    if (container.requestFullscreen) {
      try {
        await container.requestFullscreen({ navigationUI: 'hide' });
        setNativeFullscreen(true);
        setCssFullscreen(false);
        return;
      } catch {
        // Tablets sem suporte nativo usam o portal CSS abaixo.
      }
    }
    setCssFullscreen(true);
  };

  useEffect(() => {
    if (reduceMotion) {
      setIsBlinking(false);
      return;
    }
    const interval = (profile.blinkInterval || 3.5) * 1000;
    let timer: ReturnType<typeof setTimeout>;
    function scheduleBlink() {
      timer = setTimeout(() => {
        setIsBlinking(true);
        timer = setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 140);
      }, Math.max(1500, interval + (Math.random() - 0.5) * 1200));
    }
    scheduleBlink();
    return () => clearTimeout(timer);
  }, [profile.blinkInterval, reduceMotion]);

  // Amostra somente o último movimento do ponteiro antes de cada quadro.
  useEffect(() => {
    if (!profile.pupilTracking || reduceMotion) {
      setLookPos({ x: 0, y: 0 });
      return;
    }
    let frame: number | null = null;
    let pointer: PointerEvent;
    function update() {
      frame = null;
      const bounds = containerRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const normalize = (distance: number, size: number) =>
        Math.max(-1, Math.min(1, distance / Math.max(1, size / 2)));
      const x = normalize(pointer.clientX - (bounds.left + bounds.width / 2), window.innerWidth);
      const y = normalize(pointer.clientY - (bounds.top + bounds.height / 2), window.innerHeight);
      setLookPos(prev => Math.abs(prev.x - x) < 0.002 && Math.abs(prev.y - y) < 0.002 ? prev : { x, y });
    }
    function track(event: PointerEvent) {
      pointer = event;
      frame ??= requestAnimationFrame(update);
    }
    window.addEventListener('pointermove', track, { passive: true });
    return () => {
      window.removeEventListener('pointermove', track);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [profile.pupilTracking, reduceMotion]);

  const eyeMod = getExpressionEyeMod(expression);
  const moving = isSpeaking && !reduceMotion;
  const frame = avatarFrame(profile, currentMorph, activeViseme, audioLevel, isSpeaking, !reduceMotion,
    isBlinking, lookPos, eyeMod.glowMultiplier);
  const { pupilX, pupilY, eyes, mouth } = frame;
  const baseColor = profile.eyeColor || '#06b6d4';
  const mouthColor = profile.mouthColor || '#22d3ee';
  const glowColor = profile.accentGlow || profile.eyeColor;
  const glowIntensity = frame.mouthGlow.toFixed(1);

  const pixel = profile.eyeStyle === 'pixel_matrix';
  const renderEye = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const scaleY = isBlinking ? 0.05 : (isLeft ? eyeMod.leftEyeScaleY : eyeMod.rightEyeScaleY);
    const rotation = isLeft ? eyeMod.leftEyeRotation : eyeMod.rightEyeRotation;
    const offset = isLeft ? eyeMod.leftEyeOffset : eyeMod.rightEyeOffset;
    return (
      <button
        type="button"
        id={`robot-eye-${side}`}
        className="rv-avatar-eye"
        style={{
          width: '120px',
          height: '90px',
          transform: `translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg)`,
          filter: `drop-shadow(0 0 ${frame.eyeGlow}px ${glowColor})`,
        }}
        onClick={onEyeClick}
        disabled={!onEyeClick}
        aria-label={`Alternar efeito visual pelo olho ${isLeft ? 'esquerdo' : 'direito'}`}
        aria-pressed={expression === 'glitch'}
      >
        {/* Eyebrow Accent Line */}
        <div
          className="absolute -top-4 w-20 h-1.5 rounded-full transition-all duration-300"
          style={{
            backgroundColor: baseColor,
            transform: `rotate(${isLeft ? eyeMod.browAngle : -eyeMod.browAngle}deg)`,
            opacity: 0.85,
          }}
        />

        {/* Keep the eyebrow in place when the eyelid closes. */}
        <div className="relative flex h-full w-full items-center justify-center" style={{ scale: `1 ${scaleY}` }}>
        {profile.eyeStyle === 'cyber_glow' && (
          <div
            className="rv-cyber-eye"
            style={{
              borderColor: baseColor,
              backgroundColor: `${baseColor}15`,
              boxShadow: `inset 0 0 16px ${baseColor}40`,
            }}
          >
            {/* Iris / Pupil */}
            <motion.div
              className="w-10 h-10 rounded-full flex items-center justify-center"
              style={{
                backgroundColor: baseColor,
                boxShadow: `0 0 20px ${baseColor}`,
                x: pupilX,
                y: pupilY,
              }}
              animate={{
                scale: moving ? [1, 1.15, 0.95, 1] : 1,
              }}
              transition={{ repeat: moving ? Infinity : 0, duration: reduceMotion ? 0 : 0.4 }}
            >
              <div className="w-3 h-3 rounded-full bg-white opacity-90 shadow-sm" />
            </motion.div>
          </div>
        )}

        {(profile.eyeStyle === 'segmented_led' || profile.eyeStyle === 'pixel_matrix') && (
          <div className={pixel ? 'rv-pixel-eye' : 'rv-led-eye'}
            style={pixel ? { borderColor: baseColor } : { borderColor: `${baseColor}60`, backgroundColor: '#05070c' }}>
            <div className={pixel ? 'grid grid-cols-4 gap-1' : 'grid grid-cols-5 gap-1.5'}>
              {Array.from(eyes, (scale, i) => (
                <div key={i} className={pixel ? 'rv-pixel' : 'rv-led'} style={{
                  backgroundColor: scale ? baseColor : pixel ? '#111' : `${baseColor}15`,
                  boxShadow: pixel ? `0 0 4px ${baseColor}` : scale ? `0 0 6px ${baseColor}` : 'none',
                  transform: pixel ? undefined : isSpeaking && scale ? `scale(${scale})` : 'none',
                }} />
              ))}
            </div>
          </div>
        )}

        {profile.eyeStyle === 'retina_rings' && (
          <div
            className="rv-retina-eye border-opacity-40"
            style={{
              borderColor: baseColor,
              backgroundColor: `${baseColor}10`,
            }}
          >
            {/* Rotating Reticle */}
            <motion.div
              className="absolute inset-2 rounded-full border border-dashed"
              style={{ borderColor: baseColor }}
              animate={reduceMotion ? undefined : { rotate: 360 }}
              transition={{ repeat: reduceMotion ? 0 : Infinity, duration: reduceMotion ? 0 : 8, ease: 'linear' }}
            />
            <div
              className="w-12 h-12 rounded-full border-2 flex items-center justify-center"
              style={{ borderColor: baseColor, transform: `translate(${pupilX}px, ${pupilY}px)` }}
            >
              <div
                className="w-5 h-5 rounded-full"
                style={{ backgroundColor: baseColor, boxShadow: `0 0 14px ${baseColor}` }}
              />
            </div>
          </div>
        )}

        {profile.eyeStyle === 'anime_slit' && (
          <div
            className="rv-anime-eye"
            style={{
              clipPath: isLeft
                ? 'polygon(0% 20%, 90% 0%, 100% 80%, 15% 100%)'
                : 'polygon(10% 0%, 100% 20%, 85% 100%, 0% 80%)',
              backgroundColor: `${baseColor}25`,
              border: `2px solid ${baseColor}`,
              boxShadow: `0 0 16px ${baseColor}60`,
            }}
          >
            <div
              className="w-8 h-16 rounded-full"
              style={{
                backgroundColor: baseColor,
                transform: `translate(${pupilX}px, ${pupilY}px)`,
                boxShadow: `0 0 18px ${baseColor}`,
              }}
            />
          </div>
        )}

        {profile.eyeStyle === 'neon_minimal' && (
          <div className="w-24 h-14 flex items-center justify-center relative">
            <svg viewBox="0 0 100 60" className="w-full h-full">
              <path
                d="M 10,40 Q 50,10 90,40"
                fill="none"
                stroke={baseColor}
                strokeWidth="6"
                strokeLinecap="round"
              />
              <circle
                cx={50 + pupilX}
                cy={32 + pupilY}
                r="7"
                fill={baseColor}
                style={{ filter: `drop-shadow(0 0 8px ${baseColor})` }}
              />
            </svg>
          </div>
        )}
        </div>
      </button>
    );
  };

  const renderMouth = () => {
    const bars = profile.mouthStyle === 'segmented_bars';
    if (bars || profile.mouthStyle === 'spectrum_equalizer') {
      return (
        <div className={bars ? 'rv-bars' : 'rv-equalizer backdrop-blur-sm'}>
          {Array.from(mouth.subarray(0, bars ? 7 : 15), (height, i) => (
            <div key={i} style={{
              height: `${height}px`,
              backgroundColor: mouthColor,
              boxShadow: `0 0 ${bars ? 10 : 8}px ${mouthColor}`,
              opacity: bars ? undefined : mouth[i + 15],
              clipPath: bars ? 'polygon(15% 0%, 85% 0%, 100% 100%, 0% 100%)' : undefined,
            }} />
          ))}
        </div>
      );
    }

    if (profile.mouthStyle === 'matrix_dots') {
      return (
        <div className="rv-mouth-matrix">
          <div className="grid grid-cols-11 gap-1.5">
            {Array.from(mouth, (active, i) => (
              <div key={i} className="w-2 h-2 rounded-xs transition-all duration-100" style={{
                backgroundColor: active ? mouthColor : `${mouthColor}15`,
                boxShadow: active ? `0 0 6px ${mouthColor}` : 'none',
              }} />
            ))}
          </div>
        </div>
      );
    }

    if (profile.mouthStyle === 'neon_aperture') {
      return (
        <div className="w-60 h-20 flex items-center justify-center relative">
          {/* Outer glow rails */}
          <div
            className="absolute h-0.5 w-full rounded-full opacity-60"
            style={{ backgroundColor: mouthColor, boxShadow: `0 0 12px ${mouthColor}` }}
          />
          {/* Dynamic Core Aperture */}
          <motion.div
            className="rounded-full border-2 flex items-center justify-center"
            style={{
              borderColor: mouthColor,
              backgroundColor: `${mouthColor}30`,
              boxShadow: `0 0 ${glowIntensity}px ${mouthColor}`,
              width: `${frame.width}px`,
              height: `${frame.height}px`,
            }}
            animate={{
              scale: moving ? [1, 1.08, 0.96, 1] : 1,
            }}
            transition={{ repeat: moving ? Infinity : 0, duration: reduceMotion ? 0 : 0.3 }}
          >
            <div
              className="w-3 h-3 rounded-full bg-white opacity-80"
              style={{ boxShadow: `0 0 8px white` }}
            />
          </motion.div>
        </div>
      );
    }

    const { left, right, top, bottom, toothL, toothR } = frame;
    const mouthPathData = `M ${left} 60 Q 150 ${top} ${right} 60 Q 150 ${bottom} ${left} 60 Z`;

    // Default: 'cyber_viseme' Smooth Vector SVG
    return (
      <div
        id="robot-mouth-viseme"
        className="w-72 h-28 flex items-center justify-center relative select-none"
      >
        <svg
          viewBox="0 0 300 120"
          className="w-full h-full overflow-visible"
          style={{
            filter: `drop-shadow(0 0 ${glowIntensity}px ${mouthColor})`,
          }}
        >
          {/* Background fill of mouth cavity */}
          <path
            d={mouthPathData}
            fill={`${mouthColor}25`}
            stroke={mouthColor}
            strokeWidth="3.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Teeth / Dental Bar Indicator */}
          {currentMorph.teeth > 0.1 && (
            <path
              d={`M ${toothL} 58 L ${toothR} 58`}
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeDasharray="4 3"
              strokeOpacity={frame.toothOpacity}
            />
          )}

          {/* Center Sound Wave Core */}
          {isSpeaking && (
            <circle
              cx={150}
              cy={60}
              r={frame.radius}
              fill="#ffffff"
              opacity={0.8}
              style={{ filter: `drop-shadow(0 0 6px #ffffff)` }}
            />
          )}
        </svg>
      </div>
    );
  };

  // Background atmosphere theme
  const getAtmosphereBg = () => {
    switch (profile.bgAtmosphere) {
      case 'grid_cyber':
        return 'bg-[linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:28px_28px] bg-[#0A0A0B]';
      case 'hologram':
        return 'bg-gradient-to-b from-cyan-950/20 via-[#0A0A0B] to-[#0D0D10]';
      case 'blueprint':
        return 'bg-gradient-to-br from-emerald-950/20 via-[#0A0A0B] to-teal-950/20';
      case 'oled_dark':
      default:
        return 'bg-[#0A0A0B]';
    }
  };

  const minimalStage = faceOnly || isFullscreen;
  const statusColor = isSpeaking ? '#22c55e' : baseColor;
  const controls = (
    <>
      {!isFullscreen && (
        <button type="button" onClick={() => onFaceOnlyChange(!faceOnly)}
          className={faceOnly ? 'rv-show-robot backdrop-blur-xl' : 'rv-show-face'}
          title={faceOnly ? 'Mostrar robô completo' : 'Modo apenas rosto'}
          aria-label={faceOnly ? 'Mostrar robô completo' : 'Ativar modo apenas rosto'}
          aria-pressed={faceOnly}>
          <ScanFace className="h-4 w-4" />
          <span className={faceOnly ? 'rv-complete-label' : 'rv-face-label'}>{faceOnly ? 'Completo' : 'Só rosto'}</span>
        </button>
      )}
      <button type="button" onClick={toggleFullscreen}
        className={minimalStage ? 'rv-fullscreen-overlay backdrop-blur-xl' : 'rv-fullscreen'}
        title={isFullscreen ? 'Sair da tela cheia' : faceOnly ? 'Tela cheia' : 'Tela Cheia'}
        aria-label={isFullscreen ? 'Sair da tela cheia' : 'Abrir rosto em tela cheia'}>
        {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-4 w-4" />}
      </button>
    </>
  );

  const faceContent = (
    <div
      ref={containerRef}
      id="robot-face-stage"
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[2147483647] m-0 h-[100dvh] min-h-[100dvh] w-[100dvw] max-w-none rounded-none border-0'
          : `relative rounded-3xl min-h-[390px] border ${faceOnly ? 'border-transparent' : 'border-white/5'}`
      } group/robot-face flex flex-col items-center justify-between overflow-hidden transition-all duration-300 ${isFullscreen ? 'p-0' : 'p-4 sm:p-8'} ${faceOnly ? 'bg-black shadow-none' : `${getAtmosphereBg()} shadow-2xl`} ${isFullscreen ? '' : className}`}
    >
      {/* Subtle geometric grid ambient backdrop */}
      {!faceOnly && <div className="rv-avatar-backdrop" />}

      {minimalStage && (
        <div className={`absolute right-3 top-3 z-30 flex items-center gap-2 transition-opacity sm:right-5 sm:top-5 ${faceOnly ? 'opacity-35 hover:opacity-100 focus-within:opacity-100' : ''}`}>
          {controls}
        </div>
      )}

      {/* Top HUD Status Bar */}
      {!minimalStage && <div className="rv-avatar-hud pb-3 border-b border-white/5">
        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full animate-pulse"
            style={{
              backgroundColor: statusColor,
              boxShadow: `0 0 10px ${statusColor}`,
            }}
          />
          <span className="min-w-0 truncate font-bold text-white tracking-widest">{profile.name}</span>
          <span className="hidden sm:inline-block text-white/20">•</span>
          <span className="hidden sm:inline-block truncate text-slate-400 font-sans tracking-normal">{profile.tagline}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          {controls}

          {/* Speaking / Standby Indicator */}
          <div
            className={`hidden sm:block px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-widest ${
              isSpeaking
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
                : 'bg-white/5 text-slate-400 border border-white/10'
            }`}
          >
            {isSpeaking ? 'TRANSMITINDO' : 'STANDBY'}
          </div>
        </div>
      </div>}

      {/* Main Face Matrix (Eyes + Mouth + Geometric Viseme Pill) */}
      <div ref={stageAreaRef} className="flex min-h-0 w-full flex-1 items-center justify-center">
      <div
        ref={artworkRef}
        data-face-artwork
        className={`relative z-10 flex shrink-0 flex-col items-center justify-center ${minimalStage ? 'w-[400px] py-5' : 'my-6 w-full'}`}
        style={{ translate: `0 ${frame.bounce}px`, scale: minimalStage ? faceScale : 1 }}
      >
        {faceOnly && [baseColor, profile.accentGlow || profile.mouthColor || baseColor].map((color, i) => (
          <motion.div key={i} aria-hidden="true" className={i ? 'rv-ear-right' : 'rv-ear-left'}
            style={{ borderColor: `${color}99`, backgroundColor: `${color}12`, boxShadow: `0 0 20px ${color}50` }}
            animate={!moving ? { opacity: 0.86 } : i
              ? { scaleY: [1.08, 0.9, 1.08], opacity: [1, 0.72, 1] }
              : { scaleY: [0.9, 1.08, 0.9], opacity: [0.72, 1, 0.72] }}
            transition={{ duration: 0.85, repeat: Infinity, ease: 'easeInOut' }}>
            <span style={{ backgroundColor: color, boxShadow: `0 0 10px ${color}` }} />
          </motion.div>
        ))}

        {/* Upper Eyes Section */}
        <div className={`w-full max-w-md sm:max-w-lg lg:max-w-xl xl:max-w-2xl flex items-center justify-around px-4 ${faceOnly ? 'mb-2 sm:mb-3' : minimalStage ? 'mb-5 sm:mb-8' : 'mb-6 sm:mb-8 md:mb-12'}`}>
          {renderEye('left')}
          {renderEye('right')}
        </div>

        {faceOnly && (
          <div aria-hidden="true" className="relative mb-1 h-12 w-10">
            <span className="rv-nose-bridge" />
            <span className="rv-nose-tip" style={{ borderColor: `${baseColor}99`, filter: `drop-shadow(0 0 5px ${baseColor})` }} />
          </div>
        )}

        {/* Dynamic Teleprompter / Active Word Bubble */}
        {!minimalStage && <div className="h-8 mb-4 flex items-center justify-center">
          <AnimatePresence mode="wait">
            {activeWord ? (
              <motion.div
                key={activeWord}
                initial={{ opacity: 0, scale: 0.85, y: 4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="rv-active-word"
              >
                "{activeWord}"
              </motion.div>
            ) : (
              <div className="text-[11px] font-mono uppercase tracking-widest text-slate-500">
                {isSpeaking ? 'Sintetizando fonemas...' : 'Aguardando comando vocal'}
              </div>
            )}
          </AnimatePresence>
        </div>}

        {/* Lower Mouth Section */}
        <div className={`w-full flex items-center justify-center ${minimalStage ? 'mb-0' : 'mb-6'}`}>
          {renderMouth()}
        </div>

        {/* Geometric Balance Viseme Indicator Pill */}
        {!minimalStage && <div className="rv-viseme-meter">
          <span className="text-[10px] font-mono text-cyan-400 font-bold uppercase tracking-widest">PHONEME:</span>
          <span className="text-base sm:text-lg font-mono font-bold tracking-widest text-white">
            [ {activeViseme} ]
          </span>
          <div className="w-24 sm:w-32 h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all duration-75"
              style={{
                width: `${activeViseme === 'REST' ? 18 : Math.min(100, 40 + Math.round(audioLevel * 60))}%`,
              }}
            />
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            {activeViseme === 'REST' ? 'STANDBY' : `${Math.min(99, 70 + Math.round(audioLevel * 29))}% MATCH`}
          </span>
        </div>}
      </div>
      </div>

      {/* Bottom Face HUD Footer */}
      {!minimalStage && <div className="rv-avatar-hud pt-3 border-t border-white/5">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-cyan-400" />
          <span>FREQ: {isSpeaking ? `${Math.round(audioLevel * 100)}%` : '0%'}</span>
        </div>

        <div className="flex items-center gap-4">
          <span className="hidden sm:inline">EXPRESSÃO: <b className="text-slate-300 font-bold">{expression}</b></span>
          <span className="text-slate-400">MODO: <b className="text-white">{profile.eyeStyle}</b></span>
        </div>
      </div>}
    </div>
  );

  return cssFullscreen && typeof document !== 'undefined'
    ? createPortal(faceContent, document.body)
    : faceContent;
};
