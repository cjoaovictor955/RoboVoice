import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AvatarProfile, Expression, VisemeMorphTarget } from '../types';
import type { ConversationAppearance, EditableFacePartId } from '../utils/conversationAppearance';
import { inferAuraMoodFromSpeech, motionStyleMultiplier, type AuraGesture } from '../utils/faceBehavior';
import { tabletSmile, tabletPose, touchGaze } from '../utils/tabletExpression';
import type { ConversationStage } from './VoiceChat';
import './TabletFace.css';

interface Props {
  profile: AvatarProfile;
  appearance: ConversationAppearance;
  stage: ConversationStage;
  expression: Expression;
  spokenText: string;
  morph: VisemeMorphTarget;
  speaking: boolean;
  level: number;
  primary: string;
  secondary: string;
  mouthId: string;
  intensity: number;
  editing: boolean;
  gesture?: AuraGesture;
  canRepeat: boolean;
  deferDrawing?: boolean;
  partProps: (id: EditableFacePartId) => React.HTMLAttributes<HTMLElement | SVGSVGElement>;
}

function Smile({ morph, level, speaking, mouthId, primary, secondary, appearance, partProps }: Props) {
  const d = appearance.details;
  const { stretch, thickness, grin, lip, open } = tabletSmile(morph, level, d, appearance.mouthScale);
  const ink = 'url(#' + mouthId + '-smile)';
  return <div className="rv-smile" data-face-part="mouth" {...partProps('mouth')}>
    <svg aria-hidden="true" viewBox="-80 -26 160 78" width="160" height="78" overflow="visible">
      <defs>
        <linearGradient id={mouthId + '-smile'}>
          <stop stopColor={d.colors.mouth ?? primary} /><stop offset=".48" stopColor={d.colors.mouth ?? primary} /><stop offset="1" stopColor={d.colors.mouth ?? secondary} />
        </linearGradient>
      </defs>
      <g transform={'scale(' + stretch + ',1)'} strokeLinecap="round" strokeLinejoin="round">
        {speaking ? <path data-open={open} d={open ? lip : 'M -42 0 Q 0 9 42 0'}
          fill={open ? ink : 'none'} fillOpacity={d.lipFill / 100} stroke={ink} strokeWidth={thickness} /> :
          <g className="rv-smile-curve" fill={ink}>
            <path className="rv-grin" d={grin} />
            <ellipse className="rv-surprise" cy="5" rx="17" ry="12" stroke={ink} fillOpacity={d.lipFill / 100} strokeWidth={thickness} />
          </g>}
      </g>
    </svg>
  </div>;
}

// The lens moves independently of the fixed edges of the display.
const Optics = React.memo(function Optics({ d, style }: { d: ConversationAppearance['details']; style: ConversationAppearance['eyeStyle'] }) {
  const glass = React.useId();
  if (style === 'minimal' || style === 'digital') return null;
  if (style === 'pixel') return <div className="rv-pupil" style={{ color: d.colors.iris }} />;
  const stride = 31 * Math.PI / Math.max(1, d.sectors);
  return <>
    {(style === 'orb' || style === 'anime') && <svg className="rv-rim" viewBox="0 0 128 68" fill="currentColor">
      <defs>
        <linearGradient id={glass} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".2" />
          <stop offset=".42" stopColor="currentColor" stopOpacity=".65" />
          <stop offset="1" stopColor="currentColor" />
        </linearGradient>
      </defs>
      <path fill={'url(#'+glass+')'} opacity={d.glass / 100} d="M2 28C20 -3 105 2 126 33C108 69 24 78 2 28Z" />
      <path d={`M1 30C13 -5 107 -5 127 35C97 ${-5 + d.rim * .11} 28 ${-5 + d.rim * .10} 1 30Z`} opacity={Math.min(1,d.rim / 35)} />
      <path opacity={d.lower / 100} d="M9 41C36 68 91 65 119 42C94 68 36 72 9 41Z" />
    </svg>}
    <div className="rv-pupil" style={{ color: d.colors.iris }}>
      <svg viewBox="-30 -30 60 60" fill="none" stroke="currentColor">
        <circle r="26" strokeWidth=".8" opacity={d.outer / 100} strokeDasharray="31 5 8 4 8 5 15 5.68" />
        <circle r="21" strokeWidth={d.ring / 20} opacity=".85" />
        <circle r="21" stroke="white" strokeWidth={d.ring * .014} opacity=".68" />
        <path d="M-18 -10 A21 21 0 0 1 5 -20 M18 10 A21 21 0 0 1 11 18" stroke="white" strokeWidth={d.ring * .018} opacity={d.reflection / 120} />
        {d.sectors > 0 && <circle r="15.5" strokeWidth="2.5" strokeDasharray={`${stride * .46} ${stride * .54}`} />}
        <g transform={`scale(${d.pupil / 100})`}><circle r="12" fill="#01070e" />
        <path d="M-7 -6 A9 9 0 0 1 0 -9 M6 7L7 6" stroke="#d8ffff" opacity={d.reflection / 100} strokeWidth="1.5" strokeLinecap="round" /></g>
      </svg>
    </div>
  </>;
});

type Touch = ReturnType<typeof touchGaze>;
type Press = { id: number; x: number; y: number; timer?: number };

export function TabletFace(props: Props) {
  const { appearance, profile, primary, secondary, stage, speaking, expression, spokenText, partProps, editing, canRepeat } = props;
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const [touch, setTouch] = useState<Touch | null>(null);
  // Mantenha a caixa com as dimensões reais para o observador e o editor.
  // Na abertura direta do Estúdio, os SVGs podem ficar fora da tela por toda a sessão.
  const [drawn, setDrawn] = useState(() => !props.deferDrawing ||
    typeof IntersectionObserver === 'undefined' || !window.matchMedia('(max-width: 939px)').matches);
  const artwork = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const idle = stage === 'idle' && !speaking && !editing && !hidden;
  const strength = editing ? 0 : Math.min(1.5, props.intensity * motionStyleMultiplier(appearance.motionStyle));
  const mood = useMemo(() => appearance.gestureMode === 'off' ? null : inferAuraMoodFromSpeech(spokenText), [spokenText, appearance.gestureMode]);
  const preview = idle ? props.gesture : undefined;
  const pose = preview === 'care' ? 'gentle' : preview === 'idea' ? 'curious'
    : preview === 'confirm' ? 'delighted' : preview === 'greet' ? 'welcome'
    : tabletPose(speaking ? 'speaking' : stage, expression, mood);
  const gaze = idle && strength > 0 ? touch : null;

  // A moldura é compartilhada pelas abas. Ao sair da Conversa o rosto
  // já foi desenhado. O Estúdio econômico pode liberar seus SVGs e
  // recriá-los ao rolar, sem medir o layout a cada tecla.
  useEffect(() => {
    const face = artwork.current;
    if (!face || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      const visible = entries[entries.length - 1].isIntersecting;
      face.toggleAttribute('data-outside', !visible);
      setDrawn(visible);
    });
    observer.observe(face);
    return () => observer.disconnect();
  }, []);

  function cancelPress() {
    window.clearTimeout(press.current?.timer);
    press.current = null;
  }

  useEffect(() => {
    const onVisibility = () => { cancelPress(); setHidden(document.hidden); setTouch(null); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', cancelPress);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', cancelPress);
    };
  }, []);
  useEffect(() => {
    setTouch(null);
    return cancelPress;
  }, [idle, canRepeat]);
  useEffect(() => {
    if (!touch) return;
    const timer = window.setTimeout(() => setTouch(null), 1250);
    return () => window.clearTimeout(timer);
  }, [touch]);

  function begin(event: React.PointerEvent<HTMLDivElement>) {
    if (!idle || !event.isPrimary || event.button !== 0) return;
    cancelPress();
    event.currentTarget.setPointerCapture(event.pointerId);
    const active: Press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    press.current = active;
    if (canRepeat) {
      active.timer = window.setTimeout(() => {
        if (press.current !== active || document.hidden) return;
        cancelPress();
        window.dispatchEvent(new Event('robovoice:repeat-answer'));
      }, 650);
    }
  }
  function moved(event: React.PointerEvent<HTMLDivElement>) {
    const start = press.current;
    if (start && start.id === event.pointerId && Math.hypot(start.x - event.clientX, start.y - event.clientY) > 14) cancelPress();
  }
  function finish(event: React.PointerEvent<HTMLDivElement>) {
    moved(event);
    if (press.current?.id !== event.pointerId) return;
    cancelPress();
    if (!idle || !strength) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTouch(touchGaze(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height));
  }

  const d = appearance.details;
  const track = profile.pupilTracking && d.travel > 0;
  const style = {
    '--rv-motion': strength,
    '--rv-eye-width': d.eyeWidth / 100,
    '--rv-eye-height': d.eyeHeight / 100,
    '--rv-eye-tilt': d.eyeTilt + 'deg',
    '--rv-lens': d.iris / 100,
    '--rv-brow-width': d.browWidth / 100,
    '--rv-brow-weight': d.browWeight / 100,
    '--rv-brow-tilt': d.browTilt + 'deg',
    '--rv-lift': d.browLift / 100,
    '--rv-travel': d.travel / 100,
    '--rv-float': d.breath / 100,
    '--rv-pulse': d.pulse / 100,
    '--rv-period': d.pulseTime + 'ms',
    '--rv-glow': appearance.glowIntensity,
    '--rv-iris-size': appearance.eyeScale,
    '--rv-gaze-x': ((gaze && track ? gaze.x : 0) * 15 * d.travel / 100) + 'px',
    '--rv-gaze-y': ((gaze && track ? gaze.y : 0) * 4 * d.travel / 100) + 'px',
    '--rv-breath': (4.8 - strength * 1.25) + 's',
    '--rv-blink': Math.max(4, Math.min(24, profile.blinkInterval * 3) * 100 / Math.max(20, d.blink)) + 's',
  } as React.CSSProperties;

  return <div ref={artwork} data-face-outline="features" aria-label="Rosto leve do robô" className="rv-tablet"
    data-pose={pose} data-stage={stage} data-editing={editing || undefined} data-wink={gaze?.wink ?? (strength && preview === 'greet' ? 'left' : undefined)}
    data-blinking={d.blink > 0} data-gesture={preview} data-motion={strength > 0}
    data-track={track} data-paused={hidden} data-interactive={idle && canRepeat} style={style}
    onPointerDown={begin} onPointerUp={finish} onPointerMove={moved}
    onLostPointerCapture={cancelPress} onPointerCancel={cancelPress}
    onContextMenu={(event) => { if (canRepeat) event.preventDefault(); }}>
    {(drawn || !props.deferDrawing || editing) && <div className="rv-breathe">
      {(['left', 'right'] as const).map((side) => {
        const eye = side === 'left' ? 'leftEye' : 'rightEye';
        const brow = side === 'left' ? 'leftBrow' : 'rightBrow';
        const color = side === 'left' ? primary : secondary;
        const eyeProps = partProps(eye);
        const browProps = partProps(brow);
        return <React.Fragment key={side}>
          {appearance.faceParts[brow].visible && <div className="rv-brow" data-face-part={brow} data-side={side}
            {...browProps} style={{ ...browProps.style, color: d.colors[brow] ?? color }}>
            <svg aria-hidden="true" viewBox="0 0 108 18">
              <path fill="currentColor" d={`M0 14Q27 ${8-d.arch} 62 3L105 9Q111 13 103 14L61 8Q31 ${14-d.arch} 0 14Z`} />
            </svg>
          </div>}
          {appearance.faceParts[eye].visible && <div className="rv-eye-anchor" data-face-part={eye} data-side={side}
            {...eyeProps} style={{ ...eyeProps.style, color: d.colors[eye] ?? color }} aria-hidden="true">
            <div className="rv-eyelid">
              <div className="rv-blink">
                <div className="rv-tablet-eye" data-eye={appearance.eyeStyle}>
                  <Optics d={d} style={appearance.eyeStyle} />
                </div>
              </div>
            </div>
          </div>}
        </React.Fragment>;
      })}
      {appearance.faceParts.mouth.visible && <Smile {...props} />}
    </div>}
    {canRepeat && idle && <button type="button" className="sr-only focus:not-sr-only focus:absolute focus:inset-x-0 focus:top-0 focus:z-20 focus:bg-black focus:text-white"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => window.dispatchEvent(new Event('robovoice:repeat-answer'))}>Repetir a resposta ou testar a voz</button>}
  </div>;
}
