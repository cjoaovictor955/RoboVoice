import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AvatarProfile,
  AudioFilterType,
  EyeStyle,
  Expression,
  MouthStyle,
} from '../types';
import {
  AUDIO_FILTER_OPTIONS,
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

    return () => {
      window.cancelAnimationFrame(focusFrame);
      unlockBodyScroll();
      if (previouslyFocusedElement?.isConnected) {
        previouslyFocusedElement.focus({ preventScroll: true });
      }
    };
  }, [isEditorOpen]);

  useEffect(() => {
    if (!isEditorOpen) return;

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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isEditorOpen]);

  const startCreateNew = () => {
    const newProfile: AvatarProfile = {
      id: `custom-${Date.now()}`,
      name: 'NOVO AVATAR',
      tagline: 'Perfil de sintetizador personalizado',
      eyeStyle: 'cyber_glow',
      mouthStyle: 'cyber_viseme',
      eyeColor: '#06b6d4',
      mouthColor: '#22d3ee',
      chassisColor: '#09090b',
      accentGlow: '#0891b2',
      bgAtmosphere: 'oled_dark',
      lang: 'pt-BR',
      pitch: 1.0,
      rate: 1.0,
      volume: 1.0,
      audioFilter: 'natural',
      defaultExpression: 'neutral',
      pupilTracking: true,
      blinkInterval: 3.5,
    };
    setSaveError('');
    setEditingProfile(newProfile);
    setIsCreatingNew(true);
  };

  const startDuplicate = (profile: AvatarProfile) => {
    const names = new Set(profiles.map(({ name }) => name.trim().toLocaleLowerCase('pt-BR')));
    let number = 1;
    let name: string;
    do {
      const suffix = number === 1 ? ' (Cópia)' : ` (Cópia ${number})`;
      name = truncateUnicode(profile.name, 32 - suffix.length) + suffix;
      number += 1;
    } while (names.has(name.toLocaleLowerCase('pt-BR')));
    const duplicated: AvatarProfile = {
      ...profile,
      id: `custom-${Date.now()}`,
      name,
      isPreset: false,
    };
    setSaveError('');
    setEditingProfile(duplicated);
    setIsCreatingNew(true);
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
      tagline: truncateUnicode(normalizedTagline || 'Perfil de sintetizador personalizado', 100),
    });
    setSaveError('');
    setEditingProfile(null);
    setIsCreatingNew(false);
  };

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
            className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/5 bg-white/5 px-3 py-2.5 text-xs font-mono uppercase tracking-wider text-slate-300 transition-all hover:bg-white/10 hover:text-white sm:flex-none"
            title="Restaurar avatares padrão"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Restaurar</span> Padrões
          </button>
          <button
            id="btn-create-avatar"
            type="button"
            onClick={startCreateNew}
            disabled={atProfileLimit}
            className="rv-profile-create flex min-h-11 flex-[1.25] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold sm:flex-none disabled:opacity-50"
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
          const eyeLabel = EYE_STYLE_OPTIONS.find((option) => option.id === profile.eyeStyle)?.label || profile.eyeStyle;
          const mouthLabel = MOUTH_STYLE_OPTIONS.find((option) => option.id === profile.mouthStyle)?.label || profile.mouthStyle;
          const filterLabel = AUDIO_FILTER_OPTIONS.find((option) => option.id === profile.audioFilter)?.label || profile.audioFilter;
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
                    className="relative flex h-12 w-12 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border"
                    style={{
                      borderColor: profile.eyeColor,
                      background: `radial-gradient(circle at 50% 38%, ${profile.eyeColor}28, ${profile.chassisColor} 66%)`,
                      boxShadow: `0 0 10px ${profile.eyeColor}30`,
                    }}
                    aria-hidden="true"
                  >
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-2.5 rounded-full shadow-[0_0_8px_currentColor]" style={{ color: profile.eyeColor, backgroundColor: profile.eyeColor }} />
                      <div className="h-2 w-2.5 rounded-full shadow-[0_0_8px_currentColor]" style={{ color: profile.eyeColor, backgroundColor: profile.eyeColor }} />
                    </div>
                    <div className="h-1 w-5 rounded-full shadow-[0_0_7px_currentColor]" style={{ color: profile.mouthColor, backgroundColor: profile.mouthColor }} />
                  </div>

                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-white flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="[overflow-wrap:anywhere]">{profile.name}</span>
                      {profile.isPreset && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-slate-400 border border-white/10 uppercase tracking-widest">
                          Preset
                        </span>
                      )}
                    </h3>
                    <p className="text-[11px] text-slate-400 line-clamp-1">{profile.tagline}</p>
                  </div>
                </div>

                {isActive && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 uppercase tracking-widest">
                    ATIVO
                  </span>
                )}
              </div>

              {/* Specs & Configuration Badges */}
              <div className="grid grid-cols-2 gap-2 my-3 text-[11px] font-mono text-slate-400 bg-white/5 p-3 rounded-xl border border-white/5">
                <div className="flex items-center gap-1.5">
                  <Eye className="w-3 h-3 text-cyan-400" />
                  <span className="truncate" title={eyeLabel}>{eyeLabel}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Activity className="w-3 h-3 text-cyan-400" />
                  <span className="truncate" title={mouthLabel}>{mouthLabel}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Sliders className="w-3 h-3 text-cyan-400" />
                  <span>{profile.rate}x / {profile.pitch}p</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-emerald-400" />
                  <span className="truncate" title={filterLabel}>{filterLabel}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-3 border-t border-white/5 [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:inline-flex [&>button]:items-center [&>button]:justify-center">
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
                  onClick={() => {
                    setSaveError('');
                    setEditingProfile({ ...profile });
                    setIsCreatingNew(false);
                  }}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
                  title="Editar Perfil"
                  aria-label={`Editar perfil ${profile.name}`}
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => startDuplicate(profile)}
                  disabled={atProfileLimit}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
                  title="Duplicar Perfil"
                  aria-label={`Duplicar perfil ${profile.name}`}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>

                {!profile.isPreset && (
                  <button
                    type="button"
                    onClick={() => setPendingAction({ kind: 'delete', profileId: profile.id, profileName: profile.name })}
                    className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 cursor-pointer transition-colors"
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
            className="flex max-h-full w-full min-w-0 max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0D0D10] px-4 shadow-2xl sm:px-6"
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
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Form */}
            <form
              id={profileFormId}
              noValidate
              onSubmit={(event) => { event.preventDefault(); handleSave(); }}
              className="custom-scrollbar min-h-0 space-y-4 overflow-y-auto overscroll-contain py-4 px-1 [&_fieldset]:min-w-0 [&_input]:min-w-0 [&_select]:w-full [&_select]:min-w-0 [&_select]:min-h-11 [&_input[type=text]]:min-h-11 [&_input[type=range]]:min-h-6"
            >
              {/* Name & Tagline */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${profileFormId}-name`} className="text-xs font-medium text-slate-300">
                    Nome do Avatar
                  </label>
                  <input
                    ref={nameInputRef}
                    id={`${profileFormId}-name`}
                    type="text"
                    value={editingProfile.name}
                    onChange={(e) => {
                      setSaveError('');
                      setEditingProfile({ ...editingProfile, name: e.target.value });
                    }}
                    maxLength={32}
                    required
                    aria-invalid={Boolean(saveError)}
                    aria-describedby={saveError ? `${profileFormId}-error` : undefined}
                    className="bg-[#0A0A0B] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:border-cyan-500 outline-hidden font-mono"
                    placeholder="Ex: CYBER-X"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${profileFormId}-tagline`} className="text-xs font-medium text-slate-300">Slogan / Descrição</label>
                  <input
                    id={`${profileFormId}-tagline`}
                    type="text"
                    value={editingProfile.tagline}
                    onChange={(e) => setEditingProfile({ ...editingProfile, tagline: e.target.value })}
                    maxLength={100}
                    className="bg-[#0A0A0B] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:border-cyan-500 outline-hidden"
                    placeholder="Ex: IA Tática Neural"
                  />
                </div>
              </div>
              {saveError && <p id={`${profileFormId}-error`} role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{saveError}</p>}

              {/* Eye Style & Mouth Style */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${profileFormId}-eye-style`} className="text-xs font-medium text-slate-300">Estilo dos Olhos</label>
                  <select
                    id={`${profileFormId}-eye-style`}
                    aria-describedby={`${profileFormId}-eye-help`}
                    value={editingProfile.eyeStyle}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, eyeStyle: e.target.value as EyeStyle })
                    }
                    className="bg-[#0A0A0B] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:border-cyan-500 outline-hidden cursor-pointer"
                  >
                    {EYE_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-[#0D0D10] text-slate-300">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p id={`${profileFormId}-eye-help`} className="text-xs text-slate-400">
                    {EYE_STYLE_OPTIONS.find((option) => option.id === editingProfile.eyeStyle)?.desc}
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${profileFormId}-mouth-style`} className="text-xs font-medium text-slate-300">Estilo da Boca</label>
                  <select
                    id={`${profileFormId}-mouth-style`}
                    aria-describedby={`${profileFormId}-mouth-help`}
                    value={editingProfile.mouthStyle}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, mouthStyle: e.target.value as MouthStyle })
                    }
                    className="bg-[#0A0A0B] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:border-cyan-500 outline-hidden cursor-pointer"
                  >
                    {MOUTH_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id} className="bg-[#0D0D10] text-slate-300">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p id={`${profileFormId}-mouth-help`} className="text-xs text-slate-400">
                    {MOUTH_STYLE_OPTIONS.find((option) => option.id === editingProfile.mouthStyle)?.desc}
                  </p>
                </div>
              </div>

              {/* Color Customizer */}
              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/5 bg-white/5 p-3 sm:grid-cols-3 [&_button]:size-7 [&_button[aria-pressed=true]]:ring-2 [&_button[aria-pressed=true]]:ring-white [&_button[aria-pressed=true]]:ring-offset-1 [&_button[aria-pressed=true]]:ring-offset-black [&_input]:size-8">
                {/* Eye Color */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor={`${profileFormId}-eye-color`} className="text-xs font-medium text-slate-300">Cor dos Olhos</label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-slate-400">{editingProfile.eyeColor}</span>
                      <input
                        id={`${profileFormId}-eye-color`}
                        type="color"
                        value={editingProfile.eyeColor}
                        onChange={(e) =>
                          setEditingProfile({
                            ...editingProfile,
                            eyeColor: e.target.value,
                            accentGlow: e.target.value,
                          })
                        }
                        className="w-6 h-6 rounded-md border-0 bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() =>
                          setEditingProfile({
                            ...editingProfile,
                            eyeColor: color,
                            accentGlow: color,
                          })
                        }
                        className="w-6 h-6 rounded-md border border-white/10 transition-transform hover:scale-110 cursor-pointer"
                        style={{ backgroundColor: color }}
                        aria-label={`Usar ${color} nos olhos`}
                        aria-pressed={editingProfile.eyeColor.toLowerCase() === color.toLowerCase()}
                      />
                    ))}
                  </div>
                </div>

                {/* Mouth Color */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor={`${profileFormId}-mouth-color`} className="text-xs font-medium text-slate-300">Cor da Boca / Visema</label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-slate-400">{editingProfile.mouthColor}</span>
                      <input
                        id={`${profileFormId}-mouth-color`}
                        type="color"
                        value={editingProfile.mouthColor}
                        onChange={(e) =>
                          setEditingProfile({ ...editingProfile, mouthColor: e.target.value })
                        }
                        className="w-6 h-6 rounded-md border-0 bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setEditingProfile({ ...editingProfile, mouthColor: color })}
                        className="w-6 h-6 rounded-md border border-white/10 transition-transform hover:scale-110 cursor-pointer"
                        style={{ backgroundColor: color }}
                        aria-label={`Usar ${color} na boca`}
                        aria-pressed={editingProfile.mouthColor.toLowerCase() === color.toLowerCase()}
                      />
                    ))}
                  </div>
                </div>

                {/* Chassis Color */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor={`${profileFormId}-chassis-color`} className="text-xs font-medium text-slate-300">Cor da Carcaça</label>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-slate-400">{editingProfile.chassisColor}</span>
                      <input
                        id={`${profileFormId}-chassis-color`}
                        type="color"
                        value={editingProfile.chassisColor}
                        onChange={(e) => setEditingProfile({ ...editingProfile, chassisColor: e.target.value })}
                        className="h-6 w-6 cursor-pointer rounded-md border-0 bg-transparent"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {['#09090b', '#0f172a', '#172033', '#1c1917', '#022c22', '#1e1b4b'].map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setEditingProfile({ ...editingProfile, chassisColor: color })}
                        className="h-6 w-6 cursor-pointer rounded-md border border-white/10 transition-transform hover:scale-110"
                        style={{ backgroundColor: color }}
                        aria-label={`Usar ${color} na carcaça`}
                        aria-pressed={editingProfile.chassisColor.toLowerCase() === color.toLowerCase()}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Speech & Audio Parameters Tuning */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-white/5 rounded-2xl border border-white/5">
                {/* Rate */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor={`${profileFormId}-rate`} className="text-slate-300">Velocidade Padrão</label>
                    <span className="font-mono text-cyan-400 font-bold">{editingProfile.rate}x</span>
                  </div>
                  <input
                    id={`${profileFormId}-rate`}
                    type="range"
                    min="0.5"
                    max="2.0"
                    step="0.05"
                    value={editingProfile.rate}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, rate: parseFloat(e.target.value) })
                    }
                    className="w-full accent-cyan-400 bg-white/10 h-1.5 rounded-full cursor-pointer"
                  />
                </div>

                {/* Pitch */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor={`${profileFormId}-pitch`} className="text-slate-300">Entonação Padrão (Pitch)</label>
                    <span className="font-mono text-cyan-400 font-bold">{editingProfile.pitch}</span>
                  </div>
                  <input
                    id={`${profileFormId}-pitch`}
                    type="range"
                    min="0.5"
                    max="2.0"
                    step="0.05"
                    value={editingProfile.pitch}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, pitch: parseFloat(e.target.value) })
                    }
                    className="w-full accent-cyan-400 bg-white/10 h-1.5 rounded-full cursor-pointer"
                  />
                </div>

                {/* Volume */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor={`${profileFormId}-volume`} className="text-slate-300">Volume Padrão</label>
                    <span className="font-mono font-bold text-cyan-400">{Math.round(editingProfile.volume * 100)}%</span>
                  </div>
                  <input
                    id={`${profileFormId}-volume`}
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={editingProfile.volume}
                    onChange={(e) => setEditingProfile({ ...editingProfile, volume: parseFloat(e.target.value) })}
                    className="h-1.5 w-full cursor-pointer rounded-full bg-white/10 accent-cyan-400"
                  />
                </div>

                {/* Audio filter */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${profileFormId}-audio-filter`} className="text-xs text-slate-300">Efeito de Áudio Padrão</label>
                  <select
                    id={`${profileFormId}-audio-filter`}
                    value={editingProfile.audioFilter}
                    onChange={(e) => setEditingProfile({ ...editingProfile, audioFilter: e.target.value as AudioFilterType })}
                    className="cursor-pointer rounded-xl border border-white/10 bg-[#0A0A0B] px-3 py-2 text-xs text-white outline-hidden focus:border-cyan-500"
                  >
                    {AUDIO_FILTER_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </div>

                {/* Default expression */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${profileFormId}-expression`} className="text-xs text-slate-300">Expressão em Repouso</label>
                  <select
                    id={`${profileFormId}-expression`}
                    value={editingProfile.defaultExpression}
                    onChange={(e) => setEditingProfile({ ...editingProfile, defaultExpression: e.target.value as Expression })}
                    className="cursor-pointer rounded-xl border border-white/10 bg-[#0A0A0B] px-3 py-2 text-xs text-white outline-hidden focus:border-cyan-500"
                  >
                    {EXPRESSION_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </div>

                {/* Blink Interval */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor={`${profileFormId}-blink`} className="text-slate-300">Intervalo de Piscada</label>
                    <span className="font-mono text-emerald-400 font-bold">{editingProfile.blinkInterval}s</span>
                  </div>
                  <input
                    id={`${profileFormId}-blink`}
                    type="range"
                    min="1.5"
                    max="8.0"
                    step="0.5"
                    value={editingProfile.blinkInterval}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, blinkInterval: parseFloat(e.target.value) })
                    }
                    className="w-full accent-emerald-400 bg-white/10 h-1.5 rounded-full cursor-pointer"
                  />
                </div>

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
                      onClick={() =>
                        setEditingProfile({
                          ...editingProfile,
                          bgAtmosphere: atm.id,
                        })
                      }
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
                className="min-h-11 flex-1 px-2 sm:flex-none sm:px-5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-semibold cursor-pointer border border-white/5"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form={profileFormId}
                className="flex min-h-11 flex-[1.4] items-center justify-center gap-2 px-2 sm:flex-none sm:px-6 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-sm font-bold shadow-[0_0_20px_rgba(6,182,212,0.3)] cursor-pointer"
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
