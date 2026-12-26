import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioWaveform,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  Expand,
  Eye,
  EyeOff,
  Minimize2,
  Minus,
  MousePointer2,
  Palette,
  Plus,
  RotateCcw,
  Search,
  ScanFace,
} from 'lucide-react';
// The tablet artwork uses CSS. Only the optional articulated faces need Motion.
const motion = {
  div: React.lazy(() => import('motion/react').then(m => ({ default: m.motion.div }))),
  span: React.lazy(() => import('motion/react').then(m => ({ default: m.motion.span }))),
};

function useReducedMotion() {
  const [query] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)'));
  const [reduced, setReduced] = useState(query.matches);
  useEffect(() => {
    const update = () => setReduced(query.matches);
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, [query]);
  return reduced;
}
import type { ConversationStage } from './VoiceChat';
import type { AvatarProfile, Expression, VisemeMorphTarget } from '../types';
import type {
  ConversationAppearance,
  ConversationBackground,
  EditableFacePartId,
} from '../utils/conversationAppearance';
import {
  createDefaultConversationAppearance,
  EDITABLE_FACE_PART_IDS,
  isDefaultConversationAppearance,
  isDefaultFacePart,
  restoreFaceParts,
} from '../utils/conversationAppearance';
import type { CapturedCameraPhoto, ConversationToolActivity } from '../utils/cameraCapture';
import { auraGestureDuration, type AuraGesture } from '../utils/faceBehavior';
import { getExpressionEyeMod } from '../utils/phonemeEngine';
import { lockBodyScroll } from '../utils/modalAccessibility';
import { facePartTranslate } from '../utils/faceLayout';
import { useFaceStageScale } from '../utils/useFaceStageScale';
import type { GesturePreviewRequest } from './AuraPrimeFace';
import { usePresentationScreen } from '../utils/usePresentationScreen';
import { TabletFace } from './TabletFace';

const AuraPrimeFace = React.lazy(() =>
  import('./AuraPrimeFace').then((module) => ({ default: module.AuraPrimeFace }))
);

const ConversationAppearancePanel = React.lazy(() =>
  import('./ConversationAppearancePanel').then((module) => ({ default: module.ConversationAppearancePanel }))
);

interface ConversationFaceProps {
  profile: AvatarProfile;
  currentMorph: VisemeMorphTarget;
  expression: Expression;
  isSpeaking: boolean;
  audioLevel: number;
  activeWord?: string;
  spokenText?: string;
  stage: ConversationStage;
  appearance: ConversationAppearance;
  onAppearanceChange: (appearance: ConversationAppearance) => void;
  onFullscreenVoiceTarget?: (target: HTMLDivElement | null) => void;
  presenting?: boolean;
  onPresentingChange?: (active: boolean) => void;
  toolActivity?: ConversationToolActivity;
  latestPhoto?: CapturedCameraPhoto | null;
  onDismissPhoto?: () => void;
  onSavePhoto?: (photo: CapturedCameraPhoto) => void;
  faceOnly: boolean;
  onFaceOnlyChange: (faceOnly: boolean) => void;
  className?: string;
}

const STAGE_COPY: Record<ConversationStage, { title: string; detail: string; color: string }> = {
  idle: { title: 'Pronta para você', detail: 'Toque no microfone para começar', color: '#34d399' },
  acquiring: { title: 'Ativando o microfone', detail: 'Só um instante', color: '#22d3ee' },
  listening: { title: 'Estou ouvindo', detail: 'Pode falar naturalmente', color: '#22d3ee' },
  ready: { title: 'Fala pronta', detail: 'Toque em Enviar ou descarte a fala', color: '#34d399' },
  transcribing: { title: 'Entendendo sua fala', detail: 'Organizando o que você disse', color: '#a78bfa' },
  thinking: { title: 'Preparando a resposta', detail: 'Pensando com cuidado', color: '#c084fc' },
  speaking: { title: 'Falando com você', detail: 'Acompanhe a resposta abaixo', color: '#f0abfc' },
};

const FACE_SHAPES = {
  'soft-square': { width: 252, ratio: '252 / 270', radius: '66px' },
  oval: { width: 244, ratio: '244 / 286', radius: '48%' },
  round: { width: 258, ratio: '1 / 1', radius: '9999px' },
  wide: { width: 276, ratio: '276 / 254', radius: '58px' },
  android: { width: 258, ratio: '258 / 278', radius: '42px 42px 86px 86px' },
  shield: { width: 266, ratio: '266 / 282', radius: '52px 52px 96px 96px' },
} as const;

const FACE_PART_LABELS: Record<EditableFacePartId, string> = {
  halo: 'Halo',
  shoulders: 'Ombros',
  leftEar: 'Ouvido esquerdo',
  rightEar: 'Ouvido direito',
  leftBrow: 'Sobrancelha esquerda',
  rightBrow: 'Sobrancelha direita',
  leftEye: 'Olho esquerdo',
  rightEye: 'Olho direito',
  nose: 'Nariz',
  mouth: 'Boca',
};

const FACE_ONLY_PART_IDS: EditableFacePartId[] = ['leftEar', 'rightEar', 'leftBrow', 'rightBrow', 'leftEye', 'rightEye', 'nose', 'mouth'];
const LIGHT_PARTS: EditableFacePartId[] = ['leftBrow', 'rightBrow', 'leftEye', 'rightEye', 'mouth'];
const EDITOR_TEXT_BUTTON = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 px-2.5 text-xs text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-emerald-300 disabled:opacity-40';
const EDITOR_ICON_BUTTON = EDITOR_TEXT_BUTTON + ' w-11 shrink-0 px-0';
const PART_DIRECTIONS = [
  { label: 'Mover para a esquerda', x: -4, y: 0, Icon: ArrowLeft },
  { label: 'Mover para cima', x: 0, y: -4, Icon: ArrowUp },
  { label: 'Mover para baixo', x: 0, y: 4, Icon: ArrowDown },
  { label: 'Mover para a direita', x: 4, y: 0, Icon: ArrowRight },
];

function clampOffset(value: number): number {
  return Math.min(160, Math.max(-160, Math.round(value)));
}

function colorWithAlpha(color: string, alpha: number): string {
  const normalized = color.trim().replace('#', '');
  const safeAlpha = Math.min(1, Math.max(0, alpha));
  if (!/^[\da-f]{6}$/iu.test(normalized)) return `rgba(34, 211, 238, ${safeAlpha})`;
  const value = Number.parseInt(normalized, 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${safeAlpha})`;
}

function stageBackground(theme: ConversationBackground, accent: string, secondaryAccent: string): string {
  const accentSoft = colorWithAlpha(accent, 0.17);
  const secondarySoft = colorWithAlpha(secondaryAccent, 0.13);
  const themes: Record<ConversationBackground, string[]> = {
    aurora: [
      `radial-gradient(circle at 50% 36%, ${accentSoft}, transparent 40%)`,
      `radial-gradient(circle at 10% 12%, ${secondarySoft}, transparent 32%)`,
      'linear-gradient(155deg, #0a1018, #090b12 52%, #100d1a)',
    ],
    nebula: [
      `radial-gradient(ellipse at 70% 20%, ${colorWithAlpha(secondaryAccent, 0.25)}, transparent 40%)`,
      `radial-gradient(ellipse at 20% 70%, ${colorWithAlpha(accent, 0.16)}, transparent 43%)`,
      'linear-gradient(145deg, #100c23, #171027 48%, #080a12)',
    ],
    sunset: [
      `radial-gradient(circle at 72% 20%, ${colorWithAlpha('#fb7185', 0.22)}, transparent 38%)`,
      `radial-gradient(circle at 22% 70%, ${colorWithAlpha('#f59e0b', 0.15)}, transparent 42%)`,
      'linear-gradient(150deg, #24101b, #2b1721 45%, #11101d)',
    ],
    midnight: [
      `radial-gradient(circle at 50% 36%, ${colorWithAlpha(accent, 0.11)}, transparent 37%)`,
      'radial-gradient(circle at 85% 8%, rgba(59,130,246,0.12), transparent 30%)',
      'linear-gradient(155deg, #020617, #060b16 55%, #0a1020)',
    ],
    matrix: [
      `radial-gradient(circle at 50% 40%, ${colorWithAlpha('#22c55e', 0.17)}, transparent 42%)`,
      `radial-gradient(circle at 12% 12%, ${colorWithAlpha(accent, 0.09)}, transparent 31%)`,
      'linear-gradient(155deg, #020a07, #06110b 54%, #020604)',
    ],
  };
  return themes[theme].join(', ');
}

export const ConversationFace = React.memo(function ConversationFace({
  profile,
  currentMorph,
  expression,
  isSpeaking,
  audioLevel,
  activeWord,
  spokenText = '',
  stage,
  appearance,
  onAppearanceChange,
  onFullscreenVoiceTarget,
  toolActivity = { kind: 'idle' },
  presenting = false,
  onPresentingChange,
  faceOnly: savedFaceOnly,
  onFaceOnlyChange,
  className = '',
}: ConversationFaceProps) {
  const reduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLElement>(null);
  const stageAreaRef = useRef<HTMLDivElement>(null);
  const faceViewportRef = useRef<HTMLDivElement>(null);
  const mouthClipId = useId().replace(/:/gu, '');
  const partSelectId = useId();
  const [isBlinking, setIsBlinking] = useState(false);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const [isAppearanceOpen, setIsAppearanceOpen] = useState(false);
  const [previewGesture, setPreviewGesture] = useState<GesturePreviewRequest | null>(null);
  const [previewExpression, setPreviewExpression] = useState<Expression | null>(null);
  const [isDirectEditing, setIsDirectEditing] = useState(false);
  const [selectedPart, setSelectedPart] = useState<EditableFacePartId | null>(null);
  const [editorControlsExpanded, setEditorControlsExpanded] = useState(true);
  const [restoration, setRestoration] = useState<{ previous: ConversationAppearance; message: string } | null>(null);
  const appearanceRef = useRef(appearance);
  appearanceRef.current = appearance;
  const expressionPreviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const faceOnly = presenting || savedFaceOnly;
  const isFullscreen = presenting || nativeFullscreen || cssFullscreen;
  const simple = faceOnly && appearance.lightweight;
  usePresentationScreen(isFullscreen);
  const faceScale = useFaceStageScale(stageAreaRef, faceViewportRef, isFullscreen ? (simple ? 4 : 2) : simple ? 1.38 : 1, isFullscreen);
  const status = STAGE_COPY[stage];
  const visibleExpression = previewExpression ?? expression;
  const eyeMod = useMemo(() => getExpressionEyeMod(visibleExpression), [visibleExpression]);
  const level = Math.min(1, Math.max(0, audioLevel));
  const isListening = stage === 'listening';
  const isThinking = stage === 'transcribing' || stage === 'thinking';
  const isReactive = isSpeaking || isListening;
  const accent = appearance.useProfileColors ? (profile.eyeColor || '#22d3ee') : appearance.primaryColor;
  const secondaryAccent = appearance.useProfileColors
    ? (profile.accentGlow || profile.mouthColor || '#a78bfa')
    : appearance.secondaryColor;
  const glow = simple ? 0 : appearance.glowIntensity;
  const motionIntensity = reduceMotion ? 0 : appearance.animationIntensity;
  const isEvolved = appearance.faceMode === 'evolved';
  const canEditParts = isEvolved || faceOnly;
  const editableParts = simple ? LIGHT_PARTS : faceOnly ? FACE_ONLY_PART_IDS : EDITABLE_FACE_PART_IDS;
  const selectedTransform = selectedPart ? appearance.faceParts[selectedPart] : null;
  const faceShape = FACE_SHAPES[!isEvolved && (appearance.faceShape === 'android' || appearance.faceShape === 'shield')
    ? 'soft-square'
    : appearance.faceShape];
  const isSearchingWeb = toolActivity.kind === 'searching';
  const isCapturingPhoto = toolActivity.kind === 'capturing-photo';
  const activityTitle = isSearchingWeb
    ? 'Pesquisando na Web'
    : toolActivity.kind === 'search-complete'
      ? `${toolActivity.resultCount} fonte(s) encontradas`
      : isCapturingPhoto
        ? 'Capturando a foto'
        : toolActivity.kind === 'photo-captured'
          ? 'Foto pronta'
          : toolActivity.kind === 'tool-error'
            ? 'Ação interrompida'
            : '';

  const previewBodyGesture = (gesture: AuraGesture) => {
    if (expressionPreviewTimerRef.current) clearTimeout(expressionPreviewTimerRef.current);
    setPreviewExpression(null);
    setPreviewGesture({ gesture, token: Date.now() });
    setIsAppearanceOpen(false);
    expressionPreviewTimerRef.current = setTimeout(() => setPreviewGesture(null), auraGestureDuration(gesture));
  };

  const previewMood = (nextExpression: Expression) => {
    if (expressionPreviewTimerRef.current) clearTimeout(expressionPreviewTimerRef.current);
    setPreviewGesture(null);
    setPreviewExpression(nextExpression);
    setIsAppearanceOpen(false);
    expressionPreviewTimerRef.current = setTimeout(() => setPreviewExpression(null), 2_400);
  };

  const changeAppearance = (next: ConversationAppearance) => {
    appearanceRef.current = next;
    setRestoration(null);
    onAppearanceChange(next);
  };

  const updateFacePart = (part: EditableFacePartId, patch: Partial<ConversationAppearance['faceParts'][EditableFacePartId]>) => {
    const latest = appearanceRef.current;
    changeAppearance({
      ...latest,
      faceParts: {
        ...latest.faceParts,
        [part]: { ...latest.faceParts[part], ...patch },
      },
    });
  };

  const handlePartPointerDown = (part: EditableFacePartId, event: React.PointerEvent<HTMLElement | SVGSVGElement>) => {
    if (!isDirectEditing) return;
    activeDragCleanupRef.current?.();
    event.preventDefault();
    event.stopPropagation();
    setSelectedPart(part);
    const startX = event.clientX;
    const startY = event.clientY;
    const start = appearanceRef.current.faceParts[part];
    const viewport = faceViewportRef.current;
    const zoom = viewport?.offsetWidth ? viewport.getBoundingClientRect().width / viewport.offsetWidth || 1 : 1;
    const pointerId = event.pointerId;
    let dragFrame: number | null = null;
    let pendingX = start.x;
    let pendingY = start.y;
    event.currentTarget.setPointerCapture?.(pointerId);
    const commitPosition = () => {
      dragFrame = null;
      updateFacePart(part, { x: pendingX, y: pendingY });
    };
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      pendingX = clampOffset(start.x + (moveEvent.clientX - startX) / zoom);
      pendingY = clampOffset(start.y + (moveEvent.clientY - startY) / zoom);
      if (dragFrame === null) dragFrame = window.requestAnimationFrame(commitPosition);
    };
    const cleanup = () => {
      if (dragFrame !== null) {
        window.cancelAnimationFrame(dragFrame);
        commitPosition();
      }
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      if (activeDragCleanupRef.current === cleanup) activeDragCleanupRef.current = null;
    };
    const finish = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      cleanup();
    };
    activeDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  useEffect(() => () => activeDragCleanupRef.current?.(), []);

  const scalePart = (part: EditableFacePartId, delta: number) => {
    const current = appearanceRef.current.faceParts[part].scale;
    updateFacePart(part, { scale: Math.min(2.5, Math.max(0.35, Number((current + delta).toFixed(2)))) });
  };

  const restore = (parts?: readonly EditableFacePartId[]) => {
    activeDragCleanupRef.current?.();
    const previous = appearanceRef.current;
    const next = parts ? restoreFaceParts(previous, parts) : createDefaultConversationAppearance();
    if (!parts) {
      if (expressionPreviewTimerRef.current) clearTimeout(expressionPreviewTimerRef.current);
      setPreviewExpression(null);
      setPreviewGesture(null);
    }
    appearanceRef.current = next;
    onAppearanceChange(next);
    setRestoration({
      previous,
      message: !parts ? 'Aparência padrão restaurada.' : parts.length === 1 ? 'Parte restaurada.' : 'Posições, tamanhos e partes ocultas restaurados.',
    });
  };

  const undoRestoration = () => {
    if (restoration) changeAppearance(restoration.previous);
  };

  const isPartVisible = (part: EditableFacePartId) => (
    appearance.faceParts[part].visible
    && (part !== 'halo' || appearance.showHalo)
    && (part !== 'shoulders' || appearance.showShoulders)
  );

  const togglePartVisibility = (part: EditableFacePartId) => {
    const latest = appearanceRef.current;
    const visible = !isPartVisible(part);
    changeAppearance({
      ...latest,
      ...(visible && part === 'halo' ? { showHalo: true } : {}),
      ...(visible && part === 'shoulders' ? { showShoulders: true } : {}),
      faceParts: { ...latest.faceParts, [part]: { ...latest.faceParts[part], visible } },
    });
  };

  const nudgePart = (part: EditableFacePartId, x: number, y: number) => {
    const current = appearanceRef.current.faceParts[part];
    updateFacePart(part, { x: clampOffset(current.x + x), y: clampOffset(current.y + y) });
  };

  const openDirectEditing = () => {
    setIsAppearanceOpen(false);
    setIsDirectEditing(true);
    setEditorControlsExpanded(true);
  };

  const toggleDirectEditing = () => {
    if (!isDirectEditing) {
      openDirectEditing();
      return;
    }
    activeDragCleanupRef.current?.();
    setIsDirectEditing(false);
    setSelectedPart(null);
  };

  const editableFacePartProps = (part: EditableFacePartId) => {
    const transform = appearance.faceParts[part];
    const selected = isDirectEditing && selectedPart === part;
    return {
      style: {
        translate: facePartTranslate(part, transform),
        scale: transform.scale,
        cursor: isDirectEditing ? 'grab' : undefined,
        outline: selected ? `2px solid ${accent}` : isDirectEditing ? '1px dashed rgba(255,255,255,.2)' : undefined,
        outlineOffset: selected ? '6px' : '3px',
        touchAction: isDirectEditing ? 'none' : undefined,
      } as React.CSSProperties,
      onPointerDown: isDirectEditing ? (event: React.PointerEvent<HTMLElement | SVGSVGElement>) => handlePartPointerDown(part, event) : undefined,
      onWheel: isDirectEditing ? (event: React.WheelEvent<HTMLElement | SVGSVGElement>) => {
        event.preventDefault();
        event.stopPropagation();
        scalePart(part, event.deltaY < 0 ? 0.05 : -0.05);
      } : undefined,
    };
  };

  useEffect(() => () => {
    if (expressionPreviewTimerRef.current) clearTimeout(expressionPreviewTimerRef.current);
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = document.fullscreenElement === containerRef.current;
      setNativeFullscreen(active);
      if (!active && presenting) onPresentingChange?.(false);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !document.fullscreenElement) {
        setNativeFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [presenting, onPresentingChange]);

  useEffect(() => {
    if (!isFullscreen && !isAppearanceOpen) return;
    return lockBodyScroll();
  }, [isAppearanceOpen || isFullscreen]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isAppearanceOpen) setIsAppearanceOpen(false);
      else if (presenting && !nativeFullscreen) onPresentingChange?.(false);
      else if (cssFullscreen) setCssFullscreen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [cssFullscreen, isAppearanceOpen, nativeFullscreen, presenting, onPresentingChange]);

  useEffect(() => {
    if (!canEditParts) setIsDirectEditing(false);
    setSelectedPart((current) => current && canEditParts && editableParts.includes(current) ? current : null);
  }, [canEditParts, editableParts]);

  useEffect(() => {
    if (!isDirectEditing || !selectedPart || !isPartVisible(selectedPart)) return;
    const handleEditorKeys = (event: KeyboardEvent) => {
      if (!(event.target instanceof Element) || !containerRef.current?.contains(event.target)) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) return;
      const movement = event.shiftKey ? 10 : 2;
      if (event.key === 'ArrowLeft') nudgePart(selectedPart, -movement, 0);
      else if (event.key === 'ArrowRight') nudgePart(selectedPart, movement, 0);
      else if (event.key === 'ArrowUp') nudgePart(selectedPart, 0, -movement);
      else if (event.key === 'ArrowDown') nudgePart(selectedPart, 0, movement);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', handleEditorKeys);
    return () => window.removeEventListener('keydown', handleEditorKeys);
  }, [appearance, isDirectEditing, selectedPart]);

  const toggleFullscreen = async (keepEditing = false) => {
    const container = containerRef.current;
    if (!container) return;

    if (isFullscreen) {
      if (presenting) onPresentingChange?.(false);
      setCssFullscreen(false);
      if (nativeFullscreen && document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch {
          // O evento fullscreenchange mantém o estado correto se o navegador recusar a saída.
        }
      }
      return;
    }

    // A tela cheia comum continua limpa. O caminho específico de edição
    // preserva os controles para ajustar a face com mouse ou toque.
    setIsAppearanceOpen(false);
    if (!keepEditing) {
      setIsDirectEditing(false);
      setSelectedPart(null);
    }

    // Primeiro usamos a API nativa: em Android, desktop e PWAs ela também
    // esconde a interface do navegador. iPad/iPhone e WebViews que recusarem
    // recebem imediatamente o palco em um portal que cobre toda a viewport.
    if (container.requestFullscreen) {
      try {
        await container.requestFullscreen({ navigationUI: 'hide' });
        setNativeFullscreen(true);
        setCssFullscreen(false);
        return;
      } catch {
        // O fallback abaixo não depende do suporte nativo do dispositivo.
      }
    }
    setCssFullscreen(true);
  };

  const startFullscreenEditing = () => {
    if (!canEditParts) return;
    openDirectEditing();
    void toggleFullscreen(true);
  };

  useEffect(() => {
    if (!presenting) return;
    setIsAppearanceOpen(false);
    activeDragCleanupRef.current?.();
    setIsDirectEditing(false);
    setSelectedPart(null);
    // The CSS portal is already visible if native fullscreen needs a user gesture.
    const node = containerRef.current;
    if (node?.requestFullscreen && navigator.userActivation?.isActive) {
      void node.requestFullscreen({ navigationUI: 'hide' }).catch(() => setNativeFullscreen(false));
    }
  }, [presenting]);

  useEffect(() => {
    if (simple || motionIntensity === 0 || (!faceOnly && isEvolved)) {
      setIsBlinking(false);
      return;
    }
    let blinkTimer: ReturnType<typeof setTimeout> | undefined;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const scheduleBlink = () => {
      const delay = (2_800 + Math.random() * 2_400) / Math.max(0.55, motionIntensity);
      blinkTimer = setTimeout(() => {
        if (disposed) return;
        setIsBlinking(true);
        openTimer = setTimeout(() => {
          if (disposed) return;
          setIsBlinking(false);
          scheduleBlink();
        }, 125);
      }, delay);
    };

    scheduleBlink();
    return () => {
      disposed = true;
      if (blinkTimer) clearTimeout(blinkTimer);
      if (openTimer) clearTimeout(openTimer);
    };
  }, [motionIntensity, faceOnly, isEvolved, simple]);

  const mouthGeometry = useMemo(() => {
    const restingSmile = visibleExpression === 'happy' || stage === 'idle' ? 7 : 0;
    const openAmount = isSpeaking
      ? Math.min(1, Math.max(0.08, currentMorph.openY * 0.88 + level * 0.12))
      : 0.035;
    const rawWidth = isSpeaking
      ? Math.min(144, Math.max(68, 96 * currentMorph.scaleX))
      : 82;
    const width = Math.min(158, Math.max(54, rawWidth * appearance.mouthScale));
    const height = isSpeaking ? Math.max(7, 7 + openAmount * 48) : (restingSmile ? 13 : 4.5);
    const left = 90 - width / 2;
    const right = 90 + width / 2;
    const middleY = isSpeaking ? 47 : 43;
    const top = middleY - height / 2 - restingSmile * 0.35;
    const bottom = middleY + height / 2 + currentMorph.curve * 3 + restingSmile * 0.45;
    const path = [
      `M ${left.toFixed(2)} ${middleY.toFixed(2)}`,
      `Q 90 ${(top - currentMorph.curve * 2 + restingSmile).toFixed(2)} ${right.toFixed(2)} ${middleY.toFixed(2)}`,
      `Q 90 ${(bottom + restingSmile).toFixed(2)} ${left.toFixed(2)} ${middleY.toFixed(2)}`,
      'Z',
    ].join(' ');
    return { path, top, height, width };
  }, [appearance.mouthScale, currentMorph, isSpeaking, level, stage, visibleExpression]);

  const renderConversationMouth = (className: string, editablePart?: EditableFacePartId) => {
    const editorProps = editablePart ? editableFacePartProps(editablePart) : {};
    return <svg viewBox="0 0 180 94" data-face-part="mouth" className={className} aria-hidden="true" {...editorProps}>
      <defs>
        <linearGradient id={`${mouthClipId}-fill`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.95" />
          <stop offset="1" stopColor={secondaryAccent} stopOpacity="0.82" />
        </linearGradient>
        <filter id={`${mouthClipId}-glow`} x="-80%" y="-120%" width="260%" height="340%">
          <feGaussianBlur stdDeviation={(2.8 + level * 1.8) * glow} result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <clipPath id={mouthClipId}>
          <path d={mouthGeometry.path} />
        </clipPath>
      </defs>
      <path
        d={mouthGeometry.path}
        fill="rgba(2, 6, 14, 0.96)"
        stroke={`url(#${mouthClipId}-fill)`}
        strokeWidth={isSpeaking ? 3.2 : 3}
        filter={`url(#${mouthClipId}-glow)`}
      />
      <ellipse
        cx="90"
        cy={mouthGeometry.top + mouthGeometry.height * 0.72}
        rx={mouthGeometry.width * 0.23}
        ry={Math.max(1, mouthGeometry.height * 0.13)}
        fill={colorWithAlpha('#fb7185', isSpeaking ? 0.34 : 0)}
        clipPath={`url(#${mouthClipId})`}
      />
      <rect
        x={90 - mouthGeometry.width * 0.34}
        y={mouthGeometry.top + 1.5}
        width={mouthGeometry.width * 0.68}
        height={Math.min(7, mouthGeometry.height * 0.24)}
        rx="3"
        fill={`rgba(255,255,255,${isSpeaking ? Math.min(0.68, currentMorph.teeth * 0.62) : 0})`}
        clipPath={`url(#${mouthClipId})`}
      />
    </svg>;
  };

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
    const isMinimal = eyeStyle === 'minimal';
    const isDigital = eyeStyle === 'digital';
    const isAnime = eyeStyle === 'anime';
    const isPixel = eyeStyle === 'pixel';
    const eyeClass = eyeStyle === 'capsule'
      ? 'h-10 w-20 rounded-full'
      : isMinimal
        ? 'h-10 w-20 rounded-[40%] border-transparent'
        : isDigital
          ? 'h-12 w-20 rounded-xl'
          : isAnime
            ? 'h-14 w-20 rounded-[50%_50%_42%_42%]'
            : isPixel
              ? 'h-12 w-20 rounded-md'
          : 'h-12 w-20 rounded-[46%]';
    const pupilClass = eyeStyle === 'capsule'
      ? 'h-3.5 w-12 rounded-full'
      : isMinimal
        ? 'h-2 w-14 rounded-full'
        : isDigital
          ? 'h-5 w-10 rounded-md'
          : isAnime
            ? 'h-8 w-7 rounded-[48%]'
            : isPixel
              ? 'h-6 w-9 rounded-sm'
          : 'h-6 w-6 rounded-full';
    const pupilBackground = isDigital
      ? `repeating-linear-gradient(90deg, ${accent} 0 5px, ${secondaryAccent} 5px 8px, transparent 8px 10px)`
      : isPixel
        ? `repeating-linear-gradient(90deg, ${accent} 0 7px, ${secondaryAccent} 7px 11px)`
        : isAnime
          ? `radial-gradient(circle at 35% 28%, #ffffff 0 9%, ${accent} 13%, ${secondaryAccent} 58%, #020617 64%)`
      : isMinimal
        ? `linear-gradient(90deg, ${secondaryAccent}, ${accent}, ${secondaryAccent})`
        : eyeStyle === 'capsule'
          ? `linear-gradient(90deg, ${secondaryAccent}, #ffffff, ${accent})`
          : `radial-gradient(circle at 38% 34%, #ffffff 0 7%, ${accent} 18%, ${secondaryAccent} 66%, rgba(3,7,18,0.95) 72%)`;

    return (
      <div className="flex w-20 shrink-0 items-center justify-center" style={{ transform: `scale(${appearance.eyeScale})` }}>
        <motion.div
          aria-hidden="true"
          className={`relative flex items-center justify-center overflow-hidden border ${eyeClass}`}
          style={{
            borderColor: colorWithAlpha(accent, isMinimal ? 0 : 0.48),
            background: isMinimal
              ? 'transparent'
              : isAnime
                ? `linear-gradient(180deg, rgba(255,255,255,0.12), ${colorWithAlpha(accent, 0.08)} 52%, rgba(3,7,18,0.94))`
                : `radial-gradient(circle at 50% 48%, ${colorWithAlpha(accent, 0.24)}, ${colorWithAlpha(accent, 0.055)} 58%, rgba(3,7,18,0.9) 100%)`,
            boxShadow: isMinimal
              ? 'none'
              : `inset 0 0 ${24 * glow}px ${colorWithAlpha(accent, 0.16 * glow)}, 0 0 ${(12 + level * 12) * glow}px ${colorWithAlpha(accent, 0.22 * glow)}`,
          }}
          animate={{ scaleY, rotate: rotation, y: isThinking && isLeft ? -2 * motionIntensity : 0 }}
          transition={{ duration: isBlinking ? 0.06 : 0.18, ease: 'easeOut' }}
        >
          <motion.div
            className={`relative ${pupilClass}`}
            style={{
              background: pupilBackground,
              boxShadow: `0 0 ${22 * glow}px ${colorWithAlpha(accent, 0.72 * glow)}`,
            }}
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
            {(eyeStyle === 'orb' || isAnime) && <span className="absolute left-[32%] top-[22%] h-1.5 w-1.5 rounded-full bg-white/90" />}
          </motion.div>
          {!isMinimal && <span className="absolute inset-x-5 top-1 h-px rounded-full bg-white/15" />}
        </motion.div>
      </div>
    );
  };

  const ringScale = 1 + (isReactive ? level * 0.055 * motionIntensity : isThinking ? 0.018 * motionIntensity : 0);
  const visibleWord = activeWord?.replace(/\.{3}$/u, '') || '';

  const renderTablet = () => (
    <TabletFace profile={profile} appearance={appearance} stage={stage} expression={visibleExpression}
      spokenText={spokenText} speaking={isSpeaking} level={level} morph={currentMorph}
      mouthId={mouthClipId}
      primary={accent} secondary={secondaryAccent} intensity={isAppearanceOpen ? 0 : motionIntensity}
      editing={isDirectEditing} gesture={previewGesture?.gesture}
      canRepeat={isFullscreen && Boolean(onFullscreenVoiceTarget) && !isDirectEditing} partProps={editableFacePartProps} />
  );

  const faceContent = (
    <section
      ref={containerRef}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={`${(cssFullscreen || presenting) ? 'fixed inset-0 z-[2147483647]' : 'relative'} group/face isolate flex min-w-0 max-w-full flex-col overflow-hidden border transition-[border-radius,padding,background-color,box-shadow] duration-300 ${faceOnly ? 'border-transparent bg-black shadow-none' : 'border-white/10 bg-[#0b0d13] shadow-[0_30px_90px_rgba(0,0,0,0.38)]'} ${isFullscreen ? 'm-0 h-[100dvh] min-h-[100dvh] w-[100dvw] max-w-none rounded-none border-0 bg-black p-0' : 'min-h-[360px] rounded-[24px] p-3 sm:min-h-[450px] sm:rounded-[32px] sm:p-6'} ${isFullscreen ? '' : className}`}
      aria-label={`Face da assistente ${profile.name}: ${status.title}`}
    >
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        style={{ background: faceOnly ? '#000000' : stageBackground(appearance.background, accent, secondaryAccent) }}
      />
      {!faceOnly && appearance.showGrid && (
        <div className={`pointer-events-none absolute inset-0 -z-10 [background-image:linear-gradient(rgba(255,255,255,.7)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.7)_1px,transparent_1px)] [background-size:32px_32px] ${appearance.background === 'matrix' ? 'opacity-[0.065]' : 'opacity-[0.035]'}`} />
      )}
      {!faceOnly && isEvolved && appearance.showParticles && Array.from({ length: 10 }).map((_, index) => (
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
      ))}

      {isFullscreen ? (
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          aria-label="Sair da tela cheia"
          aria-pressed="true"
          className={`absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-black/40 text-slate-200 shadow-2xl backdrop-blur-xl transition hover:border-cyan-300/45 hover:bg-black/60 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 sm:right-5 sm:h-14 sm:w-14 ${faceOnly ? 'opacity-35 hover:opacity-100 focus:opacity-100' : ''}`}
          title="Sair da tela cheia"
        >
          <Minimize2 className="h-5 w-5 sm:h-6 sm:w-6" />
        </button>
      ) : faceOnly ? (
        <div className="absolute right-3 top-3 z-30 flex items-center gap-2 opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100 sm:right-5 sm:top-5">
          <button type="button" onClick={toggleDirectEditing} aria-label={isDirectEditing ? 'Concluir edição direta do rosto' : 'Editar partes diretamente no rosto'} aria-pressed={isDirectEditing} className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 shadow-xl backdrop-blur-xl transition ${isDirectEditing ? 'border-emerald-300/45 bg-emerald-300/15 text-emerald-100' : 'border-white/15 bg-black/45 text-slate-200 hover:bg-white/10'}`}><MousePointer2 className="h-4 w-4" /><span className="hidden text-[10px] font-bold uppercase tracking-[0.14em] sm:inline">{isDirectEditing ? 'Concluir' : 'Editar'}</span></button>
          <button type="button" onClick={() => { setIsDirectEditing(false); setSelectedPart(null); setIsAppearanceOpen(true); }} aria-label="Personalizar aparência do rosto" aria-expanded={isAppearanceOpen} className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-black/45 text-cyan-100 shadow-xl backdrop-blur-xl transition hover:bg-cyan-300/10" title="Personalizar aparência"><Palette className="h-4 w-4" /></button>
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
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label="Exibir rosto em tela cheia"
            className="rounded-xl border border-white/15 bg-black/45 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl transition hover:bg-white/10"
            title="Tela cheia"
          >
            <Expand className="h-4 w-4" />
          </button>
        </div>
      ) : <header className="rv-face-command-bar relative z-30 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5 pl-0.5">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border"
            style={{
              color: accent,
              borderColor: colorWithAlpha(accent, 0.25),
              backgroundColor: colorWithAlpha(accent, 0.08),
            }}
          >
            <ScanFace className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-wide text-white">{profile.name}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">{isEvolved ? 'Aura Prime' : 'Legacy'}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setIsDirectEditing(false);
              setSelectedPart(null);
              onFaceOnlyChange(true);
            }}
            aria-label="Ativar modo apenas rosto"
            aria-pressed="false"
            className="grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-black/20 text-slate-300 transition hover:border-cyan-300/35 hover:bg-cyan-300/10 hover:text-cyan-100"
            title="Modo apenas rosto"
          >
            <ScanFace className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleDirectEditing}
            aria-label={isDirectEditing ? 'Concluir edição direta do rosto' : 'Editar partes diretamente no rosto'}
            aria-pressed={isDirectEditing}
            disabled={!isEvolved}
            className={`grid h-11 w-11 place-items-center rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-35 ${isDirectEditing ? 'border-emerald-300/50 bg-emerald-300/12 text-emerald-100' : 'border-white/10 bg-black/20 text-slate-300 hover:border-emerald-300/35 hover:bg-emerald-300/10 hover:text-emerald-100'}`}
            title={isEvolved ? 'Arrastar, redimensionar e ocultar partes' : 'Disponível na Aura Prime'}
          >
            {isDirectEditing ? <Check className="h-4 w-4" /> : <MousePointer2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsDirectEditing(false);
              setSelectedPart(null);
              setIsAppearanceOpen((open) => !open);
            }}
            aria-label="Personalizar aparência do rosto"
            aria-expanded={isAppearanceOpen}
            className={`grid h-11 w-11 place-items-center rounded-xl border transition ${isAppearanceOpen ? 'border-cyan-300/50 bg-cyan-300/10 text-cyan-200' : 'border-white/10 bg-black/20 text-slate-300 hover:border-white/20 hover:bg-white/5 hover:text-white'}`}
            title="Personalizar aparência"
          >
            <Palette className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Sair da tela cheia' : 'Exibir rosto em tela cheia'}
            aria-pressed={isFullscreen}
            className="grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-black/20 text-slate-300 transition hover:border-white/20 hover:bg-white/5 hover:text-white"
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
          </button>
        </div>
      </header>}

      {isFullscreen && !isDirectEditing && onFullscreenVoiceTarget && (
        <div
          ref={onFullscreenVoiceTarget}
          className="pointer-events-none relative z-50 order-last mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] flex min-h-[62px] shrink-0 flex-col items-center"
        />
      )}

      {typeof document !== 'undefined' && createPortal(<>
        {!isFullscreen && isAppearanceOpen && (
          <div
            key="appearance-panel"
            className="fixed inset-0 z-[950] flex items-center justify-center bg-black/75 px-2 py-[max(0.5rem,env(safe-area-inset-top),env(safe-area-inset-bottom))] sm:p-5"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) setIsAppearanceOpen(false);
            }}
          >
            <React.Suspense fallback={(
              <div role="status" className="flex w-full max-w-xl items-center justify-center rounded-3xl border border-white/10 bg-slate-950 p-6 text-sm text-slate-300">
                Preparando personalização...
              </div>
            )}>
              <ConversationAppearancePanel
                profile={profile}
                tablet={simple}
                onApplyTablet={look => { changeAppearance(look); onFaceOnlyChange(true); setIsAppearanceOpen(false); }}
                appearance={appearance}
                onChange={changeAppearance}
                onReset={() => restore()}
                isDefault={isDefaultConversationAppearance(appearance)}
                restorationMessage={restoration?.message}
                onUndo={undoRestoration}
                onEditParts={canEditParts ? openDirectEditing : undefined}
                onClose={() => setIsAppearanceOpen(false)}
                onPreviewGesture={previewBodyGesture}
                onPreviewExpression={previewMood}
              />
            </React.Suspense>
          </div>
        )}
      </>, document.body)}

      <div ref={stageAreaRef} className={`relative flex min-h-0 flex-1 items-center justify-center ${isFullscreen ? 'py-0' : 'py-2 sm:py-6'}`}>
        {isDirectEditing && (
          <div className={`pointer-events-none absolute inset-x-2 z-40 flex justify-center ${selectedPart === 'mouth' && editorControlsExpanded
            ? isFullscreen ? 'top-2 sm:top-5' : 'top-14 sm:top-12'
            : isFullscreen ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))] sm:bottom-5' : 'bottom-2 sm:bottom-4'}`}>
            {editorControlsExpanded ? (
              <div className="pointer-events-auto grid max-h-[min(48dvh,20rem)] w-fit max-w-full gap-2 overflow-y-auto rounded-2xl border border-emerald-300/25 bg-[#07110f]/95 p-2.5 shadow-2xl backdrop-blur-xl">
                <div className="flex flex-wrap items-center gap-1.5">
                  <label htmlFor={partSelectId} className="sr-only">Parte selecionada</label>
                  <select
                    id={partSelectId}
                    value={selectedPart ?? ''}
                    onChange={(event) => setSelectedPart(editableParts.find((part) => part === event.target.value) ?? null)}
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/55 px-2 text-xs text-white focus-visible:outline-2 focus-visible:outline-emerald-300"
                  >
                    <option value="">Escolha uma parte</option>
                    {editableParts.map((part) => <option key={part} value={part}>{FACE_PART_LABELS[part]}{isPartVisible(part) ? '' : ' · oculta'}</option>)}
                  </select>
                  {!isFullscreen && <button type="button" onClick={startFullscreenEditing} className={EDITOR_ICON_BUTTON} aria-label="Continuar editando em tela cheia" title="Editar em tela cheia"><Expand className="h-4 w-4" /></button>}
                  <button type="button" onClick={() => setEditorControlsExpanded(false)} className={EDITOR_ICON_BUTTON} aria-label="Recolher ferramentas para liberar a face" title="Recolher ferramentas"><EyeOff className="h-4 w-4" /></button>
                  <button type="button" onClick={toggleDirectEditing} className={EDITOR_ICON_BUTTON + ' text-emerald-200'} aria-label="Concluir edição das partes" title="Concluir edição"><Check className="h-4 w-4" /></button>
                </div>
                {selectedPart && selectedTransform ? (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {isPartVisible(selectedPart) && <>
                      <button type="button" onClick={() => scalePart(selectedPart, -0.1)} className={EDITOR_ICON_BUTTON} disabled={selectedTransform.scale <= 0.35} aria-label={`Diminuir ${FACE_PART_LABELS[selectedPart]}`}><Minus className="h-4 w-4" /></button>
                      <output className="min-w-11 text-center font-mono text-xs text-cyan-200" aria-label="Tamanho da parte">{Math.round(selectedTransform.scale * 100)}%</output>
                      <button type="button" onClick={() => scalePart(selectedPart, 0.1)} className={EDITOR_ICON_BUTTON} disabled={selectedTransform.scale >= 2.5} aria-label={`Aumentar ${FACE_PART_LABELS[selectedPart]}`}><Plus className="h-4 w-4" /></button>
                    </>}
                    <button type="button" onClick={() => togglePartVisibility(selectedPart)} className={EDITOR_TEXT_BUTTON}>
                      {isPartVisible(selectedPart) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      {isPartVisible(selectedPart) ? 'Ocultar' : 'Mostrar'}
                    </button>
                    <button type="button" onClick={() => restore([selectedPart])} disabled={isDefaultFacePart(selectedTransform)} className={EDITOR_TEXT_BUTTON}><RotateCcw className="h-4 w-4" /> Restaurar parte</button>
                  </div>
                ) : <p className="px-1 text-xs text-emerald-50/70">Toque e arraste no rosto ou escolha uma parte.</p>}
                {selectedPart && isPartVisible(selectedPart) && (
                  <details className="rounded-xl border border-white/10 px-2">
                    <summary className="cursor-pointer py-2 text-xs text-slate-300">Mover com precisão</summary>
                    <div className="flex flex-wrap justify-center gap-1.5 pb-2">
                      {PART_DIRECTIONS.map(({ label, x, y, Icon }) => (
                        <button key={label} type="button" onClick={() => nudgePart(selectedPart, x, y)} aria-label={label} title={label} className={EDITOR_ICON_BUTTON}><Icon className="h-4 w-4" /></button>
                      ))}
                    </div>
                  </details>
                )}
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10 pt-1.5">
                  <button type="button" onClick={() => restore(editableParts)} disabled={editableParts.every((part) => isDefaultFacePart(appearance.faceParts[part]))} className={EDITOR_TEXT_BUTTON}>
                    <RotateCcw className="h-4 w-4" /> Restaurar posição e tamanho
                  </button>
                  {restoration && <button type="button" onClick={undoRestoration} className={EDITOR_TEXT_BUTTON + ' text-cyan-200'}>Desfazer restauração</button>}
                </div>
                {restoration && <p role="status" className="px-1 text-xs text-emerald-200">{restoration.message}</p>}
              </div>
            ) : (
              <button type="button" onClick={() => setEditorControlsExpanded(true)} className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-emerald-300/30 bg-[#07110f]/88 px-4 text-[10px] font-bold uppercase tracking-wider text-emerald-100 shadow-2xl backdrop-blur-xl" aria-label="Mostrar ferramentas de edição da face"><MousePointer2 className="h-4 w-4" /> Ferramentas</button>
            )}
          </div>
        )}
        {isFullscreen && !faceOnly && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-[2.5dvh] left-1/2 h-[clamp(2.5rem,8dvh,5rem)] w-[min(82vw,54rem)] -translate-x-1/2 rounded-[50%] opacity-70 blur-2xl"
            style={{
              background: `radial-gradient(ellipse at center, ${colorWithAlpha(accent, 0.34)} 0%, ${colorWithAlpha(secondaryAccent, 0.13)} 42%, transparent 74%)`,
            }}
          />
        )}
        <React.Suspense fallback={null}>
          {!faceOnly && !isFullscreen && (isSearchingWeb || isCapturingPhoto) && (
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

        {!faceOnly && appearance.showRings && [1, 0.84, 0.68].map((ring, index) => (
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

        <div ref={faceViewportRef} data-face-artwork className="relative z-10 flex shrink-0 origin-center items-center justify-center" style={{ scale: faceScale }}>
          {simple ? (
            renderTablet()
          ) : faceOnly ? (
            <motion.div
              data-face-outline="features"
              className="relative h-[292px] w-[390px]"
              animate={motionIntensity === 0 ? undefined : { y: isSpeaking ? [0, -1.5, 0] : [0, -2.5, 0] }}
              transition={{ duration: isSpeaking ? 0.9 : 4.5, repeat: motionIntensity === 0 ? 0 : Infinity, ease: 'easeInOut' }}
              aria-label="Somente os elementos faciais do robô"
            >
              {appearance.faceParts.leftEar.visible && <motion.div
                aria-hidden="true"
                className="absolute left-0 top-[34%] h-24 w-8 rounded-[55%_22%_22%_55%] border"
                style={{ borderColor: colorWithAlpha(accent, 0.58), background: colorWithAlpha(accent, 0.08), boxShadow: `0 0 20px ${colorWithAlpha(accent, 0.28 * glow)}`, ...editableFacePartProps('leftEar').style }}
                onPointerDown={editableFacePartProps('leftEar').onPointerDown}
                onWheel={editableFacePartProps('leftEar').onWheel}
                animate={isListening && motionIntensity > 0 ? { scaleY: [0.88, 1.08, 0.88], opacity: [0.65, 1, 0.65] } : { opacity: 0.82 }}
                transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
              >
                <span className="absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }} />
              </motion.div>}
              {appearance.faceParts.rightEar.visible && <motion.div
                aria-hidden="true"
                className="absolute right-0 top-[34%] h-24 w-8 rounded-[22%_55%_55%_22%] border"
                style={{ borderColor: colorWithAlpha(secondaryAccent, 0.58), background: colorWithAlpha(secondaryAccent, 0.08), boxShadow: `0 0 20px ${colorWithAlpha(secondaryAccent, 0.28 * glow)}`, ...editableFacePartProps('rightEar').style }}
                onPointerDown={editableFacePartProps('rightEar').onPointerDown}
                onWheel={editableFacePartProps('rightEar').onWheel}
                animate={isListening && motionIntensity > 0 ? { scaleY: [1.08, 0.88, 1.08], opacity: [1, 0.65, 1] } : { opacity: 0.82 }}
                transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
              >
                <span className="absolute left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: secondaryAccent, boxShadow: `0 0 10px ${secondaryAccent}` }} />
              </motion.div>}

              {appearance.faceParts.leftBrow.visible && <motion.span
                aria-hidden="true"
              className="absolute left-[32%] top-[20%] h-4 w-16 rounded-[50%] border-t-[4px]"
                style={{ borderColor: accent, filter: `drop-shadow(0 0 6px ${colorWithAlpha(accent, 0.74)})`, ...editableFacePartProps('leftBrow').style }}
                onPointerDown={editableFacePartProps('leftBrow').onPointerDown}
                onWheel={editableFacePartProps('leftBrow').onWheel}
                animate={{ rotate: visibleExpression === 'thinking' ? -8 : visibleExpression === 'surprised' ? -4 : visibleExpression === 'focused' ? 9 : 2, y: visibleExpression === 'surprised' ? -5 : 0 }}
              />}
              {appearance.faceParts.rightBrow.visible && <motion.span
                aria-hidden="true"
              className="absolute left-[68%] top-[20%] h-4 w-16 rounded-[50%] border-t-[4px]"
                style={{ borderColor: secondaryAccent, filter: `drop-shadow(0 0 6px ${colorWithAlpha(secondaryAccent, 0.74)})`, ...editableFacePartProps('rightBrow').style }}
                onPointerDown={editableFacePartProps('rightBrow').onPointerDown}
                onWheel={editableFacePartProps('rightBrow').onWheel}
                animate={{ rotate: visibleExpression === 'thinking' ? 8 : visibleExpression === 'surprised' ? 4 : visibleExpression === 'focused' ? -9 : -2, y: visibleExpression === 'surprised' ? -5 : 0 }}
              />}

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
          ) : isEvolved ? (
            <React.Suspense fallback={<span role="status">Preparando rosto…</span>}>
            <AuraPrimeFace
              profile={profile}
              currentMorph={currentMorph}
              expression={visibleExpression}
              isSpeaking={isSpeaking}
              audioLevel={audioLevel}
              stage={stage}
              appearance={appearance}
              accent={accent}
              secondaryAccent={secondaryAccent}
              glow={glow}
              motionIntensity={motionIntensity}
              spokenText={spokenText}
              fullscreen={isFullscreen}
              previewGesture={previewGesture}
              faceEditor={{
                active: isDirectEditing,
                selectedPart,
                onPointerDown: handlePartPointerDown,
                onScale: scalePart,
              }}
            />
            </React.Suspense>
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
                {Array.from({ length: 7 }).map((_, index) => {
                  const distance = Math.abs(index - 3);
                  return <span key={index} className="w-1 rounded-full transition-[height,opacity] duration-100" style={{
                    height: 3 + (isReactive ? level * (14 - distance * 2) : 0),
                    opacity: 0.28 + (isReactive ? level * 0.6 : 0),
                    backgroundColor: accent,
                  }} />;
                })}
              </div>
            </motion.div>
          )}
        </div>
        </React.Suspense>
      </div>

      {!isFullscreen && !faceOnly && <footer className="relative z-20 rounded-2xl border border-white/[0.08] bg-black/25 px-4 py-3 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ color: isSearchingWeb ? '#7dd3fc' : isCapturingPhoto ? '#f0abfc' : status.color, backgroundColor: colorWithAlpha(isSearchingWeb ? '#7dd3fc' : isCapturingPhoto ? '#f0abfc' : status.color, 0.1) }}
          >
            {isSearchingWeb ? <Search className="h-4 w-4 animate-pulse" /> : isCapturingPhoto ? <Camera className="h-4 w-4 animate-pulse" /> : <AudioWaveform className={`h-4 w-4 ${isReactive && motionIntensity > 0 ? 'animate-pulse' : ''}`} />}
          </div>
          <div className="min-w-0" aria-live="polite">
            <p className="truncate text-sm font-medium text-slate-100">{activityTitle || visibleWord || status.title}</p>
            <p className="truncate text-[11px] text-slate-500">{isSearchingWeb ? toolActivity.query : isCapturingPhoto ? 'Mantenha o dispositivo estável por um instante' : status.detail}</p>
          </div>
        </div>
      </footer>}
    </section>
  );

  return (presenting || cssFullscreen) && typeof document !== 'undefined'
    ? createPortal(faceContent, document.body)
    : faceContent;
});
