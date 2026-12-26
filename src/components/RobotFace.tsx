import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Economy } from '../utils/economy';
import { AvatarProfile, Expression, VisemeMorphTarget, VisemeType } from '../types';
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
  const pointerFrameRef = useRef<number | null>(null);
  const latestPointerRef = useRef({ x: 0, y: 0 });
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

  // Periodic automatic blinking
  useEffect(() => {
    if (reduceMotion) {
      setIsBlinking(false);
      return;
    }
    let blinkTimeout: ReturnType<typeof setTimeout> | undefined;
    let blinkEndTimeout: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const intervalMs = (profile.blinkInterval || 3.5) * 1000;

    const scheduleBlink = () => {
      const randomOffset = (Math.random() - 0.5) * 1200;
      blinkTimeout = setTimeout(() => {
        if (disposed) return;
        setIsBlinking(true);
        blinkEndTimeout = setTimeout(() => {
          if (disposed) return;
          setIsBlinking(false);
          scheduleBlink();
        }, 140);
      }, Math.max(1500, intervalMs + randomOffset));
    };

    scheduleBlink();
    return () => {
      disposed = true;
      if (blinkTimeout !== undefined) clearTimeout(blinkTimeout);
      if (blinkEndTimeout !== undefined) clearTimeout(blinkEndTimeout);
    };
  }, [profile.blinkInterval, reduceMotion]);

  // Limit pointer tracking to one React update per animation frame. Pointer
  // events can otherwise fire much faster than the display refresh rate.
  useEffect(() => {
    if (!profile.pupilTracking || reduceMotion) {
      setLookPos({ x: 0, y: 0 });
      return;
    }

    const updateLookPosition = () => {
      pointerFrameRef.current = null;
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const pointer = latestPointerRef.current;

      const rawX = (pointer.x - centerX) / Math.max(1, window.innerWidth / 2);
      const rawY = (pointer.y - centerY) / Math.max(1, window.innerHeight / 2);
      const nextPosition = {
        x: Math.max(-1, Math.min(1, rawX)),
        y: Math.max(-1, Math.min(1, rawY)),
      };

      setLookPos((currentPosition) => {
        if (
          Math.abs(currentPosition.x - nextPosition.x) < 0.002
          && Math.abs(currentPosition.y - nextPosition.y) < 0.002
        ) {
          return currentPosition;
        }
        return nextPosition;
      });
    };

    const handlePointerMove = (event: PointerEvent) => {
      latestPointerRef.current = { x: event.clientX, y: event.clientY };
      if (pointerFrameRef.current === null) {
        pointerFrameRef.current = requestAnimationFrame(updateLookPosition);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      if (pointerFrameRef.current !== null) {
        cancelAnimationFrame(pointerFrameRef.current);
        pointerFrameRef.current = null;
      }
    };
  }, [profile.pupilTracking, reduceMotion]);

  // Expression modifications for eyes
  const eyeMod = useMemo(() => getExpressionEyeMod(expression), [expression]);

  // Subtle audio-reactive bounce
  const audioBounce = isSpeaking && !reduceMotion ? audioLevel * 6 : 0;

  // Render Left & Right Eye shapes based on eyeStyle
  const renderEye = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const scaleY = isBlinking ? 0.05 : (isLeft ? eyeMod.leftEyeScaleY : eyeMod.rightEyeScaleY);
    const rotation = isLeft ? eyeMod.leftEyeRotation : eyeMod.rightEyeRotation;
    const offset = isLeft ? eyeMod.leftEyeOffset : eyeMod.rightEyeOffset;
    const pupilX = lookPos.x * 14;
    const pupilY = lookPos.y * 10;

    const baseColor = profile.eyeColor || '#06b6d4';
    const glowColor = profile.accentGlow || profile.eyeColor;

    return (
      <button
        type="button"
        id={`robot-eye-${side}`}
        className="relative flex appearance-none items-center justify-center border-0 bg-transparent p-0 cursor-pointer transition-transform duration-100 ease-out select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300 disabled:cursor-default"
        style={{
          width: '120px',
          height: '90px',
          transform: `translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg)`,
          filter: `drop-shadow(0 0 ${12 * eyeMod.glowMultiplier * (1 + audioLevel * 0.4)}px ${glowColor})`,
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
            className="w-24 h-16 rounded-3xl border-2 flex items-center justify-center overflow-hidden transition-all duration-200"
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
                scale: isSpeaking && !reduceMotion ? [1, 1.15, 0.95, 1] : 1,
              }}
              transition={{ repeat: isSpeaking && !reduceMotion ? Infinity : 0, duration: reduceMotion ? 0 : 0.4 }}
            >
              <div className="w-3 h-3 rounded-full bg-white opacity-90 shadow-sm" />
            </motion.div>
          </div>
        )}

        {profile.eyeStyle === 'segmented_led' && (
          <div
            className="w-24 h-16 rounded-xl border border-dashed flex items-center justify-center p-1.5"
            style={{
              borderColor: `${baseColor}60`,
              backgroundColor: '#05070c',
            }}
          >
            {/* LED Matrix Grid 5x3 */}
            <div className="grid grid-cols-5 gap-1.5">
              {Array.from({ length: 15 }).map((_, i) => {
                const row = Math.floor(i / 5);
                const col = i % 5;
                const isCenter = (col >= 1 && col <= 3) && (row === 1 || row === 0 || row === 2);
                const lit = isBlinking ? row === 1 : isCenter;

                return (
                  <div
                    key={i}
                    className="w-2.5 h-2.5 rounded-sm transition-all duration-150"
                    style={{
                      backgroundColor: lit ? baseColor : `${baseColor}15`,
                      boxShadow: lit ? `0 0 6px ${baseColor}` : 'none',
                      transform: isSpeaking && lit ? `scale(${1 + Math.sin(i + audioLevel * 10) * 0.2})` : 'none',
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {profile.eyeStyle === 'retina_rings' && (
          <div
            className="w-24 h-24 rounded-full border border-opacity-40 flex items-center justify-center relative"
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
            className="w-28 h-12 flex items-center justify-center relative overflow-hidden transition-all duration-200"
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

        {profile.eyeStyle === 'pixel_matrix' && (
          <div
            className="w-20 h-14 bg-black border-2 flex items-center justify-center p-1"
            style={{ borderColor: baseColor }}
          >
            <div className="grid grid-cols-4 gap-1">
              {Array.from({ length: 12 }).map((_, i) => (
                <div
                  key={i}
                  className="w-3 h-3 transition-colors duration-100"
                  style={{
                    backgroundColor: isBlinking ? (i >= 4 && i <= 7 ? baseColor : '#111') : baseColor,
                    boxShadow: `0 0 4px ${baseColor}`,
                  }}
                />
              ))}
            </div>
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

  // Generate SVG path for the dynamic mouth curve based on interpolated viseme morph target
  const mouthColor = profile.mouthColor || '#22d3ee';
  const mouthWidth = 180 * currentMorph.scaleX;
  const mouthHeight = Math.max(8, 70 * currentMorph.openY);
  const glowIntensity = (14 * currentMorph.glowBoost * (1 + audioLevel * 0.5)).toFixed(1);

  // Bezier curve calculations for smooth organic robotic mouth opening
  const cx = 150;
  const cy = 60;
  const halfW = mouthWidth / 2;
  const topY = cy - mouthHeight / 2 + (currentMorph.curve * -12);
  const botY = cy + mouthHeight / 2 + (currentMorph.curve * 14);

  // Top lip curve and bottom lip curve
  const mouthPathData = `
    M ${cx - halfW} ${cy}
    Q ${cx} ${topY} ${cx + halfW} ${cy}
    Q ${cx} ${botY} ${cx - halfW} ${cy}
    Z
  `;

  // Render Mouth based on mouthStyle
  const renderMouth = () => {
    if (profile.mouthStyle === 'spectrum_equalizer') {
      const numBars = 15;
      return (
        <div className="w-64 h-24 flex items-center justify-center gap-1.5 px-4 bg-black/40 rounded-2xl border border-cyan-500/20 backdrop-blur-sm">
          {Array.from({ length: numBars }).map((_, i) => {
            const centerDist = Math.abs(i - (numBars - 1) / 2) / ((numBars - 1) / 2);
            const baseH = isSpeaking
              ? Math.max(6, Math.sin(i * 0.8 + audioLevel * 12) * 45 * currentMorph.openY + 8)
              : Math.max(4, (1 - centerDist) * 12);
            return (
              <div
                key={i}
                className="w-2.5 rounded-full transition-all duration-75"
                style={{
                  height: `${baseH}px`,
                  backgroundColor: mouthColor,
                  boxShadow: `0 0 8px ${mouthColor}`,
                  opacity: 0.4 + (1 - centerDist) * 0.6,
                }}
              />
            );
          })}
        </div>
      );
    }

    if (profile.mouthStyle === 'matrix_dots') {
      const cols = 11;
      const rows = 5;
      return (
        <div className="w-56 h-20 bg-black/60 rounded-xl border border-zinc-800 flex items-center justify-center p-2">
          <div className="grid grid-cols-11 gap-1.5">
            {Array.from({ length: cols * rows }).map((_, i) => {
              const r = Math.floor(i / cols);
              const c = i % cols;
              const centerR = 2;
              const centerC = 5;
              const distC = Math.abs(c - centerC);
              const distR = Math.abs(r - centerR);

              let active = false;
              if (activeViseme === 'REST') {
                active = r === 2 && distC <= 4;
              } else if (activeViseme === 'AA' || activeViseme === 'SURPRISE') {
                active = distC <= 3 && distR <= 2;
              } else if (activeViseme === 'EE') {
                active = (r === 1 || r === 2 || r === 3) && distC <= 5;
              } else if (activeViseme === 'OO') {
                active = distC <= 2 && distR <= 2 && (distC > 0 || distR > 0);
              } else {
                active = distC <= 4 && distR <= (isSpeaking ? 1 : 0);
              }

              return (
                <div
                  key={i}
                  className="w-2 h-2 rounded-xs transition-all duration-100"
                  style={{
                    backgroundColor: active ? mouthColor : `${mouthColor}15`,
                    boxShadow: active ? `0 0 6px ${mouthColor}` : 'none',
                  }}
                />
              );
            })}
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
              width: `${Math.max(24, 180 * currentMorph.scaleX * (isSpeaking ? 0.9 : 0.4))}px`,
              height: `${Math.max(6, 60 * currentMorph.openY)}px`,
            }}
            animate={{
              scale: isSpeaking && !reduceMotion ? [1, 1.08, 0.96, 1] : 1,
            }}
            transition={{ repeat: isSpeaking && !reduceMotion ? Infinity : 0, duration: reduceMotion ? 0 : 0.3 }}
          >
            <div
              className="w-3 h-3 rounded-full bg-white opacity-80"
              style={{ boxShadow: `0 0 8px white` }}
            />
          </motion.div>
        </div>
      );
    }

    if (profile.mouthStyle === 'segmented_bars') {
      const barSegments = [0.4, 0.7, 1.0, 1.2, 1.0, 0.7, 0.4];
      return (
        <div className="w-64 h-20 flex items-center justify-center gap-2">
          {barSegments.map((mod, i) => {
            const h = Math.max(6, 48 * currentMorph.openY * mod * (isSpeaking ? 1 : 0.2));
            return (
              <div
                key={i}
                className="w-5 rounded-xs transition-all duration-75"
                style={{
                  height: `${h}px`,
                  backgroundColor: mouthColor,
                  boxShadow: `0 0 10px ${mouthColor}`,
                  clipPath: 'polygon(15% 0%, 85% 0%, 100% 100%, 0% 100%)',
                }}
              />
            );
          })}
        </div>
      );
    }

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
              d={`M ${cx - halfW * 0.7} ${cy - 2} L ${cx + halfW * 0.7} ${cy - 2}`}
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeDasharray="4 3"
              strokeOpacity={currentMorph.teeth * 0.85}
            />
          )}

          {/* Center Sound Wave Core */}
          {isSpeaking && (
            <circle
              cx={cx}
              cy={cy}
              r={Math.max(2, 8 * currentMorph.openY)}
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
  const faceAccent = profile.eyeColor || '#06b6d4';
  const faceSecondary = profile.accentGlow || profile.mouthColor || faceAccent;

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
      {!faceOnly && <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-cyan-500/5 via-transparent to-transparent opacity-50" />}

      {minimalStage && (
        <div className={`absolute right-3 top-3 z-30 flex items-center gap-2 transition-opacity sm:right-5 sm:top-5 ${faceOnly ? 'opacity-35 hover:opacity-100 focus-within:opacity-100' : ''}`}>
          {!isFullscreen && (
            <button
              type="button"
              onClick={() => onFaceOnlyChange(false)}
              aria-label="Mostrar robô completo"
              aria-pressed="true"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-cyan-300/35 bg-black/45 px-3 text-cyan-200 shadow-xl backdrop-blur-xl transition hover:bg-cyan-300/10"
              title="Mostrar robô completo"
            >
              <ScanFace className="h-4 w-4" />
              <span className="hidden text-[10px] font-bold uppercase tracking-[0.14em] sm:inline">Completo</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Sair da tela cheia' : 'Abrir rosto em tela cheia'}
            className="rounded-xl border border-white/15 bg-black/45 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl transition hover:bg-white/10"
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-4 w-4" />}
          </button>
        </div>
      )}

      {/* Top HUD Status Bar */}
      {!minimalStage && <div className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.2em] text-slate-500 z-10 select-none pb-3 border-b border-white/5">
        <div className="flex items-center gap-2.5">
          <span
            className="w-2 h-2 rounded-full animate-pulse"
            style={{
              backgroundColor: isSpeaking ? '#22c55e' : (profile.eyeColor || '#06b6d4'),
              boxShadow: `0 0 10px ${isSpeaking ? '#22c55e' : profile.eyeColor || '#06b6d4'}`,
            }}
          />
          <span className="min-w-0 truncate font-bold text-white tracking-widest">{profile.name}</span>
          <span className="hidden sm:inline-block text-white/20">•</span>
          <span className="hidden sm:inline-block truncate text-slate-400 font-sans tracking-normal">{profile.tagline}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          <button
            type="button"
            onClick={() => onFaceOnlyChange(true)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-slate-400 transition-colors hover:bg-cyan-300/10 hover:text-cyan-200"
            title="Modo apenas rosto"
            aria-label="Ativar modo apenas rosto"
            aria-pressed="false"
          >
            <ScanFace className="h-4 w-4" />
            <span className="hidden text-[9px] font-bold uppercase tracking-[0.14em] lg:inline">Só rosto</span>
          </button>
          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title={isFullscreen ? "Sair da Tela Cheia" : "Tela Cheia"}
            aria-label={isFullscreen ? "Sair da tela cheia" : "Abrir rosto em tela cheia"}
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>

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
        style={{ translate: `0 ${audioBounce}px`, scale: minimalStage ? faceScale : 1 }}
      >
        {faceOnly && (
          <>
            <motion.div
              aria-hidden="true"
              className="absolute left-[max(0.25rem,6%)] top-1/2 h-24 w-8 -translate-y-1/2 rounded-[55%_22%_22%_55%] border"
              style={{ borderColor: `${faceAccent}99`, backgroundColor: `${faceAccent}12`, boxShadow: `0 0 20px ${faceAccent}50` }}
              animate={!reduceMotion && isSpeaking ? { scaleY: [0.9, 1.08, 0.9], opacity: [0.72, 1, 0.72] } : { opacity: 0.86 }}
              transition={{ duration: 0.85, repeat: Infinity, ease: 'easeInOut' }}
            >
              <span className="absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: faceAccent, boxShadow: `0 0 10px ${faceAccent}` }} />
            </motion.div>
            <motion.div
              aria-hidden="true"
              className="absolute right-[max(0.25rem,6%)] top-1/2 h-24 w-8 -translate-y-1/2 rounded-[22%_55%_55%_22%] border"
              style={{ borderColor: `${faceSecondary}99`, backgroundColor: `${faceSecondary}12`, boxShadow: `0 0 20px ${faceSecondary}50` }}
              animate={!reduceMotion && isSpeaking ? { scaleY: [1.08, 0.9, 1.08], opacity: [1, 0.72, 1] } : { opacity: 0.86 }}
              transition={{ duration: 0.85, repeat: Infinity, ease: 'easeInOut' }}
            >
              <span className="absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: faceSecondary, boxShadow: `0 0 10px ${faceSecondary}` }} />
            </motion.div>
          </>
        )}

        {/* Upper Eyes Section */}
        <div className={`w-full max-w-md sm:max-w-lg lg:max-w-xl xl:max-w-2xl flex items-center justify-around px-4 ${faceOnly ? 'mb-2 sm:mb-3' : minimalStage ? 'mb-5 sm:mb-8' : 'mb-6 sm:mb-8 md:mb-12'}`}>
          {renderEye('left')}
          {renderEye('right')}
        </div>

        {faceOnly && (
          <div aria-hidden="true" className="relative mb-1 h-12 w-10">
            <span className="absolute left-1/2 top-0 h-8 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-cyan-100/45 to-cyan-100/80" />
            <span className="absolute bottom-0 left-1/2 h-3 w-8 -translate-x-1/2 rounded-b-full border-b-2 border-l border-r" style={{ borderColor: `${faceAccent}99`, filter: `drop-shadow(0 0 5px ${faceAccent})` }} />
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
                className="px-4 py-1 rounded-full text-xs font-mono font-bold border bg-[#0D0D10] text-cyan-300 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.25)]"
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
        {!minimalStage && <div className="flex items-center gap-3 sm:gap-4 px-5 sm:px-6 py-2 rounded-full bg-white/5 border border-white/10 shadow-md">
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
      {!minimalStage && <div className="w-full flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.2em] text-slate-500 z-10 select-none pt-3 border-t border-white/5">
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
