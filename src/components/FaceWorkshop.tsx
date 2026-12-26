import React, { useId, useRef, useState } from 'react';
import { Check, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import type { AvatarProfile } from '../types';
import {
  type ConversationAppearance as Look,
  type EditableFacePartId,
  type EditableFacePartTransform,
} from '../utils/conversationAppearance';
import { FACE_LIMITS, TINT_KEYS, type DetailKey, type Tint } from '../utils/faceDetails';
import { positionedParts, positionStyle } from './positionPreview';
import { useFaceStageScale } from '../utils/useFaceStageScale';
import { TabletFace } from './TabletFace';
import { dialPreview, lensPreview } from './workshopPreview';
import './FaceWorkshop.css';

const groups = {
  Olhos: ['eyeWidth', 'eyeHeight', 'eyeTilt', 'rim', 'lower', 'glass'],
  Íris: ['iris', 'pupil', 'ring', 'sectors', 'outer', 'reflection'],
  Sobrancelhas: ['browWidth', 'browWeight', 'browTilt', 'arch', 'browLift'],
  Boca: ['smile', 'lipWidth', 'lipWeight', 'jaw', 'lipFill'],
  Movimento: ['blink', 'travel', 'breath', 'pulse', 'pulseTime'],
  Posição: [],
  Cores: [],
} satisfies Record<string, DetailKey[]>;
type Group = keyof typeof groups;
// These parameters already drive the artwork through CSS. During a drag update
// the preview directly, without rebuilding the SVG and every other control.
const previewProperties: Partial<Record<DetailKey, string>> = {
  iris: '--rv-lens',
  eyeWidth: '--rv-eye-width',
  eyeHeight: '--rv-eye-height',
  eyeTilt: '--rv-eye-tilt',
  browWidth: '--rv-brow-width',
  browWeight: '--rv-brow-weight',
  browTilt: '--rv-brow-tilt',
  browLift: '--rv-lift',
  breath: '--rv-float',
  pulse: '--rv-pulse',
  pulseTime: '--rv-period',
};
const labels: Record<DetailKey, string> = {
  eyeWidth: 'Largura dos olhos',
  eyeHeight: 'Abertura dos olhos',
  eyeTilt: 'Inclinação dos olhos',
  rim: 'Pálpebra superior',
  lower: 'Luz inferior',
  glass: 'Fundo do olho',
  iris: 'Diâmetro da íris',
  pupil: 'Pupila',
  ring: 'Espessura do anel',
  sectors: 'Marcas da íris',
  outer: 'Arco externo',
  reflection: 'Reflexo',
  browWidth: 'Comprimento',
  browWeight: 'Espessura',
  browTilt: 'Inclinação',
  arch: 'Arco',
  browLift: 'Elevação ao reagir',
  lipWidth: 'Largura da boca',
  lipWeight: 'Espessura do traço',
  smile: 'Curvatura do sorriso',
  jaw: 'Abertura ao falar',
  lipFill: 'Luz interna na fala',
  blink: 'Frequência de piscar',
  travel: 'Deslocamento do olhar',
  breath: 'Respiração',
  pulse: 'Pulso ao ouvir',
  pulseTime: 'Ciclo do pulso',
};
const parts = {
  leftEye: 'Olho esquerdo',
  rightEye: 'Olho direito',
  leftBrow: 'Sobrancelha esquerda',
  rightBrow: 'Sobrancelha direita',
  mouth: 'Boca',
};
type Part = keyof typeof parts;
const pairs: Partial<Record<Part, Part>> = {
  leftEye: 'rightEye',
  rightEye: 'leftEye',
  leftBrow: 'rightBrow',
  rightBrow: 'leftBrow',
};
const poses = { idle: 'Repouso', listening: 'Escuta', thinking: 'Pensando', speaking: 'Fala' } as const;
type Pose = keyof typeof poses;
const styles = {
  orb: 'Íris viva',
  capsule: 'Cápsula',
  minimal: 'Minimal',
  digital: 'Digital',
  anime: 'Anime',
  pixel: 'Pixel',
};

function colorFor(look: Look, profile: AvatarProfile, key: Tint) {
  const primary = look.useProfileColors ? profile.eyeColor || '#22d3ee' : look.primaryColor;
  const secondary = look.useProfileColors
    ? profile.accentGlow || profile.mouthColor || '#a78bfa'
    : look.secondaryColor;
  return key === 'rightBrow' || key === 'rightEye' ? secondary : primary;
}

export function TabletPreview({
  look,
  profile,
  pose = 'idle',
}: {
  look: Look;
  profile: AvatarProfile;
  pose?: Pose;
}) {
  const mouthId = useId();
  const partProps = (id: EditableFacePartId) => ({ style: positionStyle(id, look.faceParts) });
  return (
    <TabletFace
      profile={profile}
      appearance={look}
      stage={pose}
      expression="happy"
      spokenText=""
      morph={{ openY: 0.75, scaleX: 0.96, roundness: 0.24, curve: 0.3, teeth: 0, glowBoost: 1 }}
      speaking={pose === 'speaking'}
      level={0.6}
      primary={colorFor(look, profile, 'leftEye')}
      secondary={colorFor(look, profile, 'rightEye')}
      mouthId={mouthId}
      intensity={look.animationIntensity}
      editing={false}
      canRepeat={false}
      partProps={partProps}
    />
  );
}

type DialProps = {
  id: string;
  label: string;
  value: number;
  range: readonly [number, number, number];
  unit?: string;
  onValue: (value: number) => void;
  onEnd: () => void;
};

function Dial({ id, label, value, range: [min, max, initial], unit = '%', onValue, onEnd }: DialProps) {
  const container = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const readout = useRef<HTMLInputElement>(null);
  const reset = useRef<HTMLButtonElement>(null);
  const preview = useRef<ReturnType<typeof dialPreview>>(null);
  const sync = useRef<number | undefined>(undefined);
  const syncReadout = () => {
    const input = readout.current;
    if (input && slider.current && input.value !== slider.current.value) input.value = slider.current.value;
  };
  React.useLayoutEffect(() => () => {
    window.clearTimeout(sync.current);
    preview.current?.dispose();
    preview.current = null;
  }, []);
  // Keep native controls in sync without a React commit for each pointer sample.
  // A committed change (including undo and redo) always takes precedence.
  const display = (next: number) => {
    preview.current?.paint(next);
    const text = String(next);
    // While the canvas shows the live value, avoid rebuilding Chrome's
    // hidden number editor on every sample. Flush before keyboard focus.
    window.clearTimeout(sync.current);
    if (preview.current) sync.current = window.setTimeout(syncReadout, 160);
    else if (readout.current && readout.current.value !== text) readout.current.value = text;
    if (slider.current) {
      if (slider.current.value !== text) slider.current.value = text;
      slider.current.setAttribute('aria-valuetext', text + unit);
    }
    if (reset.current && reset.current.disabled !== (next === initial)) reset.current.disabled = next === initial;
  };
  React.useLayoutEffect(() => display(value), [value, unit]);
  // A continuous range interaction belongs entirely to this dial. Handle its
  // high-frequency samples here, keeping the final change event available to
  // assistive technologies that send a change without preceding input events.
  React.useLayoutEffect(() => {
    const range = slider.current;
    if (!range) return;
    const slide = (event: Event) => {
      if (event.type === 'input') event.stopPropagation();
      else if (range.value === readout.current?.value && !container.current?.dataset.sliding) return;
      const box = container.current;
      if (box && !box.dataset.sliding) {
        // Preserve wrapped labels on compact screens while isolating range layout.
        box.style.height = box.getBoundingClientRect().height + 'px';
        box.dataset.sliding = 'true';
        if (readout.current && !matchMedia('(forced-colors: active)').matches) {
          preview.current = dialPreview(box, range, readout.current, min, max);
        }
      }
      const next = range.valueAsNumber;
      display(next);
      onValue(next);
      if (event.type === 'change') finish();
    };
    range.addEventListener('input', slide);
    range.addEventListener('change', slide);
    return () => {
      range.removeEventListener('input', slide);
      range.removeEventListener('change', slide);
    };
  });
  const finish = () => {
    window.clearTimeout(sync.current);
    syncReadout();
    preview.current?.dispose();
    preview.current = null;
    if (container.current) {
      container.current.style.removeProperty('height');
      delete container.current.dataset.sliding;
    }
    onEnd();
  };
  const commit = (event: React.FocusEvent<HTMLInputElement>) => {
    const number = event.currentTarget.valueAsNumber;
    const next = Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : value;
    display(next);
    if (next !== value) onValue(next);
    onEnd();
  };
  return (
    <div className="rv-dial" ref={container}>
      <label htmlFor={id}>{label}</label>
      <div className="rv-readout">
        <input
          ref={readout}
          aria-label={label + ' · valor exato'}
          type="number"
          step="1"
          min={min}
          max={max}
          defaultValue={value}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span>{unit}</span>
      </div>
      <button
        ref={reset}
        type="button"
        aria-label={'Restaurar ' + label}
        title={'Padrão · ' + initial + unit}
        disabled={value === initial}
        onClick={() => {
          display(initial);
          onValue(initial);
          finish();
        }}
      >
        <RotateCcw size={15} />
      </button>
      <input
        ref={slider}
        id={id}
        type="range"
        aria-valuetext={value + unit}
        min={min}
        max={max}
        defaultValue={value}
        onBlur={finish}
        onPointerUp={finish}
        onPointerCancel={finish}
        onKeyUp={finish}
      />
    </div>
  );
}

export function FaceWorkshop({
  original,
  profile,
  cancel,
  apply,
  titleId,
  focusRef,
}: {
  original: Look;
  profile: AvatarProfile;
  cancel: () => void;
  apply: (look: Look) => void;
  titleId: string;
  focusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const [group, setGroup] = useState<Group>('Olhos');
  const [pose, setPose] = useState<Pose>('idle');
  const [part, setPart] = useState<Part>('leftEye');
  const [linked, setLinked] = useState(true);
  const [before, setBefore] = useState(false);
  const [guide, setGuide] = useState(false);
  const [draft, setDraft] = useState(original);
  const latest = useRef(original);
  const history = useRef<{ past: Look[]; future: Look[]; field?: string }>({ past: [], future: [] });
  const stage = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const scale = useFaceStageScale(stage, art, 1.38, true);
  const d = draft.details;
  const h = history.current;
  const lenses = useRef<ReturnType<typeof lensPreview>>(null);
  React.useLayoutEffect(() => () => {
    lenses.current?.dispose();
    lenses.current = null;
  }, []);
  const end = () => {
    lenses.current?.dispose();
    lenses.current = null;
    h.field = undefined;
    setDraft(latest.current);
  };
  // One continuous drag is one undo step, regardless of the browser's event rate.
  function remember(next: Look, field?: string) {
    if (!field || h.field !== field) {
      if (h.past.length >= 48) h.past.shift();
      h.past.push(latest.current);
    }
    h.field = field;
    h.future.length = 0;
    latest.current = next;
  }
  function change(next: Look, field?: string) {
    remember(next, field);
    setBefore(false);
    setDraft(next);
  }
  function changeDetail(field: DetailKey, value: number) {
    const look = latest.current;
    const next = { ...look, details: { ...look.details, [field]: value } };
    const property = previewProperties[field];
    if (h.field === field && art.current) {
      lenses.current ??= lensPreview(art.current, field, next.details, look.glowIntensity);
      if (lenses.current) {
        lenses.current.paint(next.details);
        latest.current = next;
        return;
      }
    }
    if (property && h.field === field) {
      const face = art.current?.querySelector<HTMLElement>('.rv-tablet');
      if (face) {
        const css = field.endsWith('Tilt') ? value + 'deg' : field === 'pulseTime' ? value + 'ms' : String(value / 100);
        face.style.setProperty(property, css);
        latest.current = next;
        return;
      }
    }
    change(next, field);
  }
  function jump(back: boolean) {
    const next = (back ? h.past : h.future).pop();
    if (!next) return;
    (back ? h.future : h.past).push(latest.current);
    latest.current = next;
    end();
    setBefore(false);
  }
  function move(patch: Partial<EditableFacePartTransform>, field?: 'x' | 'y' | 'scale') {
    const look = latest.current;
    const twin = linked ? pairs[part] : undefined;
    const faceParts = positionedParts(look.faceParts, part, twin, patch);
    const next = { ...look, faceParts };
    const root = art.current;
    if (!field || before || !root) return change(next, field);

    // During a drag only the anchors move. Dial finishes the gesture with end(),
    // which commits the same transforms to React, including any hidden parts.
    remember(next, field);
    const paint = (id: Part) => {
      const anchor = root.querySelector<HTMLElement>(`[data-face-part="${id}"]`);
      if (anchor) Object.assign(anchor.style, positionStyle(id, faceParts));
    };
    paint(part);
    if (twin) paint(twin);
  }
  function tint(key: Tint, color?: string) {
    const colors = { ...d.colors };
    if (color) colors[key] = color;
    else delete colors[key];
    change({ ...draft, details: { ...d, colors } }, color ? key : undefined);
  }
  const selected = draft.faceParts[part];
  const lens = ['orb', 'anime', 'capsule'].includes(draft.eyeStyle);
  const lids = ['orb', 'anime'].includes(draft.eyeStyle);
  const fields: DetailKey[] = groups[group];
  const visible = fields.filter((k) => {
    if (['rim', 'lower', 'glass'].includes(k)) return lids;
    if (group === 'Íris') return lens || (k === 'iris' && draft.eyeStyle === 'pixel');
    if (k === 'travel') return (lens || draft.eyeStyle === 'pixel') && profile.pupilTracking;
    if (k === 'pulse' || k === 'pulseTime') return lens;
    return true;
  });
  const setStyle = (style: Look['eyeStyle']) => change({ ...draft, eyeStyle: style });
  return (
    <div className="rv-workshop">
      <header>
        <h2 id={titleId}>
          Ajuste avançado <span>Rosto leve do tablet</span>
        </h2>
        <button type="button" disabled={!h.past.length} aria-label="Desfazer" onClick={() => jump(true)}>
          <Undo2 size={18} />
        </button>
        <button type="button" disabled={!h.future.length} aria-label="Refazer" onClick={() => jump(false)}>
          <Redo2 size={18} />
        </button>
      </header>
      <div className="rv-workspace">
        <div className="rv-monitor">
          <div ref={stage} className="rv-screen" data-grid={guide} data-speaking={pose === 'speaking'}>
            <div ref={art} style={{ transform: 'scale(' + scale + ')' }}>
              <TabletPreview look={before ? original : draft} profile={profile} pose={pose} />
            </div>
            {before && <span>Antes</span>}
          </div>
          <div className="rv-scenes" role="group" aria-label="Simular sem microfone">
            {(Object.keys(poses) as Pose[]).map((key) => (
              <button type="button" key={key} aria-pressed={key === pose} onClick={() => setPose(key)}>
                {poses[key]}
              </button>
            ))}
          </div>
        </div>
        <div className="rv-inspector">
          <nav aria-label="Detalhes do rosto">
            {(Object.keys(groups) as Group[]).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={group === key}
                onClick={(e) => {
                  setGroup(key);
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
              >
                {key}
              </button>
            ))}
          </nav>
          <div className="rv-fields custom-scrollbar" key={group}>
            {group === 'Olhos' && (
              <label>
                Modelo de olhos
                <select value={draft.eyeStyle} onChange={(e) => setStyle(e.target.value as Look['eyeStyle'])}>
                  {Object.entries(styles).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {group === 'Íris' && !lens && (
              <button type="button" onClick={() => setStyle('orb')}>
                Usar Íris viva para liberar todos os detalhes
              </button>
            )}
            {group === 'Movimento' && (
              <p>Veja o pulso em Escuta. O modo de movimento reduzido do aparelho tem prioridade.</p>
            )}
            {group === 'Boca' && <p>Teste a abertura e a luz interna em Fala, sem usar o microfone.</p>}
            {visible.map((k) => (
              <Dial
                key={k}
                id={'tune-' + k}
                label={labels[k]}
                range={FACE_LIMITS[k]}
                value={d[k]}
                unit={
                  k.endsWith('Tilt')
                    ? '°'
                    : k === 'smile' || k === 'arch'
                      ? 'px'
                      : k === 'sectors'
                        ? ''
                        : k === 'pulseTime'
                          ? 'ms'
                          : '%'
                }
                onEnd={end}
                onValue={(v) => changeDetail(k, v)}
              />
            ))}
            {group === 'Posição' && (
              <>
                <label>
                  Parte
                  <select value={part} onChange={(e) => setPart(e.target.value as Part)}>
                    {Object.entries(parts).map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {pairs[part] && (
                  <label>
                    <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.target.checked)} />{' '}
                    Espelhar alterações no outro lado
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={selected.visible}
                    onChange={(e) => move({ visible: e.target.checked })}
                  />{' '}
                  Mostrar parte
                </label>
                <Dial
                  id="tune-x"
                  label="Horizontal"
                  value={selected.x}
                  range={[-160, 160, 0]}
                  unit="px"
                  onEnd={end}
                  onValue={(x) => move({ x }, 'x')}
                />
                <Dial
                  id="tune-y"
                  label="Vertical"
                  value={selected.y}
                  range={[-160, 160, 0]}
                  unit="px"
                  onEnd={end}
                  onValue={(y) => move({ y }, 'y')}
                />
                <Dial
                  id="tune-scale"
                  label="Tamanho"
                  value={Math.round(selected.scale * 100)}
                  range={[35, 250, 100]}
                  onEnd={end}
                  onValue={(v) => move({ scale: v / 100 }, 'scale')}
                />
                <button type="button" onClick={() => move({ x: 0, y: 0, scale: 1, visible: true })}>
                  Centralizar e restaurar parte
                </button>
              </>
            )}
            {group === 'Cores' && (
              <>
                <p>Defina uma cor por parte. A seta volta à cor herdada da paleta.</p>
                {TINT_KEYS.map((key) => {
                  const title = key === 'iris' ? 'Íris dos dois olhos' : parts[key];
                  const color =
                    d.colors[key] ??
                    (key === 'iris' ? d.colors.leftEye : undefined) ??
                    colorFor(draft, profile, key);
                  return (
                    <div className="rv-color" key={key}>
                      <label>
                        {title}
                        <input
                          aria-label={'Cor · ' + title}
                          type="color"
                          value={color}
                          onChange={(e) => tint(key, e.target.value)}
                          onBlur={end}
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={'Herdar cor · ' + title}
                        disabled={!d.colors[key]}
                        onClick={() => tint(key)}
                      >
                        <RotateCcw size={15} />
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
      </div>
      <footer>
        <button type="button" aria-pressed={before} onClick={() => setBefore(!before)}>
          {before ? 'Ver ajuste' : 'Comparar'}
        </button>
        <button type="button" aria-pressed={guide} onClick={() => setGuide(!guide)}>
          Guias
        </button>
        <button type="button" ref={focusRef} onClick={cancel}>
          Cancelar
        </button>
        <button
          type="button"
          className="rv-apply"
          disabled={before}
          onClick={() => apply({ ...latest.current, lightweight: true })}
        >
          <Check size={16} />
          Aplicar
        </button>
      </footer>
    </div>
  );
}
