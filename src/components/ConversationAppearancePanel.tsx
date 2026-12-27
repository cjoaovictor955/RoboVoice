import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Eye,
  Heart,
  Lightbulb,
  MousePointer2,
  Paintbrush,
  RotateCcw,
  Smile,
  Sparkles,
  Waves,
  X,
} from 'lucide-react';
import type { AvatarProfile, Expression } from '../types';
import { dialPreview } from './workshopPreview';
import { FaceWorkshop, TabletPreview } from './FaceWorkshop';
import type {
  ConversationAppearance,
  ConversationBackground,
  ConversationEyeStyle,
  ConversationFaceMode,
  ConversationFaceShape,
  ConversationGestureStyle,
  ConversationShellStyle,
} from '../utils/conversationAppearance';
import type { AuraGesture, FaceMotionStyle } from '../utils/faceBehavior';

interface ConversationAppearancePanelProps {
  profile: AvatarProfile;
  tablet: boolean;
  onApplyTablet: (look: ConversationAppearance) => void;
  appearance: ConversationAppearance;
  onChange: (appearance: ConversationAppearance) => void;
  onReset: () => void;
  isDefault: boolean;
  restorationMessage?: string;
  onUndo: () => void;
  onEditParts?: () => void;
  onClose: () => void;
  onPreviewGesture?: (gesture: AuraGesture) => void;
  onPreviewExpression?: (expression: Expression) => void;
}

const SECTION_BUTTON = 'rv-panel-button';

const BACKGROUNDS: Array<{ id: ConversationBackground; name: string; preview: string }> = [
  { id: 'aurora', name: 'Aurora', preview: 'linear-gradient(135deg,#063344,#14213d,#3b1b5a)' },
  { id: 'nebula', name: 'Nebulosa', preview: 'linear-gradient(135deg,#171036,#541f65,#111827)' },
  { id: 'sunset', name: 'Solar', preview: 'linear-gradient(135deg,#522132,#8a3b2d,#201632)' },
  { id: 'midnight', name: 'Noturno', preview: 'linear-gradient(135deg,#020617,#111827,#172554)' },
  { id: 'matrix', name: 'Matriz', preview: 'linear-gradient(135deg,#02150c,#063b24,#020a07)' },
];

const FACE_MODES: Array<{ id: ConversationFaceMode; name: string; detail: string }> = [
  { id: 'evolved', name: 'Aura Prime', detail: 'Nova direção visual e emocional' },
  { id: 'legacy', name: 'Legacy', detail: 'Rosto original, sem alterações' },
];

const FACE_SHAPES: Array<{ id: ConversationFaceShape; name: string; silhouette: string }> = [
  { id: 'soft-square', name: 'Equilíbrio', silhouette: 'rounded-[42%_42%_48%_48%]' },
  { id: 'oval', name: 'Orgânico', silhouette: 'rounded-[50%]' },
  { id: 'round', name: 'Amigável', silhouette: 'rounded-full' },
  { id: 'wide', name: 'Cinemático', silhouette: 'rounded-[38%]' },
  { id: 'android', name: 'Sintético', silhouette: 'rounded-t-[34%] rounded-b-[48%]' },
  { id: 'shield', name: 'Sentinela', silhouette: '[clip-path:polygon(15%_0,85%_0,100%_25%,80%_100%,20%_100%,0_25%)]' },
];

const EYE_STYLES: Array<{ id: ConversationEyeStyle; name: string }> = [
  { id: 'orb', name: 'Íris viva' },
  { id: 'capsule', name: 'Cápsula' },
  { id: 'minimal', name: 'Minimal' },
  { id: 'digital', name: 'Digital' },
  { id: 'anime', name: 'Anime' },
  { id: 'pixel', name: 'Pixel' },
];

const SHELLS: Array<{ id: ConversationShellStyle; name: string; detail: string; surface: string }> = [
  { id: 'glass', name: 'Vidro neural', detail: 'Profundo e luminoso', surface: 'linear-gradient(145deg,#4b6174,#0b1320 58%,#02050b)' },
  { id: 'porcelain', name: 'Porcelana', detail: 'Claro e delicado', surface: 'linear-gradient(145deg,#f8fafc,#94a3b8 55%,#334155)' },
  { id: 'carbon', name: 'Carbono', detail: 'Técnico e preciso', surface: 'repeating-linear-gradient(135deg,#202938 0 3px,#080c13 3px 8px)' },
  { id: 'hologram', name: 'Holograma', detail: 'Etéreo e experimental', surface: 'linear-gradient(145deg,rgba(34,211,238,.55),rgba(139,92,246,.18),#07111b)' },
];

const MOTIONS: Array<{ id: FaceMotionStyle; name: string; detail: string }> = [
  { id: 'calm', name: 'Serena', detail: 'Respiração e olhar discretos' },
  { id: 'natural', name: 'Natural', detail: 'Presença equilibrada' },
  { id: 'expressive', name: 'Expressiva', detail: 'Reações mais marcantes' },
];

const GESTURE_STYLES: Array<{ id: ConversationGestureStyle; name: string; detail: string; sample: string }> = [
  { id: 'organic', name: 'Traço orgânico', detail: 'Curvas leves de luz',
    sample: 'rounded-[50%] border-cyan-300/35 bg-gradient-to-r from-transparent via-cyan-300/15 to-transparent' },
  { id: 'robotic', name: 'Articulado', detail: 'Módulos mecânicos',
    sample: 'rounded-md border-violet-300/35 bg-[linear-gradient(90deg,transparent_48%,rgba(167,139,250,.2)_49%,rgba(167,139,250,.2)_51%,transparent_52%)]' },
  { id: 'hologram', name: 'Holográfico', detail: 'Projeção translúcida',
    sample: 'rounded-lg border-dashed border-sky-300/45 bg-[repeating-linear-gradient(0deg,rgba(125,211,252,.12)_0_1px,transparent_1px_4px)]' },
];

const TILE_OPTIONS = { shellStyle: SHELLS, motionStyle: MOTIONS, gestureStyle: GESTURE_STYLES };
const TILE_CLASSES = { shellStyle: 'p-2.5', motionStyle: 'rv-motion p-3', gestureStyle: 'rv-gesture p-2.5' };

const PRESETS: Array<{
  id: string;
  name: string;
  detail: string;
  colors: [string, string];
  patch: Partial<ConversationAppearance>;
}> = [
  {
    id: 'aurora',
    name: 'Aurora',
    detail: 'Acolhedora e elegante',
    colors: ['#22d3ee', '#a78bfa'],
    patch: { shellStyle: 'glass', background: 'aurora', faceShape: 'soft-square', eyeStyle: 'orb', motionStyle: 'natural', useProfileColors: true, showHalo: true, showShoulders: true, showParticles: true },
  },
  {
    id: 'lumi',
    name: 'Lumi',
    detail: 'Suave e humana',
    colors: ['#67e8f9', '#f0abfc'],
    patch: { shellStyle: 'porcelain', background: 'midnight', faceShape: 'oval', eyeStyle: 'anime', motionStyle: 'calm', useProfileColors: false, primaryColor: '#67e8f9', secondaryColor: '#f0abfc', showHalo: true, showShoulders: true },
  },
  {
    id: 'vector',
    name: 'Vector',
    detail: 'Preciso e tecnológico',
    colors: ['#38bdf8', '#8b5cf6'],
    patch: { shellStyle: 'carbon', background: 'nebula', faceShape: 'android', eyeStyle: 'digital', motionStyle: 'natural', useProfileColors: false, primaryColor: '#38bdf8', secondaryColor: '#8b5cf6', showHalo: false, showShoulders: true },
  },
  {
    id: 'spectra',
    name: 'Spectra',
    detail: 'Vibrante e futurista',
    colors: ['#34d399', '#22d3ee'],
    patch: { shellStyle: 'hologram', background: 'matrix', faceShape: 'shield', eyeStyle: 'pixel', motionStyle: 'expressive', useProfileColors: false, primaryColor: '#34d399', secondaryColor: '#22d3ee', showHalo: true, showShoulders: false, showParticles: true },
  },
];

const EXPRESSIONS: Array<{ id: Expression; name: string }> = [
  { id: 'neutral', name: 'Neutra' },
  { id: 'happy', name: 'Contente' },
  { id: 'thinking', name: 'Pensando' },
  { id: 'surprised', name: 'Surpresa' },
  { id: 'focused', name: 'Focada' },
];

const GESTURE_PREVIEWS: Array<{
  id: Exclude<AuraGesture, 'none'>;
  name: string;
  Icon: typeof Waves;
}> = [
  { id: 'greet', name: 'Saudação', Icon: Waves },
  { id: 'confirm', name: 'Conquista', Icon: Check },
  { id: 'idea', name: 'Ideia', Icon: Lightbulb },
  { id: 'care', name: 'Acolhimento', Icon: Heart },
];

function presetMatches(appearance: ConversationAppearance, patch: Partial<ConversationAppearance>): boolean {
  return Object.entries(patch).every(([key, value]) => appearance[key as keyof ConversationAppearance] === value);
}

function SectionTitle({ children, detail }: { children: React.ReactNode; detail?: string }) {
  return (
    <div className="mb-2.5">
      <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{children}</h3>
      {detail && <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{detail}</p>}
    </div>
  );
}

const QUICK_RANGES = [
  ['eyeScale', 'eye-scale', 'Escala dos olhos', .75, 1.3],
  ['mouthScale', 'mouth-scale', 'Escala da boca', .75, 1.35],
  ['glowIntensity', 'glow', 'Brilho de cena', 0, 1.5],
  ['animationIntensity', 'motion', 'Intensidade do movimento', 0, 1.5],
] as const;
const SWITCHES = [
  ['showHalo', 'Halo orbital', 'Cria uma assinatura ao redor da cabeça.'],
  ['showShoulders', 'Busto e ombros', 'Dá peso e presença ao personagem.'],
  ['showParticles', 'Partículas de energia', 'Movimento ambiental discreto.'],
  ['showRings', 'Anéis reativos', 'Respondem à voz e à escuta.'],
  ['showGrid', 'Grade técnica', 'Textura geométrica no cenário.'],
] as const;
type QuickKey = typeof QUICK_RANGES[number][0];
type QuickDraft = Partial<Pick<ConversationAppearance, QuickKey>>;
type PreviewRef = React.RefObject<((patch: QuickDraft) => void) | null>;

function QuickPreview({ profile, appearance, live }: {
  profile: AvatarProfile; appearance: ConversationAppearance; live: PreviewRef;
}) {
  const [patch, setPatch] = useState<QuickDraft>({});
  const art = useRef<HTMLDivElement>(null);
  const lastPaint = useRef(-Infinity);
  // Mantenha a escala original no SVG. Durante o arraste só a transformação
  // das partes afetadas muda. Ao confirmar, o perfil volta a comandar a escala.
  React.useImperativeHandle(live, () => next => {
    // O controle e o percentual recebem cada amostra. Limite apenas a
    // miniatura de 84 px, que pode exigir a rasterização de todo o SVG.
    const active = Object.keys(next).length > 0;
    if (active) {
      const now = performance.now();
      if (now - lastPaint.current < 120) return;
      lastPaint.current = now;
    } else {
      lastPaint.current = -Infinity;
      art.current?.removeAttribute('data-resizing');
    }
    if (next.eyeScale !== undefined || next.mouthScale !== undefined) {
      art.current?.setAttribute('data-resizing', '');
      const eyes = next.eyeScale !== undefined;
      const scale = eyes ? (next.eyeScale ?? 1) / appearance.eyeScale
        : (next.mouthScale ?? 1) / appearance.mouthScale;
      art.current?.querySelectorAll<HTMLElement>(eyes ? '.rv-eyelid' : '.rv-smile svg')
        .forEach(el => { el.style.scale = eyes ? String(scale) : scale + ' 1'; });
    } else {
      if (!active) {
        art.current?.querySelectorAll<HTMLElement>('.rv-eyelid, .rv-smile svg')
          .forEach(el => el.style.removeProperty('scale'));
      }
      setPatch(next);
    }
  }, [appearance]);
  return <div ref={art} className="origin-top-left scale-[.215]">
    <TabletPreview look={{...appearance,...patch}} profile={profile}/>
  </div>;
}

function RangeControl({
  live,
  field,
  id,
  label,
  value,
  minimum,
  maximum,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  live: PreviewRef;
  field: QuickKey;
  minimum: number;
  maximum: number;
  onChange: (value: number) => void;
}) {
  const box = useRef<HTMLLabelElement>(null);
  const dial = useRef<ReturnType<typeof dialPreview>>(null);
  const slider = useRef<HTMLInputElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const commit = () => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    const next = pending.current;
    pending.current = null;
    dial.current?.dispose();
    dial.current = null;
    if (readout.current) readout.current.textContent = Math.round(next * 100) + '%';
    live.current?.({});
    onChange(next);
  };
  React.useLayoutEffect(() => {
    const input = slider.current;
    if (!input || !readout.current) return;
    input.value = String(value);
    readout.current.textContent = Math.round(value * 100) + '%';
  }, [value]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    dial.current?.dispose();
  }, []);
  React.useLayoutEffect(() => {
    const input = slider.current;
    if (!input) return;
    function slide(event: Event) {
      if (event.type === 'input') event.stopPropagation();
      const next = (event.currentTarget as HTMLInputElement).valueAsNumber;
      if (event.type === 'change' && pending.current === null && next === value) return;
      if (pending.current === null && box.current && slider.current && readout.current
        && !matchMedia('(forced-colors: active)').matches) {
        dial.current = dialPreview(box.current, slider.current, readout.current, minimum, maximum);
      }
      pending.current = next;
      if (dial.current) dial.current.paint(next);
      else if (readout.current) readout.current.textContent = Math.round(next * 100) + '%';
      live.current?.({ [field]: next });
      clearTimeout(timer.current);
      if (event.type === 'change') commit();
      else timer.current = window.setTimeout(commit, 220);
    }
    input.addEventListener('input', slide);
    input.addEventListener('change', slide);
    return () => {
      input.removeEventListener('input', slide);
      input.removeEventListener('change', slide);
    };
  });
  return (
    <label ref={box} htmlFor={id} className="rv-quick relative block rounded-2xl border border-white/[0.07] bg-white/[0.025] px-3 py-3">
      <span className="mb-2 flex items-center justify-between gap-3 text-[11px] text-slate-300">
        <span>{label}</span>
        <span ref={readout} className="h-5 w-12 text-center [contain:strict] rounded-md bg-cyan-300/10 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200" />
      </span>
      <input ref={slider} id={id} aria-label={label} type="range" min={minimum} max={maximum} step={0.05} defaultValue={value}
        onBlur={commit} onPointerUp={commit}
        onPointerCancel={commit} onKeyUp={commit} className="h-6 w-full [contain:strict] accent-cyan-400" />
    </label>
  );
}

function ToggleControl({ label, detail, checked, onChange }: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="group flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.025] px-3 py-3 transition hover:border-white/[0.13]">
      <span>
        <span className="block text-[11px] font-medium text-slate-200">{label}</span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-300">{detail}</span>
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full border transition focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-cyan-300 ${checked ? 'border-cyan-300/60 bg-cyan-300/20' : 'border-white/15 bg-black/30'}`}>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
        <span className={`absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full transition ${checked ? 'left-[18px] bg-cyan-200 shadow-[0_0_12px_rgba(103,232,249,.7)]' : 'left-[2px] bg-slate-500'}`} />
      </span>
    </label>
  );
}

export const ConversationAppearancePanel: React.FC<ConversationAppearancePanelProps> = ({
  profile, tablet, onApplyTablet,
  appearance,
  onChange,
  onReset,
  isDefault,
  restorationMessage,
  onUndo,
  onEditParts,
  onClose,
  onPreviewGesture,
  onPreviewExpression,
}) => {
  const update = (patch: Partial<ConversationAppearance>) => onChange({ ...appearance, ...patch });
  const live = useRef<((patch: QuickDraft) => void) | null>(null);
  const [advanced,setAdvanced] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const cancelAdvanced = () => {
    setAdvanced(false);
    requestAnimationFrame(() => opener.current?.focus({preventScroll:true}));
  };
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const resetButtonRef = useRef<HTMLButtonElement>(null);
  const cancelResetRef = useRef<HTMLButtonElement>(null);
  const undoButtonRef = useRef<HTMLButtonElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const confirmResetRef = useRef(false);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = advanced ? cancelAdvanced : onClose;
  const evolved = appearance.faceMode === 'evolved';

  function tiles(field: 'shellStyle' | 'motionStyle' | 'gestureStyle') {
    return TILE_OPTIONS[field].map(option => (
      <button key={option.id} type="button" onClick={() => update({ [field]: option.id })}
        aria-pressed={appearance[field] === option.id} className={`rv-choice ${TILE_CLASSES[field]}`}>
        {'surface' in option
          ? <span className="mb-2 block h-8 rounded-xl border border-white/10" style={{ background: option.surface }} />
          : 'sample' in option ? <span className={`mb-2 block h-6 w-full border ${option.sample}`} /> : <Activity />}
        <span className={field === 'gestureStyle' ? 'rv-tile-title text-[11px]' : 'rv-tile-title'}>{option.name}</span>
        <span className="rv-tile-detail">{option.detail}</span>
      </button>
    ));
  }

  const cancelReset = () => {
    confirmResetRef.current = false;
    setConfirmReset(false);
    requestAnimationFrame(() => resetButtonRef.current?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (confirmReset) cancelResetRef.current?.focus({ preventScroll: true });
  }, [confirmReset]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => closeButtonRef.current?.focus({ preventScroll: true }));
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (confirmResetRef.current) cancelReset();
        else onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])',
      ) || []).filter((element) => !element.closest('details:not([open])') || element.matches('summary'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, []);

  const jumpToSection = (section: string) => {
    const scroll = scrollRef.current;
    const target = scroll?.querySelector<HTMLElement>(`[data-appearance-section="${section}"]`);
    if (!scroll || !target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    scroll.scrollTop = Math.max(0, target.offsetTop - 12);
  };

  if (advanced) return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
      className="relative h-full max-h-[48rem] w-full max-w-6xl overflow-hidden rounded-2xl border border-white/15">
      <FaceWorkshop original={appearance} profile={profile} apply={onApplyTablet} cancel={cancelAdvanced}
        titleId={titleId} focusRef={closeButtonRef} />
    </div>
  );

  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative flex h-full max-h-[46rem] min-h-0 w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#080b12] shadow-[0_30px_90px_rgba(0,0,0,0.76)] sm:rounded-3xl">
      <header className="relative flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-3 py-2 sm:px-4">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/50 to-transparent" />
        <div className="flex min-w-0 items-center gap-3">
          {tablet ? (
            <div aria-hidden="true" className="pointer-events-none h-12 w-[84px] shrink-0 overflow-hidden rounded-xl bg-black">
              <QuickPreview appearance={appearance} profile={profile} live={live}/>
            </div>
          ) : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-300/[0.08] text-cyan-200"><Paintbrush className="h-4 w-4" /></span>}
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-semibold text-white">Personalizar rosto</h2>
            <p className="text-xs text-slate-400">As alterações são salvas neste dispositivo.</p>
          </div>
        </div>
        <button ref={closeButtonRef} type="button" onClick={onClose} aria-label="Fechar personalização" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"><X className="h-4 w-4" /></button>
      </header>

      <nav aria-label="Seções da personalização" className="custom-scrollbar flex shrink-0 gap-1.5 overflow-x-auto border-b border-white/10 px-3 py-1.5">
        <button type="button" className={SECTION_BUTTON + ' rv-open-workshop'} ref={opener}
          onClick={()=>{setAdvanced(true); requestAnimationFrame(()=>closeButtonRef.current?.focus({preventScroll:true}));}}>Avançado</button>
        {Object.entries({ style: 'Estilo', motion: 'Movimento', colors: 'Cores', details: 'Ajustes' })
          .map(([id, label]) => (id !== 'motion' || evolved) &&
            <button key={id} type="button" onClick={() => jumpToSection(id)} className={SECTION_BUTTON}>{label}</button>)}
      </nav>

      <div ref={scrollRef} className="custom-scrollbar relative min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-3 sm:p-4">
        <section data-appearance-section="style">
          <label className="mb-4 flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-cyan-200/20 bg-cyan-300/5 p-3">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-cyan-300" checked={appearance.lightweight}
              onChange={(event) => update({ lightweight: event.currentTarget.checked })} />
            <span className="text-sm font-semibold text-cyan-100">Rosto leve para o tablet
              <span className="mt-1 block font-normal text-slate-300">Na apresentação, toque no rosto para direcionar o olhar da Aura ou segure para ouvir a última resposta.</span>
            </span>
          </label>
          <SectionTitle detail={tablet ? 'O casco, a silhueta, o cenário e as mãos aparecem apenas no robô completo.' : 'A versão anterior permanece disponível sem perder sua configuração.'}>Geração do rosto</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            {FACE_MODES.map((mode) => {
              const selected = appearance.faceMode === mode.id;
              return (
                <button key={mode.id} type="button" onClick={() => update({ faceMode: mode.id })} aria-pressed={selected} className="rv-choice rv-generation">
                  {selected && <Check className="absolute right-2.5 top-2.5 h-3.5 w-3.5 text-cyan-200" />}
                  <span className="block text-xs font-semibold">{mode.name}</span>
                  <span className="mt-1 block pr-3 text-[11px] leading-relaxed text-slate-300">{mode.detail}</span>
                </button>
              );
            })}
          </div>
        </section>

        {evolved ? (
          <>
            <section>
              <SectionTitle detail="Cada direção combina material, anatomia, olhos e ritmo.">Identidades completas</SectionTitle>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PRESETS.map((preset) => {
                  const selected = presetMatches(appearance, preset.patch);
                  return (
                    <button key={preset.id} type="button" onClick={() => update(preset.patch)} aria-pressed={selected} className={`group relative overflow-hidden rounded-2xl border p-2.5 text-left transition hover:-translate-y-0.5 ${selected ? 'border-cyan-300/50 bg-cyan-300/[0.07]' : 'border-white/[0.08] bg-white/[0.025] hover:border-cyan-300/35 hover:bg-cyan-300/[0.045]'}`}>
                      {selected && <Check className="absolute right-3 top-3 z-10 h-3.5 w-3.5 text-cyan-100 drop-shadow-[0_0_5px_rgba(103,232,249,.8)]" />}
                      <span className="mb-2 block h-10 rounded-xl border border-white/10" style={{ background: `radial-gradient(circle at 35% 35%,${preset.colors[0]},transparent 24%),radial-gradient(circle at 70% 70%,${preset.colors[1]},transparent 32%),#080c15` }} />
                      <span className={`block text-xs font-semibold ${selected ? 'text-cyan-100' : 'text-slate-200 group-hover:text-white'}`}>{preset.name}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-400">{preset.detail}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <SectionTitle>Material do casco</SectionTitle>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {tiles('shellStyle')}
              </div>
            </section>
          </>
        ) : (
          <div className="rounded-2xl border border-amber-200/15 bg-amber-200/[0.04] px-4 py-3">
            <p className="text-[11px] font-medium text-amber-100">Visual original preservado</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">O Legacy mantém a geometria anterior. Volte para Aura Prime para usar materiais, corpo, microexpressões e gestos contextuais.</p>
          </div>
        )}

        <section>
          <SectionTitle detail={evolved ? 'A silhueta muda o caráter; os olhos definem a leitura emocional.' : 'Ajustes compatíveis com o rosto clássico.'}>Anatomia e olhar</SectionTitle>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {FACE_SHAPES.map((shape) => {
              const disabled = !evolved && (shape.id === 'android' || shape.id === 'shield');
              const selected = appearance.faceShape === shape.id;
              return (
                <button key={shape.id} type="button" disabled={disabled} onClick={() => update({ faceShape: shape.id })}
                  aria-pressed={selected} className="rv-choice rv-design p-2">
                  <span className={shape.silhouette} />
                  <span className="block truncate text-[11px] font-medium">{shape.name}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {EYE_STYLES.map((eye) => {
              const disabled = !tablet && !evolved && (eye.id === 'anime' || eye.id === 'pixel');
              const selected = appearance.eyeStyle === eye.id;
              return (
                <button key={eye.id} type="button" disabled={disabled} onClick={() => update({ eyeStyle: eye.id })}
                  aria-pressed={selected} className="rv-choice rv-eyes rounded-xl px-2 py-2 text-[11px] font-medium">
                  <Eye className="mx-auto mb-1 h-3.5 w-3.5" />{eye.name}
                </button>
              );
            })}
          </div>
        </section>

        {evolved && (
          <section data-appearance-section="motion">
            <SectionTitle detail="O rosto se move o tempo todo de forma sutil, sem repetir gestos decorativos.">Personalidade em movimento</SectionTitle>
            <div className="grid grid-cols-3 gap-2">
              {tiles('motionStyle')}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => update({ gestureMode: 'contextual' })} aria-pressed={appearance.gestureMode === 'contextual'} className={`rounded-2xl border p-3 text-left transition ${appearance.gestureMode === 'contextual' ? 'border-emerald-300/45 bg-emerald-300/[0.07]' : 'border-white/[0.08] bg-white/[0.025]'}`}>
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-200"><Sparkles className="h-3.5 w-3.5 text-emerald-200" /> Gestos com intenção</span>
                <span className="mt-1 block text-[11px] leading-relaxed text-slate-300">Aparecem uma vez quando a fala comunica saudação, conquista, ideia ou acolhimento.</span>
              </button>
              <button type="button" onClick={() => update({ gestureMode: 'off' })} aria-pressed={appearance.gestureMode === 'off'} className={`rounded-2xl border p-3 text-left transition ${appearance.gestureMode === 'off' ? 'border-slate-300/35 bg-white/[0.06]' : 'border-white/[0.08] bg-white/[0.025]'}`}>
                <span className="block text-xs font-semibold text-slate-200">Somente rosto</span>
                <span className="mt-1 block text-[11px] leading-relaxed text-slate-300">Desativa a linguagem de mãos, mantendo olhar, sobrancelhas e postura.</span>
              </button>
            </div>
            <p className="mb-2 mt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Acabamento da linguagem corporal</p>
            <div className="grid grid-cols-3 gap-2">
              {tiles('gestureStyle')}
            </div>
          </section>
        )}

        {evolved && (
          <section className="rounded-3xl border border-cyan-300/10 bg-gradient-to-br from-cyan-300/[0.045] to-violet-300/[0.025] p-3.5">
            <SectionTitle detail="Escolha uma reação para vê-la por alguns segundos com o editor fechado. O teste preserva seus ajustes.">Laboratório de atuação</SectionTitle>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {GESTURE_PREVIEWS.map(({ id, name, Icon }) => (
                <button key={id} type="button" onClick={() => onPreviewGesture?.(id)} className="rv-preview-reaction px-1.5 font-medium text-slate-400 hover:border-cyan-300/35 hover:text-cyan-100">
                  <Icon className="mx-auto mb-1 h-3.5 w-3.5" />{name}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {EXPRESSIONS.map((mood) => (
                <button key={mood.id} type="button" onClick={() => onPreviewExpression?.(mood.id)} className="rv-preview-reaction px-1 text-slate-300 hover:border-violet-300/35 hover:text-violet-100">
                  <Smile className="mx-auto mb-1 h-3 w-3" />{mood.name}
                </button>
              ))}
            </div>
          </section>
        )}

        <section data-appearance-section="colors">
          <SectionTitle>Paleta e ambiente</SectionTitle>
          <ToggleControl label="Harmonizar com o perfil" detail="Usa as cores da assistente escolhida." checked={appearance.useProfileColors} onChange={(useProfileColors) => update({ useProfileColors })} />
          <div className={`rv-palettes mt-2 grid grid-cols-2 gap-2 transition ${appearance.useProfileColors ? 'pointer-events-none opacity-35' : ''}`} aria-disabled={appearance.useProfileColors}>
            {(['primaryColor', 'secondaryColor'] as const).map(field => (
              <label key={field}>{field === 'primaryColor' ? 'Luz principal' : 'Luz de apoio'}
                <input type="color" value={appearance[field]} onChange={event => update({ [field]: event.target.value })}
                  disabled={appearance.useProfileColors} aria-label={field === 'primaryColor' ? 'Cor principal do rosto' : 'Cor secundária do rosto'} />
              </label>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {BACKGROUNDS.map((background) => {
              const selected = appearance.background === background.id;
              return (
                <button key={background.id} type="button" onClick={() => update({ background: background.id })} aria-pressed={selected} className={`rounded-xl border p-1.5 transition ${selected ? 'border-cyan-300/55 bg-cyan-300/[0.06]' : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'}`}>
                  <span className="block h-7 rounded-lg border border-white/10" style={{ background: background.preview }} />
                  <span className={`mt-1 block truncate text-[11px] ${selected ? 'text-cyan-100' : 'text-slate-400'}`}>{background.name}</span>
                </button>
              );
            })}
          </div>
        </section>

        <details data-appearance-section="details" className="group rounded-3xl border border-white/[0.08] bg-white/[0.02] p-3.5">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            Ajustes finos <span className="text-lg font-light text-slate-400 transition group-open:rotate-45">+</span>
          </summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {QUICK_RANGES.map(([field, id, label, minimum, maximum]) => (
              <RangeControl key={field} field={field} id={'appearance-' + id} live={live} label={label}
                value={appearance[field]} minimum={minimum} maximum={maximum} onChange={value => update({ [field]: value })} />
            ))}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {SWITCHES.map(([field, label, detail]) => (
              <ToggleControl key={field} label={label} detail={detail} checked={appearance[field]} onChange={value => update({ [field]: value })} />
            ))}
          </div>
        </details>
      </div>
      <footer className="shrink-0 border-t border-white/10 bg-[#0d1320] px-3 py-2">
        {confirmReset ? (
          <>
            <p className="mb-2 text-xs text-slate-300" role="status">Restaurar o visual de fábrica, incluindo cores, estilo e posição das partes?</p>
            <div className="flex flex-wrap gap-2">
              <button ref={cancelResetRef} type="button" onClick={cancelReset} className={SECTION_BUTTON}>Cancelar</button>
              <button type="button" onClick={() => {
                onReset();
                confirmResetRef.current = false;
                setConfirmReset(false);
                requestAnimationFrame(() => undoButtonRef.current?.focus({ preventScroll: true }));
              }} className="min-h-11 rounded-xl bg-cyan-300 px-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300">Restaurar aparência</button>
            </div>
          </>
        ) : (
          <>
            {restorationMessage && <p role="status" className="mb-1.5 text-xs text-emerald-200">{restorationMessage}</p>}
            <div className="flex flex-wrap items-center gap-1.5">
              {onEditParts && <button type="button" onClick={onEditParts} className={SECTION_BUTTON}><MousePointer2 className="h-4 w-4" /> Editar partes</button>}
              <button ref={resetButtonRef} type="button" disabled={isDefault} onClick={() => {
                confirmResetRef.current = true;
                setConfirmReset(true);
              }} className={SECTION_BUTTON}><RotateCcw className="h-4 w-4" /> Voltar ao padrão</button>
              {restorationMessage && <button ref={undoButtonRef} type="button" onClick={onUndo} className={SECTION_BUTTON + ' text-cyan-200'}>Desfazer restauração</button>}
            </div>
          </>
        )}
      </footer>
    </div>
  );
};
