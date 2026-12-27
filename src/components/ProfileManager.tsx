import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AvatarProfile, Expression } from '../types';
import {
  AUDIO_FILTER_OPTIONS,
  NEW_AVATAR,
  EYE_STYLE_OPTIONS,
  MOUTH_STYLE_OPTIONS,
} from '../utils/presets';
import {
  Plus,
  Edit2,
  Trash2,
  Copy,
  Check,
  X,
  Sparkles,
  Sliders,
  Palette,
  Eye,
  Activity,
  RotateCcw,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { WorkspaceHeading } from './WorkspaceHeading';
import { lockBodyScroll } from '../utils/modalAccessibility';
import { truncateUnicode } from '../utils/unicodeText';

interface ProfileManagerProps {
  profiles: AvatarProfile[];
  activeProfileId: string;
  onSelectProfile: (profile: AvatarProfile) => void;
  onSaveProfile: (profile: AvatarProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onResetPresets: () => void;
}

const COLOR_PRESETS = [
  '#06b6d4', // Cyan
  '#3b82f6', // Blue
  '#8b5cf6', // Violet
  '#ec4899', // Pink
  '#ef4444', // Red
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#14b8a6', // Teal
  '#ffffff', // Pure White
];

const COLOR_FIELDS = [
  { key: 'eyeColor', id: 'eye', label: 'Cor dos Olhos', target: 'nos olhos', palette: COLOR_PRESETS },
  { key: 'mouthColor', id: 'mouth', label: 'Cor da Boca / Visema', target: 'na boca', palette: COLOR_PRESETS },
  { key: 'chassisColor', id: 'chassis', label: 'Cor da Carcaça', target: 'na carcaça',
    palette: ['#09090b', '#0f172a', '#172033', '#1c1917', '#022c22', '#1e1b4b'] },
] as const;

const SPEECH_FIELDS = [
  { key: 'rate', label: 'Velocidade Padrão', min: 0.5, max: 2, suffix: 'x' },
  { key: 'pitch', label: 'Entonação Padrão (Pitch)', min: 0.5, max: 2, suffix: '' },
  { key: 'volume', label: 'Volume Padrão', min: 0, max: 1, suffix: '%' },
] as const;
const BLINK_FIELD = { key: 'blinkInterval', label: 'Intervalo de Piscada', min: 1.5, max: 8, suffix: 's' } as const;

const EXPRESSION_OPTIONS: Array<{ id: Expression; label: string }> = [
  { id: 'neutral', label: 'Neutra' },
  { id: 'happy', label: 'Alegre' },
  { id: 'focused', label: 'Focada' },
  { id: 'thinking', label: 'Pensativa' },
  { id: 'surprised', label: 'Surpresa' },
  { id: 'sleepy', label: 'Standby' },
  { id: 'glitch', label: 'Glitch / Cyber' },
];

type PendingProfileAction =
  | { kind: 'delete'; profileId: string; profileName: string }
  | { kind: 'reset' }
  | null;

export const ProfileManager: React.FC<ProfileManagerProps> = ({
  profiles,
  activeProfileId,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
  onResetPresets,
}) => {
  const [editingProfile, setEditingProfile] = useState<AvatarProfile | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingProfileAction>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const modalTitleId = useId();
  const modalDescriptionId = useId();
  const profileFormId = useId();
  const isEditorOpen = editingProfile !== null;
  // App restores at most 50 entries. Do not let a newly created profile disappear on reload.
  const atProfileLimit = profiles.length >= 50;

  useEffect(() => {
    if (!isEditorOpen) return;

    const previouslyFocusedElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlockBodyScroll = lockBodyScroll();
    const focusFrame = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        setEditingProfile(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(
        modalRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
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

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      window.cancelAnimationFrame(focusFrame);
      unlockBodyScroll();
      if (previouslyFocusedElement?.isConnected) previouslyFocusedElement.focus({ preventScroll: true });
    };
  }, [isEditorOpen]);

  function edit(profile: AvatarProfile | typeof NEW_AVATAR) {
    const create = !('id' in profile);
    setSaveError('');
    setEditingProfile(create ? { ...profile, id: `custom-${Date.now()}` } : { ...profile });
    setIsCreatingNew(create);
  }

  const startDuplicate = (profile: AvatarProfile) => {
    const names = new Set(profiles.map(({ name }) => name.trim().toLocaleLowerCase('pt-BR')));
    let number = 1;
    let name: string;
    do {
      const suffix = number === 1 ? ' (Cópia)' : ` (Cópia ${number})`;
      name = truncateUnicode(profile.name, 32 - suffix.length) + suffix;
      number += 1;
    } while (names.has(name.toLocaleLowerCase('pt-BR')));
    const { id: _originalId, ...copy } = profile;
    edit({ ...copy, name, isPreset: false });
  };

  const handleSave = () => {
    if (!editingProfile) return;
    const normalizedName = truncateUnicode(editingProfile.name, 32);
    const normalizedTagline = editingProfile.tagline.trim();
    if (!normalizedName) {
      setSaveError('Informe um nome para o avatar.');
      nameInputRef.current?.focus();
      return;
    }
    const duplicateName = profiles.some((profile) => (
      profile.id !== editingProfile.id
      && profile.name.trim().toLocaleLowerCase('pt-BR') === normalizedName.toLocaleLowerCase('pt-BR')
    ));
    if (duplicateName) {
      setSaveError('Já existe um perfil com esse nome. Escolha outro nome.');
      nameInputRef.current?.focus();
      return;
    }
    onSaveProfile({
      ...editingProfile,
      name: normalizedName,
      tagline: truncateUnicode(normalizedTagline || NEW_AVATAR.tagline, 100),
    });
    setSaveError('');
    setEditingProfile(null);
    setIsCreatingNew(false);
  };

  function selectField<K extends 'eyeStyle' | 'mouthStyle' | 'audioFilter' | 'defaultExpression'>(
    key: K, field: string, label: string,
    options: ReadonlyArray<{ id: AvatarProfile[K]; label: string; desc?: string }>,
    help?: string,
  ) {
    if (!editingProfile) return null;
    const id = `${profileFormId}-${field}`;
    const description = help && `${profileFormId}-${help}-help`;
    const value = editingProfile[key];
    return (
      <div className="rv-profile-field">
        <label htmlFor={id} className={help ? 'font-medium' : undefined}>{label}</label>
        <select id={id} aria-describedby={description} value={value}
          className={help ? 'rv-style-select' : undefined}
          onChange={({ target }) => {
            const choice = options.find(option => option.id === target.value);
            if (choice) setEditingProfile({ ...editingProfile, [key]: choice.id });
          }}>
          {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
        {description && <p id={description} className="text-xs text-slate-400">
          {options.find(option => option.id === value)?.desc}
        </p>}
      </div>
    );
  }

  function slider({ key, label, min, max, suffix }: typeof SPEECH_FIELDS[number] | typeof BLINK_FIELD) {
    if (!editingProfile) return null;
    const blink = key === 'blinkInterval';
    const id = profileFormId + '-' + (blink ? 'blink' : key);
    const value = editingProfile[key];
    return (
      <div key={key} className="rv-profile-field">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor={id} className="text-slate-300">{label}</label>
          <span className={`font-mono font-bold ${blink ? 'text-emerald-400' : 'text-cyan-400'}`}>
            {key === 'volume' ? Math.round(value * 100) : value}{suffix}
          </span>
        </div>
        <input id={id} type="range" min={min} max={max} step={blink ? 0.5 : 0.05} value={value}
          onChange={e => setEditingProfile({ ...editingProfile, [key]: e.target.valueAsNumber })}
          className={blink ? 'accent-emerald-400' : 'accent-cyan-400'} />
      </div>
    );
  }

  return (
    <div className="rv-panel flex w-full min-w-0 flex-col gap-6 p-4 sm:p-7">
      <div className="rv-workspace-divider flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <WorkspaceHeading
          section="profiles"
          title="Perfis de voz e avatar"
          description="Salve a aparência, as expressões e os ajustes de voz dos seus avatares."
        />

        <div className="flex w-full shrink-0 items-center gap-2.5 md:w-auto">
          <button
            type="button"
            onClick={() => setPendingAction({ kind: 'reset' })}
            className="rv-profile-reset"
            title="Restaurar avatares padrão"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Restaurar</span> Padrões
          </button>
          <button
            id="btn-create-avatar"
            type="button"
            onClick={() => edit(NEW_AVATAR)}
            disabled={atProfileLimit}
            className="rv-profile-create rv-profile-new"
          >
            <Plus className="w-4 h-4" />
            Novo avatar
          </button>
        </div>
      </div>

      {atProfileLimit && (
        <p role="status" className="text-sm text-amber-200">
          Limite de 50 perfis atingido. Edite um perfil existente ou exclua um personalizado antes de criar outro.
        </p>
      )}

      {/* Profiles Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {profiles.map((profile) => {
          const isActive = profile.id === activeProfileId;
          const specs = [
            { Icon: Eye, id: profile.eyeStyle, options: EYE_STYLE_OPTIONS },
            { Icon: Activity, id: profile.mouthStyle, options: MOUTH_STYLE_OPTIONS },
            { Icon: Sliders, id: `${profile.rate}x / ${profile.pitch}p`, options: null },
            { Icon: Sparkles, id: profile.audioFilter, options: AUDIO_FILTER_OPTIONS },
          ];
          return (
            <div
              key={profile.id}
              data-rv-card="profile"
              className={`relative flex min-w-0 flex-col justify-between p-4 sm:p-5 rounded-2xl border transition-all duration-200 ${
                isActive
                  ? 'bg-[#0A0A0B] border-cyan-500/80 shadow-[0_0_20px_rgba(6,182,212,0.15)] ring-1 ring-cyan-500/40'
                  : 'bg-[#0A0A0B] border-white/5 hover:border-white/15 hover:bg-[#0F0F12]'
              }`}
            >
              {/* Top Profile Header */}
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex min-w-0 items-center gap-3">
                  {/* Miniatura do avatar com as cores reais do perfil. */}
                  <div
                    className="rv-profile-mini"
                    style={{
                      borderColor: profile.eyeColor,
                      background: `radial-gradient(circle at 50% 38%, ${profile.eyeColor}28, ${profile.chassisColor} 66%)`,
                      boxShadow: `0 0 10px ${profile.eyeColor}30`,
                    }}
                    aria-hidden="true"
                  >
                    <div className="flex items-center gap-2">
                      {['left', 'right'].map(side => (
                        <div key={side} className="rv-mini-eye" style={{ color: profile.eyeColor, backgroundColor: profile.eyeColor }} />
                      ))}
                    </div>
                    <div className="h-1 w-5 rounded-full shadow-[0_0_7px_currentColor]" style={{ color: profile.mouthColor, backgroundColor: profile.mouthColor }} />
                  </div>

                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-white flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="[overflow-wrap:anywhere]">{profile.name}</span>
                      {profile.isPreset && (
                        <span className="rv-preset-badge">
                          Preset
                        </span>
                      )}
                    </h3>
                    <p className="text-[11px] text-slate-400 line-clamp-1">{profile.tagline}</p>
                  </div>
                </div>

                {isActive && (
                  <span className="rv-active-badge">
                    ATIVO
                  </span>
                )}
              </div>

              {/* Specs & Configuration Badges */}
              <div className="rv-profile-specs">
                {specs.map(({ Icon, id, options }) => {
                  const label = options?.find(option => option.id === id)?.label || id;
                  return (
                    <div key={id} className="flex items-center gap-1.5">
                      <Icon className={`w-3 h-3 ${Icon === Sparkles ? 'text-emerald-400' : 'text-cyan-400'}`} />
                      <span className={options ? 'truncate' : undefined} title={options ? label : undefined}>{label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Action Buttons */}
              <div className="rv-profile-actions">
                <button
                  type="button"
                  onClick={() => onSelectProfile(profile)}
                  aria-pressed={isActive}
                  className={`flex-1 py-2 px-1 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                    isActive
                      ? 'bg-cyan-500 text-black shadow-[0_0_15px_rgba(6,182,212,0.3)]'
                      : 'bg-white/5 hover:bg-white/10 text-white border border-white/10'
                  }`}
                >
                  {isActive ? 'Avatar Ativo' : 'Selecionar'}
                </button>

                <button
                  type="button"
                  onClick={() => edit(profile)}
                  className="rv-profile-action"
                  title="Editar Perfil"
                  aria-label={`Editar perfil ${profile.name}`}
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => startDuplicate(profile)}
                  disabled={atProfileLimit}
                  className="rv-profile-action disabled:opacity-50"
                  title="Duplicar Perfil"
                  aria-label={`Duplicar perfil ${profile.name}`}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>

                {!profile.isPreset && (
                  <button
                    type="button"
                    onClick={() => setPendingAction({ kind: 'delete', profileId: profile.id, profileName: profile.name })}
                    className="rv-profile-delete"
                    title="Excluir Perfil"
                    aria-label={`Excluir perfil ${profile.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Profile Edit / Creation Modal */}
      {editingProfile && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 p-2 sm:p-4">
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            aria-describedby={modalDescriptionId}
            className="rv-profile-dialog"
          >
            {/* Modal Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <Palette className="h-5 w-5 shrink-0 text-cyan-400" />
                <h3 id={modalTitleId} className="truncate text-base font-bold text-white">
                  {isCreatingNew ? 'Novo perfil de avatar' : `Editar: ${editingProfile.name}`}
                </h3>
                <p id={modalDescriptionId} className="sr-only">
                  Personalize o visual e os parâmetros de voz do perfil antes de salvar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                aria-label="Fechar editor de perfil"
                className="rv-profile-close"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Form */}
            <form
              id={profileFormId}
              noValidate
              onSubmit={(event) => { event.preventDefault(); handleSave(); }}
              className="rv-profile-form custom-scrollbar"
            >
              <div className="rv-profile-pair">
                {(['name', 'tagline'] as const).map(key => {
                  const name = key === 'name';
                  const id = `${profileFormId}-${key}`;
                  return (
                    <div key={key} className="rv-profile-field">
                      <label htmlFor={id} className="font-medium">{name ? 'Nome do Avatar' : 'Slogan / Descrição'}</label>
                      <input ref={name ? nameInputRef : undefined} id={id} type="text" value={editingProfile[key]}
                        onChange={e => {
                          if (name) setSaveError('');
                          setEditingProfile({ ...editingProfile, [key]: e.target.value });
                        }}
                        maxLength={name ? 32 : 100} required={name}
                        aria-invalid={name ? Boolean(saveError) : undefined}
                        aria-describedby={name && saveError ? `${profileFormId}-error` : undefined}
                        className={name ? 'font-mono' : undefined}
                        placeholder={name ? 'Ex: CYBER-X' : 'Ex: IA Tática Neural'} />
                    </div>
                  );
                })}
              </div>
              {saveError && <p id={`${profileFormId}-error`} role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{saveError}</p>}

              <div className="rv-profile-pair">
                {selectField('eyeStyle', 'eye-style', 'Estilo dos Olhos', EYE_STYLE_OPTIONS, 'eye')}
                {selectField('mouthStyle', 'mouth-style', 'Estilo da Boca', MOUTH_STYLE_OPTIONS, 'mouth')}
              </div>

              {/* Color Customizer */}
              <div className="rv-profile-colors">
                {COLOR_FIELDS.map(({ key, id, label, target, palette }) => {
                  const value = editingProfile[key];
                  const inputId = profileFormId + '-' + id + '-color';
                  function applyColor(color: string) {
                    setEditingProfile(previous => previous && (key === 'eyeColor'
                      ? { ...previous, eyeColor: color, accentGlow: color }
                      : { ...previous, [key]: color }));
                  }
                  return (
                    <div key={key} className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <label htmlFor={inputId} className="text-xs font-medium text-slate-300">{label}</label>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono text-slate-400">{value}</span>
                          <input id={inputId} type="color" value={value} onChange={e => applyColor(e.target.value)} />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {palette.map(color => (
                          <button key={color} type="button" onClick={() => applyColor(color)}
                            style={{ backgroundColor: color }} aria-label={'Usar ' + color + ' ' + target}
                            aria-pressed={value.toLowerCase() === color.toLowerCase()} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Speech & Audio Parameters Tuning */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-white/5 rounded-2xl border border-white/5">
                {SPEECH_FIELDS.map(slider)}
                {selectField('audioFilter', 'audio-filter', 'Efeito de Áudio Padrão', AUDIO_FILTER_OPTIONS)}
                {selectField('defaultExpression', 'expression', 'Expressão em Repouso', EXPRESSION_OPTIONS)}
                {slider(BLINK_FIELD)}

                {/* Pupil tracking toggle */}
                <div className="flex items-center justify-between text-xs pt-4">
                  <label htmlFor={`${profileFormId}-tracking`} className="text-slate-300">Rastrear Ponteiro com os Olhos</label>
                  <input
                    id={`${profileFormId}-tracking`}
                    type="checkbox"
                    checked={editingProfile.pupilTracking}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, pupilTracking: e.target.checked })
                    }
                    className="w-4 h-4 rounded-sm accent-cyan-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Atmosphere Background Theme */}
              <fieldset className="flex flex-col gap-2">
                <legend className="text-xs font-medium text-slate-300">Atmosfera de Fundo da Carcaça</legend>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {([
                    { id: 'oled_dark', label: 'OLED Preto' },
                    { id: 'grid_cyber', label: 'Grid Cyberpunk' },
                    { id: 'hologram', label: 'Holograma Neon' },
                    { id: 'blueprint', label: 'Matriz Emerald' },
                  ] satisfies Array<{ id: AvatarProfile['bgAtmosphere']; label: string }>).map((atm) => (
                    <button
                      key={atm.id}
                      type="button"
                      onClick={() => setEditingProfile({ ...editingProfile, bgAtmosphere: atm.id })}
                      className={`p-2.5 rounded-xl border text-center font-mono cursor-pointer transition-all ${
                        editingProfile.bgAtmosphere === atm.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-[#0A0A0B] border-white/10 text-slate-400 hover:text-white'
                      }`}
                      aria-pressed={editingProfile.bgAtmosphere === atm.id}
                    >
                      {atm.label}
                    </button>
                  ))}
                </div>
              </fieldset>
            </form>

            {/* Modal Actions */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-white/10 py-3">
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                className="rv-profile-cancel"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form={profileFormId}
                className="rv-profile-save"
              >
                <Check className="w-4 h-4" />
                Salvar Perfil
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.kind === 'reset' ? 'Restaurar todos os perfis?' : 'Excluir este perfil?'}
        description={pendingAction?.kind === 'reset'
          ? 'Os perfis personalizados e todas as alterações nos presets serão removidos deste navegador. Os seis perfis padrão serão restaurados.'
          : `O perfil ${pendingAction?.kind === 'delete' ? pendingAction.profileName : ''} será removido permanentemente deste navegador.`}
        confirmLabel={pendingAction?.kind === 'reset' ? 'Restaurar padrões' : 'Excluir perfil'}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          if (pendingAction?.kind === 'reset') onResetPresets();
          else if (pendingAction?.kind === 'delete') onDeleteProfile(pendingAction.profileId);
          setPendingAction(null);
        }}
      />
    </div>
  );
};
