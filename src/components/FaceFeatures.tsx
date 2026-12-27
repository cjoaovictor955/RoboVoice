import React, { useEffect, useState } from 'react';
import type { faceFrame } from '../utils/faceCore';
import { colorWithAlpha } from '../utils/conversationAppearance';

export function useBlink(model: 'prime' | 'legacy' | 'avatar', strength: number, seconds = 3.5) {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    setClosed(false);
    if (!strength) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const random = Math.random();
      const delay = model === 'avatar' ? Math.max(1500, (seconds || 3.5) * 1000 + (random - .5) * 1200)
        : (model === 'prime' ? Math.max(2000, seconds * 1000) * (.72 + random * .58)
          : 2800 + random * 2400) / Math.max(.55, strength);
      timer = setTimeout(() => {
        setClosed(true);
        timer = setTimeout(() => {
          setClosed(false);
          schedule();
        }, model === 'prime' ? 105 : model === 'legacy' ? 125 : 140);
      }, delay);
    }
    schedule();
    return () => clearTimeout(timer);
  }, [model, seconds, strength]);
  return closed;
}

// Keep the CSS portal available on WebViews without native fullscreen.
export function useFaceFullscreen(container: React.RefObject<HTMLElement | null>, presenting = false,
  onPresentingChange?: (active: boolean) => void) {
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const isFullscreen = presenting || nativeFullscreen || cssFullscreen;
  useEffect(() => {
    const changed = () => {
      const active = document.fullscreenElement === container.current;
      setNativeFullscreen(active);
      if (!active && presenting) onPresentingChange?.(false);
    };
    const visible = () => {
      if (document.visibilityState === 'visible' && !document.fullscreenElement) setNativeFullscreen(false);
    };
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('visibilitychange', visible);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [container, presenting, onPresentingChange]);

  async function toggle() {
    const node = container.current;
    if (!node) return;
    if (isFullscreen) {
      if (presenting) onPresentingChange?.(false);
      setCssFullscreen(false);
      if (nativeFullscreen && document.fullscreenElement && document.exitFullscreen) {
        // fullscreenchange remains authoritative when the browser rejects exit.
        try {
          await document.exitFullscreen();
        } catch {
          setNativeFullscreen(document.fullscreenElement === node);
        }
      }
    } else {
      try {
        if (!node.requestFullscreen) return setCssFullscreen(true);
        await node.requestFullscreen({ navigationUI: 'hide' });
        setNativeFullscreen(true);
        setCssFullscreen(false);
      } catch {
        setCssFullscreen(true);
      }
    }
  }
  return { nativeFullscreen, cssFullscreen, isFullscreen, setNativeFullscreen, setCssFullscreen, toggle };
}

export function ArticulatedMouth({ frame, id, primary, secondary, prime = false, ...props }: {
  frame: ReturnType<typeof faceFrame>;
  id: string;
  primary: string;
  secondary: string;
  prime?: boolean;
} & React.SVGProps<SVGSVGElement>) {
  const clip = prime ? id + '-clip' : id;
  const fill = id + (prime ? '-mouth' : '-fill');
  const inside = 'url(#' + clip + ')';
  const teeth = <rect {...frame.teeth} rx="3" fill={`rgba(255,255,255,${frame.toothOpacity})`} clipPath={inside} />;
  const tongue = <ellipse cx="90" {...frame.tongue} fill={colorWithAlpha('#fb7185', frame.tongueOpacity)} clipPath={inside} />;
  return <svg viewBox={prime ? '0 0 180 82' : '0 0 180 94'} data-face-part="mouth" aria-hidden="true" {...props}>
    <defs>
      <linearGradient id={fill} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={primary} stopOpacity={prime ? 1 : .95} />
        <stop offset="1" stopColor={secondary} stopOpacity={prime ? 1 : .82} />
      </linearGradient>
      <filter id={id + '-glow'} x={prime ? '-70%' : '-80%'} y={prime ? '-140%' : '-120%'}
        width={prime ? '240%' : '260%'} height={prime ? '380%' : '340%'}>
        <feGaussianBlur stdDeviation={frame.blur} result="blur" />
        <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
      <clipPath id={clip}><path d={frame.path} /></clipPath>
    </defs>
    <path d={frame.path} fill={prime ? 'rgba(1,4,10,.96)' : 'rgba(2,6,14,.96)'}
      stroke={`url(#${fill})`} strokeWidth={frame.strokeWidth} filter={`url(#${id}-glow)`} />
    {prime ? teeth : tongue}
    {prime ? tongue : teeth}
  </svg>;
}
