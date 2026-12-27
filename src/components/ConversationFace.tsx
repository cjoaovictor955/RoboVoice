import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioWaveform,
  Camera,
  Check,
  Expand,
  Minimize2,
  MousePointer2,
  Palette,
  Search,
  ScanFace,
} from 'lucide-react';
import type { ConversationStage } from './VoiceChat';
import type { AvatarProfile, Expression, VisemeMorphTarget } from '../types';
import type {
  ConversationAppearance,
  EditableFacePartId,
} from '../utils/conversationAppearance';
import {
  colorWithAlpha,
  facePalette,
  partBindings,
  createDefaultConversationAppearance,
  EDITABLE_FACE_PART_IDS,
  isDefaultConversationAppearance,
  restoreFaceParts,
} from '../utils/conversationAppearance';
import type { CapturedCameraPhoto, ConversationToolActivity } from '../utils/cameraCapture';
import { auraGestureDuration, type AuraGesture } from '../utils/faceBehavior';
import { lockBodyScroll } from '../utils/modalAccessibility';
import { useFaceFullscreen } from './FaceFeatures';
import { useFaceStageScale } from '../utils/useFaceStageScale';
import type { GesturePreviewRequest } from './AuraPrimeFace';
import { usePresentationScreen } from '../utils/usePresentationScreen';
import { TabletFace } from './TabletFace';

// O rosto leve não precisa de Motion, das formas articuladas nem das ferramentas de edição.
const ClassicConversationFace = React.lazy(() => import('./ClassicConversationFace'));
const FacePartControls = React.lazy(() => import('./FacePartControls'));
const FaceParticles = React.lazy(() =>
  import('./ConversationEffects').then(module => ({ default: module.FaceParticles }))
);
const FaceScene = React.lazy(() =>
  import('./ConversationEffects').then(module => ({ default: module.FaceScene }))
);
const AuraPrimeFace = React.lazy(() =>
  import('./AuraPrimeFace').then((module) => ({ default: module.AuraPrimeFace }))
);

const ConversationAppearancePanel = React.lazy(() =>
  import('./ConversationAppearancePanel').then((module) => ({ default: module.ConversationAppearancePanel }))
);

// Uma ferramenta ainda ausente no cache offline não pode desmontar o roteiro.
class FaceResource extends React.Component<{
  children: React.ReactNode;
  pending?: React.ReactNode;
  unavailable?: () => React.ReactNode;
}> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Falha ao exibir um recurso opcional do rosto.', error);
  }

  render() {
    if (this.state.failed) return this.props.unavailable?.() ?? null;
    return <React.Suspense fallback={this.props.pending ?? null}>{this.props.children}</React.Suspense>;
  }
}

function MissingFaceTools({ close }: { close: () => void }) {
  return (
    <div className="absolute top-2 z-40 max-w-full rounded-xl bg-slate-950 p-3 text-sm text-white">
      <p role="alert">Ferramentas indisponíveis. Reabra o Estúdio com conexão.</p>
      <button type="button" className="rv-face-tools" onClick={close}>Fechar ferramentas</button>
    </div>
  );
}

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
  deferDrawing?: boolean;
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

const FACE_ONLY_PART_IDS: EditableFacePartId[] = ['leftEar', 'rightEar', 'leftBrow', 'rightBrow', 'leftEye', 'rightEye', 'nose', 'mouth'];
const LIGHT_PARTS: EditableFacePartId[] = ['leftBrow', 'rightBrow', 'leftEye', 'rightEye', 'mouth'];

function clampOffset(value: number): number {
  return Math.min(160, Math.max(-160, Math.round(value)));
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
  deferDrawing = false,
}: ConversationFaceProps) {
  const reduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLElement>(null);
  const stageAreaRef = useRef<HTMLDivElement>(null);
  const faceViewportRef = useRef<HTMLDivElement>(null);
  const mouthClipId = useId().replace(/:/gu, '');
  const { isFullscreen, nativeFullscreen, cssFullscreen, setNativeFullscreen, setCssFullscreen, toggle } =
    useFaceFullscreen(containerRef, presenting, onPresentingChange);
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
  const simple = faceOnly && appearance.lightweight;
  const tabletPreview = simple && !isFullscreen && !isDirectEditing;
  // O mesmo rosto passa da Conversa para o Estúdio. Marque a grade só
  // durante a prévia, sem reavaliar os descendentes a cada edição de texto.
  React.useLayoutEffect(() => {
    if (!tabletPreview || !onPresentingChange) return;
    const main = containerRef.current?.closest('#main-content[data-view="chat"]');
    // O HTML portátil e o aviso de conexão insegura não têm a barra de ações.
    if (!main?.querySelector(':scope > .rv-robot-launch')) return;
    main.setAttribute('data-tablet-grid', '');
    return () => main.removeAttribute('data-tablet-grid');
  }, [tabletPreview, onPresentingChange]);
  usePresentationScreen(isFullscreen);
  const faceScale = useFaceStageScale(stageAreaRef, faceViewportRef, isFullscreen ? (simple ? 4 : 2) : simple ? 1.38 : 1, isFullscreen);
  const status = STAGE_COPY[stage];
  const visibleExpression = previewExpression ?? expression;
  const level = Math.min(1, Math.max(0, audioLevel));
  const accent = appearance.useProfileColors ? (profile.eyeColor || '#22d3ee') : appearance.primaryColor;
  const secondaryAccent = appearance.useProfileColors
    ? (profile.accentGlow || profile.mouthColor || '#a78bfa')
    : appearance.secondaryColor;
  const glow = simple ? 0 : appearance.glowIntensity;
  const motionIntensity = reduceMotion ? 0 : appearance.animationIntensity;
  const isEvolved = appearance.faceMode === 'evolved';
  const canEditParts = isEvolved || faceOnly;
  const editableParts = simple ? LIGHT_PARTS : faceOnly ? FACE_ONLY_PART_IDS : EDITABLE_FACE_PART_IDS;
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

  const faceEditor = { active: isDirectEditing, selectedPart, onPointerDown: handlePartPointerDown, onScale: scalePart };
  const editableFacePartProps = partBindings(appearance.faceParts, accent, faceEditor);

  useEffect(() => () => {
    if (expressionPreviewTimerRef.current) clearTimeout(expressionPreviewTimerRef.current);
  }, []);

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

  const toggleFullscreen = (keepEditing = false) => {
    if (!isFullscreen) {
      setIsAppearanceOpen(false);
      if (!keepEditing) {
        setIsDirectEditing(false);
        setSelectedPart(null);
      }
    }
    return toggle();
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

  const legacy = !simple && (faceOnly || !isEvolved);
  const isReactive = isSpeaking || stage === 'listening';
  const effects = faceOnly ? null : {
    accent, secondaryAccent, motionIntensity, level,
    isReactive,
    isThinking: stage === 'transcribing' || stage === 'thinking',
  };
  const visibleWord = activeWord?.replace(/\.{3}$/u, '') || '';

  const renderTablet = () => (
    <TabletFace deferDrawing={deferDrawing && !isFullscreen} profile={profile} appearance={appearance} stage={stage} expression={visibleExpression}
      spokenText={spokenText} speaking={isSpeaking} level={level} morph={currentMorph}
      mouthId={mouthClipId}
      primary={accent} secondary={secondaryAccent} intensity={isAppearanceOpen ? 0 : motionIntensity}
      editing={isDirectEditing} gesture={previewGesture?.gesture}
      canRepeat={isFullscreen && Boolean(onFullscreenVoiceTarget) && !isDirectEditing} partProps={editableFacePartProps} />
  );

  const editLabel = isDirectEditing ? 'Concluir edição direta do rosto' : 'Editar partes diretamente no rosto';
  const paletteButton = {
    title: 'Personalizar aparência',
    'aria-label': 'Personalizar aparência do rosto',
    'aria-expanded': isAppearanceOpen,
    onClick: () => {
      setIsDirectEditing(false);
      setSelectedPart(null);
      setIsAppearanceOpen(open => faceOnly || !open);
    },
  };
  const expandButton = {
    title: 'Tela cheia',
    'aria-label': 'Exibir rosto em tela cheia',
    onClick: () => void toggleFullscreen(),
  };

  const faceContent = (
    <section
      ref={containerRef}
      data-tablet-preview={tabletPreview || undefined}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={`${(cssFullscreen || presenting) ? 'fixed inset-0 z-[2147483647]' : 'relative'} group/face isolate flex min-w-0 max-w-full flex-col overflow-hidden border transition-[border-radius,padding,background-color,box-shadow] duration-300 ${faceOnly ? 'border-transparent bg-black shadow-none' : 'border-white/10 bg-[#0b0d13] shadow-[0_30px_90px_rgba(0,0,0,0.38)]'} ${isFullscreen ? 'm-0 h-[100dvh] min-h-[100dvh] w-[100dvw] max-w-none rounded-none border-0 bg-black p-0' : 'min-h-[360px] rounded-[24px] p-3 sm:min-h-[450px] sm:rounded-[32px] sm:p-6'} ${isFullscreen ? '' : className}`}
      aria-label={`Face da assistente ${profile.name}: ${status.title}`}
    >
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        data-face-scene={faceOnly ? undefined : appearance.background}
        style={faceOnly ? { background: '#000000' } : facePalette(accent, secondaryAccent)}
      />
      {!faceOnly && appearance.showGrid && (
        <div className={`pointer-events-none absolute inset-0 -z-10 [background-image:linear-gradient(rgba(255,255,255,.7)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.7)_1px,transparent_1px)] [background-size:32px_32px] ${appearance.background === 'matrix' ? 'opacity-[0.065]' : 'opacity-[0.035]'}`} />
      )}
      {effects && isEvolved && appearance.showParticles && (
        <FaceResource>
          <FaceParticles {...effects} />
        </FaceResource>
      )}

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
        <div className="rv-face-float absolute right-3 top-3 z-30 flex items-center gap-2 opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100 sm:right-5 sm:top-5">
          <button type="button" onClick={toggleDirectEditing} aria-label={editLabel} aria-pressed={isDirectEditing}
            className={`rv-mode ${isDirectEditing ? 'border-emerald-300/45 bg-emerald-300/15 text-emerald-100' : 'hover:bg-white/10'}`}>
            <MousePointer2 className="h-4 w-4" /><span>{isDirectEditing ? 'Concluir' : 'Editar'}</span>
          </button>
          <button type="button" {...paletteButton} className="flex h-11 w-11 items-center justify-center text-cyan-100 hover:bg-cyan-300/10">
            <Palette className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onFaceOnlyChange(false)} aria-label="Mostrar robô completo"
            aria-pressed="true" className="rv-mode border-cyan-300/35 text-cyan-200 hover:bg-cyan-300/10" title="Mostrar robô completo">
            <ScanFace className="h-4 w-4" /><span>Completo</span>
          </button>
          <button type="button" {...expandButton} className="p-2.5 hover:bg-white/10"><Expand className="h-4 w-4" /></button>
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
            title="Modo apenas rosto">
            <ScanFace className="h-4 w-4" />
          </button>
          <button type="button" onClick={toggleDirectEditing} aria-label={editLabel} aria-pressed={isDirectEditing}
            disabled={!isEvolved} title={isEvolved ? 'Arrastar, redimensionar e ocultar partes' : 'Disponível na Aura Prime'}>
            {isDirectEditing ? <Check className="h-4 w-4" /> : <MousePointer2 className="h-4 w-4" />}
          </button>
          <button type="button" {...paletteButton}><Palette className="h-4 w-4" /></button>
          <button type="button" aria-pressed="false" {...expandButton}><Expand className="h-4 w-4" /></button>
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
            <FaceResource unavailable={() => <MissingFaceTools close={() => setIsAppearanceOpen(false)} />} pending={(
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
            </FaceResource>
          </div>
        )}
      </>, document.body)}

      <div ref={stageAreaRef} className={`relative flex min-h-0 flex-1 items-center justify-center ${isFullscreen ? 'py-0' : 'py-2 sm:py-6'}`}>
        {isDirectEditing && (
          <FaceResource unavailable={() => <MissingFaceTools close={toggleDirectEditing} />}
            pending={<span role="status" className="absolute top-2">Preparando ferramentas…</span>}>
            <FacePartControls
              isFullscreen={isFullscreen}
              editorControlsExpanded={editorControlsExpanded}
              setEditorControlsExpanded={setEditorControlsExpanded}
              faceParts={appearance.faceParts}
              editableParts={editableParts}
              selectedPart={selectedPart}
              setSelectedPart={setSelectedPart}
              isPartVisible={isPartVisible}
              togglePartVisibility={togglePartVisibility}
              startFullscreenEditing={startFullscreenEditing}
              toggleDirectEditing={toggleDirectEditing}
              scalePart={scalePart}
              nudgePart={nudgePart}
              restore={restore}
              undoRestoration={undoRestoration}
              restoration={restoration}
            />
          </FaceResource>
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
        {effects && (appearance.showRings || (!isFullscreen && (isSearchingWeb || isCapturingPhoto))) && (
          <FaceResource>
            <FaceScene {...effects} isFullscreen={isFullscreen} glow={glow} showRings={appearance.showRings}
              toolActivity={toolActivity} activityTitle={activityTitle} />
          </FaceResource>
        )}

        <div ref={faceViewportRef} data-face-artwork className="relative z-10 flex shrink-0 origin-center items-center justify-center" style={legacy
          ? { ...facePalette(accent, secondaryAccent), scale: faceScale, '--rv-light': glow, '--rv-halo': (12 + level * 12) * glow + 'px' } as React.CSSProperties
          : { scale: faceScale }}>
          {simple ? renderTablet() : (
            <FaceResource key={legacy ? 'classic' : 'aura'} pending={<span role="status">Preparando rosto…</span>}
              unavailable={() => <>
                {renderTablet()}
                <span role="status" className="absolute bottom-0 text-xs text-white">Rosto leve temporário</span>
              </>}>
              {legacy ? (
                <ClassicConversationFace
                  appearance={appearance}
                  faceOnly={faceOnly}
                  currentMorph={currentMorph}
                  visibleExpression={visibleExpression}
                  stage={stage}
                  isSpeaking={isSpeaking}
                  level={level}
                  glow={glow}
                  motionIntensity={motionIntensity}
                  accent={accent}
                  secondaryAccent={secondaryAccent}
                  mouthClipId={mouthClipId}
                  editableFacePartProps={editableFacePartProps}
                />
              ) : (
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
                  faceEditor={faceEditor}
                />
              )}
            </FaceResource>
          )}
        </div>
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
