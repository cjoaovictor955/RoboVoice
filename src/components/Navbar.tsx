import { memo, useContext } from 'react';
import { Economy } from '../utils/economy';
import type { MouseEvent } from 'react';
import { ChevronDown, Download, LoaderCircle, Volume2, VolumeX } from 'lucide-react';
import type { AppTab, AvatarProfile } from '../types';
import { AppUpdates } from './AppUpdates';
import { RoboVoiceMark } from './RoboVoiceMark';
import { ShareSite } from './ShareSite';
import { WORKSPACES } from './WorkspaceHeading';

interface NavbarProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  profiles: AvatarProfile[];
  activeProfile: AvatarProfile;
  onSelectProfile: (profile: AvatarProfile) => void;
  soundEffectsEnabled: boolean;
  setSoundEffectsEnabled: (enabled: boolean) => void;
  historyCount: number;
  onDownloadProject: () => void;
  isDownloadingProject: boolean;
  projectDownloadHref: string | null;
  liveUpdates: boolean;
}

const tabs = Object.keys(WORKSPACES) as AppTab[];

export const Navbar = memo(function Navbar({
  activeTab,
  setActiveTab,
  profiles,
  activeProfile,
  onSelectProfile,
  soundEffectsEnabled,
  setSoundEffectsEnabled,
  historyCount,
  onDownloadProject,
  isDownloadingProject,
  projectDownloadHref,
  liveUpdates,
}: NavbarProps) {
  const compact = useContext(Economy);
  const soundToggleLabel = soundEffectsEnabled
    ? 'Desativar efeitos sonoros'
    : 'Ativar efeitos sonoros';
  const downloadLabel = isDownloadingProject ? 'Preparando ZIP' : 'Baixar ZIP';

  function handleProjectDownloadClick(event: MouseEvent<HTMLAnchorElement>) {
    if (isDownloadingProject || !projectDownloadHref) event.preventDefault();
    if (!isDownloadingProject) onDownloadProject();
  }

  return (
    <header className="rv-shell-header sticky top-0 z-40">
      <div className="rv-shell-grid mx-auto max-w-[1500px]">
        <div className="rv-brand min-w-0" title={`RoboVoice Studio · versão ${__ROBOVOICE_VERSION__}`}>
          <RoboVoiceMark className="rv-brand-mark" />
          <div className="min-w-0">
            <span className="rv-brand-name">Robo<span>Voice</span></span>
            <span className="rv-brand-edition">Experimental</span>
          </div>
        </div>

        <nav aria-label="Navegação principal" className="rv-shell-nav">
          {tabs.map((tab) => {
            const { label, Icon } = WORKSPACES[tab];
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                aria-current={activeTab === tab ? 'page' : undefined}
                className="rv-nav-item"
                data-workspace={tab}
              >
                {!compact && <Icon className="rv-nav-icon" size={17} strokeWidth={1.8} aria-hidden="true" />}
                <span>{label}</span>
                {tab === 'history' && historyCount > 0 && (
                  <span className="rv-nav-count" aria-hidden="true">{historyCount > 99 ? '99+' : historyCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="rv-shell-tools">
          <div className="rv-profile-picker hidden md:grid">
            <span className="rv-profile-dot" style={{ backgroundColor: activeProfile.eyeColor || '#7dd3fc' }} aria-hidden="true" />
            <select
              aria-label="Avatar ativo"
              title="Avatar ativo"
              value={activeProfile.id}
              onChange={(event) => {
                const profile = profiles.find(({ id }) => id === event.target.value);
                if (profile) onSelectProfile(profile);
              }}
            >
              {profiles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </div>
          {liveUpdates && <AppUpdates />}
          <ShareSite />
          <a
            href={projectDownloadHref ?? '#'}
            download
            onClick={handleProjectDownloadClick}
            aria-disabled={isDownloadingProject}
            className="rv-tool-button rv-tool-download"
            aria-label={downloadLabel}
            title={downloadLabel}
          >
            {isDownloadingProject ? <LoaderCircle size={17} className="animate-spin" aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
            <span className="rv-tool-label">{downloadLabel}</span>
          </a>
          <button
            type="button"
            onClick={() => setSoundEffectsEnabled(!soundEffectsEnabled)}
            className="rv-tool-button"
            title={soundToggleLabel}
            aria-label={soundToggleLabel}
            aria-pressed={soundEffectsEnabled}
          >
            {soundEffectsEnabled ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
});
