/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Modified for RoboVoice Studio 4.0.0.
 */

import { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import {
  AvatarProfile,
  AudioFilterType,
  Expression,
  SpeechHistoryItem,
  VisemeMorphTarget,
  VisemeType,
  TTSEngineType,
  AppTab,
} from './types';
import { PRESET_AVATARS, SAMPLE_TEXTS } from './utils/presets';
import { VISEME_TARGETS, advanceVisemes } from './utils/phonemeEngine';
import { InterruptedVoiceError, playSpeechAudio, playSystemVoice } from './utils/speechPlayback';
import {
  playRobotBeep,
  generateRoboticAudioBuffer,
  audioBufferToMp3Blob,
  audioBufferToWavBlob,
  audioBlobToBuffer,
  applyAudioFilter,
} from './utils/audioExporter';
import {
  getGroqVoicesForModel,
  synthesizeGroqAudio,
  synthesizeOpenAIAudio,
  synthesizeElevenLabsAudio,
  synthesizeAzureAudio,
  AZURE_DEFAULT_REGION,
  AZURE_DEFAULT_VOICE,
} from './utils/ttsService';
import { getServerCapabilities } from './utils/serverCapabilities';
import type { ServerCapabilities } from './utils/serverCapabilities';
import { AIAudioController } from './utils/aiAudioPlayer';
import { listPortugueseVoices } from './utils/browserSpeech';
import {
  canSaveProjectToLocalDownloads,
  createProjectDownloadRequest,
  monitorProjectDownload,
  PROJECT_DOWNLOAD_PATH,
  saveProjectToLocalDownloads,
} from './utils/projectDownload';
import type { ProjectDownloadStage } from './utils/projectDownload';
import { RELEASE_FILES } from './utils/siteLinks';
import {
  createDefaultConversationAppearance,
  CONVERSATION_APPEARANCE_STORAGE_KEY,
  loadConversationAppearance,
  sanitizeConversationAppearance,
  saveConversationAppearance,
} from './utils/conversationAppearance';
import type { ConversationAppearance } from './utils/conversationAppearance';
import { downloadCameraPhoto } from './utils/cameraCapture';
import type { CapturedCameraPhoto, ConversationToolActivity } from './utils/cameraCapture';
import {
  createGroqCredential,
  GroqCredential,
  GroqCredentialAttemptState,
  GROQ_MAX_SAVED_CREDENTIALS,
  loadGroqCredentialVault,
  normalizeGroqApiKey,
  orderGroqCredentials,
  saveGroqCredentialVault,
  validateGroqApiKey,
} from './utils/groqCredentials';
import {
  clearHistoryAudio,
  deleteHistoryAudio,
  loadHistoryAudio,
  saveHistoryAudio,
} from './utils/historyAudioStore';
import { ConversationFace } from './components/ConversationFace';
import { Economy, POWER_KEY, economyEnabled, loadPower, type PowerChoice } from './utils/economy';
import { DeviceModeBanner } from './components/DeviceModeBanner';
import { Navbar } from './components/Navbar';
import { isDesktopApp, isGitHubPages, isPortableFileRuntime } from './utils/runtimeMode';
import type { ConversationStage } from './components/VoiceChat';

const AudioExportModal = lazy(() =>
  import('./components/AudioExportModal').then((module) => ({ default: module.AudioExportModal }))
);

const loadChat = () => import('./components/VoiceChat').then(({ VoiceChat }) => ({ default: VoiceChat }));
const loadStudio = () => import('./components/SpeechStudio').then(({ SpeechStudio }) => ({ default: SpeechStudio }));
const VoiceChat = lazy(loadChat);
const SpeechStudio = lazy(loadStudio);

// Fetch the first tab while React prepares the shell. Avoid preloading other tabs in presentation mode.
if (typeof window !== 'undefined') {
  const presentation = new URLSearchParams(window.location.search).get('robo') === '1';
  const chat = presentation || window.matchMedia('(pointer: coarse)').matches;
  void (chat ? loadChat() : loadStudio()).catch(() => undefined);
  if (chat && !presentation && 'requestIdleCallback' in window) {
    window.setTimeout(() => window.requestIdleCallback(() => {
      if (navigator.onLine && !document.hidden) void loadStudio().catch(() => undefined);
    }), 900);
  }
}

const ProfileManager = lazy(() =>
  import('./components/ProfileManager').then((module) => ({ default: module.ProfileManager }))
);

const SpeechHistory = lazy(() =>
  import('./components/SpeechHistory').then((module) => ({ default: module.SpeechHistory }))
);

const RobotFace = lazy(() =>
  import('./components/RobotFace').then((module) => ({ default: module.RobotFace }))
);

const PhonemeLab = lazy(() =>
  import('./components/PhonemeLab').then((module) => ({ default: module.PhonemeLab }))
);

function loadSessionSecret(key: string): string {
  try {
    const savedForSession = sessionStorage.getItem(key);
    const legacyValue = localStorage.getItem(key);
    if (legacyValue !== null) localStorage.removeItem(key);
    if (savedForSession !== null) return savedForSession;
    if (legacyValue) {
      sessionStorage.setItem(key, legacyValue);
      return legacyValue;
    }
  } catch (error) {
    console.warn('Não foi possível acessar o armazenamento seguro da sessão.', error);
  }
  return '';
}

function storeSessionSecret(key: string, value: string): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  } catch (error) {
    console.warn('Não foi possível salvar a chave apenas nesta sessão.', error);
  }
}

function loadInitialGroqVault(): { credentials: GroqCredential[]; activeId: string } {
  try {
    const savedVault = loadGroqCredentialVault(sessionStorage);
    if (savedVault.credentials.length > 0) return savedVault;

    const legacyKey = loadSessionSecret('robovoice_groq_key');
    if (legacyKey && validateGroqApiKey(legacyKey) === null) {
      const migrated = createGroqCredential(
        legacyKey,
        'Chave principal',
        0,
        () => `groq-${Date.now().toString(36)}`,
      );
      storeSessionSecret('robovoice_groq_key', '');
      return { credentials: [migrated], activeId: migrated.id };
    }
  } catch (error) {
    console.warn('Não foi possível restaurar o cofre de chaves do Groq.', error);
  }
  return { credentials: [], activeId: '' };
}

function loadInitialConversationAppearance(): ConversationAppearance {
  try {
    return loadConversationAppearance(localStorage);
  } catch {
    return createDefaultConversationAppearance();
  }
}

const PROFILE_EYE_STYLES = new Set(['cyber_glow', 'segmented_led', 'retina_rings', 'anime_slit', 'pixel_matrix', 'neon_minimal']);
const PROFILE_MOUTH_STYLES = new Set(['cyber_viseme', 'spectrum_equalizer', 'matrix_dots', 'neon_aperture', 'segmented_bars']);
const PROFILE_EXPRESSIONS = new Set(['neutral', 'happy', 'talking', 'surprised', 'focused', 'thinking', 'sleepy', 'glitch']);
const AUDIO_FILTERS = new Set<AudioFilterType>(['natural', 'cyber_robot', 'metallic_echo', 'deep_bass_ai', 'radio_comm']);
const PROFILE_STORAGE_KEY = 'robovoice_profiles';
const ACTIVE_PROFILE_STORAGE_KEY = 'robovoice_active_profile';
const HISTORY_STORAGE_KEY = 'robovoice_history';
const TTS_ENGINE_STORAGE_KEY = 'robovoice_tts_engine';
const ROBOT_PRESENTATION_STORAGE_KEY = 'robovoice_robot_presentation';
const TTS_ENGINES = new Set<TTSEngineType>(['groq', 'azure', 'openai', 'elevenlabs', 'webspeech']);

function loadInitialTtsEngine(): TTSEngineType {
  if (isPortableFileRuntime() || isGitHubPages()) return 'webspeech';
  try {
    const savedEngine = localStorage.getItem(TTS_ENGINE_STORAGE_KEY);
    if (savedEngine && TTS_ENGINES.has(savedEngine as TTSEngineType)) return savedEngine as TTSEngineType;
  } catch {
    // A voz local continua sendo o padrão seguro sem armazenamento.
  }
  return 'webspeech';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStoredProfile(value: unknown): value is AvatarProfile {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.tagline === 'string'
    && PROFILE_EYE_STYLES.has(String(value.eyeStyle))
    && PROFILE_MOUTH_STYLES.has(String(value.mouthStyle))
    && typeof value.eyeColor === 'string'
    && typeof value.mouthColor === 'string'
    && typeof value.chassisColor === 'string'
    && typeof value.accentGlow === 'string'
    && ['oled_dark', 'grid_cyber', 'hologram', 'blueprint'].includes(String(value.bgAtmosphere))
    && typeof value.lang === 'string'
    && Number.isFinite(value.pitch)
    && Number.isFinite(value.rate)
    && Number.isFinite(value.volume)
    && AUDIO_FILTERS.has(value.audioFilter as AudioFilterType)
    && PROFILE_EXPRESSIONS.has(String(value.defaultExpression))
    && typeof value.pupilTracking === 'boolean'
    && Number.isFinite(value.blinkInterval);
}

function isStoredHistoryItem(value: unknown): value is SpeechHistoryItem {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.text === 'string'
    && Number.isFinite(value.timestamp)
    && Number.isFinite(value.durationSec)
    && typeof value.profileId === 'string'
    && typeof value.profileName === 'string'
    && typeof value.voiceName === 'string'
    && typeof value.lang === 'string'
    && Number.isFinite(value.pitch)
    && Number.isFinite(value.rate)
    && AUDIO_FILTERS.has(value.audioFilter as AudioFilterType);
}

// Keep one draft per app instance across tab switches. Only the editor
// subscribes to typing. Speech and export take their own snapshots on click.
function createStudioDraft() {
  let text = SAMPLE_TEXTS[0].text;
  const listeners = new Set<() => void>();
  return {
    getText: () => text,
    setText(next: string) {
      if (next === text) return;
      text = next;
      listeners.forEach((notify) => notify());
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

export default function App({ hosted = false }: { hosted?: boolean }) {
  // Profiles state & persistence
  const [profiles, setProfiles] = useState<AvatarProfile[]>(() => {
    try {
      const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const validProfiles = parsed.filter(isStoredProfile).slice(0, 50);
          if (validProfiles.length > 0) return validProfiles;
        }
      }
    } catch (e) {
      console.warn('Failed to load profiles from storage', e);
    }
    return PRESET_AVATARS;
  });

  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    try {
      const savedActiveId = localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
      if (savedActiveId && profiles.some((profile) => profile.id === savedActiveId)) return savedActiveId;
    } catch (error) {
      console.warn('Failed to load the active profile', error);
    }
    return profiles[0]?.id || 'aura-7';
  });

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0] || PRESET_AVATARS[0];

  // Save profiles
  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profiles));
    } catch (e) {
      console.warn('Failed to save profiles', e);
    }
  }, [profiles]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, activeProfileId);
    } catch (error) {
      console.warn('Failed to save the active profile', error);
    }
  }, [activeProfileId]);

  // Tab navigation: studio | chat | profiles | history | lab
  const [presentRobot, setPresentRobot] = useState(() => new URLSearchParams(window.location.search).get('robo') === '1');
  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    presentRobot || window.matchMedia('(pointer: coarse)').matches ? 'chat' : 'studio');
  const [conversationStage, setConversationStage] = useState<ConversationStage>('idle');
  const [fullscreenVoiceTarget, setFullscreenVoiceTarget] = useState<HTMLDivElement | null>(null);
  const [conversationUtterance, setConversationUtterance] = useState('');
  const [power, setPower] = useState(loadPower);
  const [autoEconomy] = useState(() => typeof window !== 'undefined' && economyEnabled('auto', navigator, window.innerWidth));
  const economy = power === 'auto' ? autoEconomy : power === 'on';
  // Apply the low-cost styles before the first layout on a tablet.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-rv-economy', economy);
    return () => { root.removeAttribute('data-rv-economy'); };
  }, [economy]);
  const changePower = useCallback((choice: PowerChoice) => {
    setPower(choice);
    try { localStorage.setItem(POWER_KEY, choice); }
    catch { setAppNotice({kind:'error', message:'O modo escolhido vale só nesta sessão. O navegador bloqueou o armazenamento.'}); }
  }, []);
  const [conversationAppearance, setConversationAppearance] = useState(loadInitialConversationAppearance);
  const pendingAppearance = useRef<ConversationAppearance | null>(null);
  const [faceOnlyMode, setFaceOnlyMode] = useState(() => {
    try {
      return localStorage.getItem(ROBOT_PRESENTATION_STORAGE_KEY) !== 'complete';
    } catch {
      return true;
    }
  });
  const [conversationToolActivity, setConversationToolActivity] = useState<ConversationToolActivity>({ kind: 'idle' });
  const [latestConversationPhoto, setLatestConversationPhoto] = useState<CapturedCameraPhoto | null>(null);
  const [isDownloadingProject, setIsDownloadingProject] = useState(false);
  const [projectDownloadRequest, setProjectDownloadRequest] = useState(createProjectDownloadRequest);
  const [projectDownloadMessage, setProjectDownloadMessage] = useState('');
  const [projectDownloadFailed, setProjectDownloadFailed] = useState(false);
  const [projectDownloadRetryUrl, setProjectDownloadRetryUrl] = useState('');
  const projectDownloadAbortRef = useRef<AbortController | null>(null);
  const [appNotice, setAppNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  // A window with no unsaved edits must never overwrite changes from the Windows panel.
  const persist = useCallback(() => {
    if (!pendingAppearance.current) return;
    try {
      saveConversationAppearance(localStorage, pendingAppearance.current);
      pendingAppearance.current = null;
    } catch {
      // Keep the edit in memory and retry on pagehide.
    }
  }, []);
  useEffect(() => {
    if (!pendingAppearance.current) return;
    const timer = window.setTimeout(persist, 220);
    return () => window.clearTimeout(timer);
  }, [conversationAppearance, persist]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      if (event.key === CONVERSATION_APPEARANCE_STORAGE_KEY) {
        pendingAppearance.current = null;
        setConversationAppearance(loadInitialConversationAppearance());
      }
      if (event.key === ROBOT_PRESENTATION_STORAGE_KEY) setFaceOnlyMode(event.newValue !== 'complete');
    };
    window.addEventListener('storage', sync);
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [persist]);

  useEffect(() => {
    try {
      localStorage.setItem(ROBOT_PRESENTATION_STORAGE_KEY, faceOnlyMode ? 'face-only' : 'complete');
    } catch {
      // O modo visual continua funcionando quando o armazenamento está bloqueado.
    }
  }, [faceOnlyMode]);

  const handleConversationAppearanceChange = useCallback((appearance: ConversationAppearance) => {
    const sanitized = sanitizeConversationAppearance(appearance);
    pendingAppearance.current = sanitized;
    setConversationAppearance(sanitized);
  }, []);

  const resetConversationVisuals = useCallback(() => {
    setConversationToolActivity({ kind: 'idle' });
    setLatestConversationPhoto(null);
    setConversationUtterance('');
  }, []);

  // Audio Tuning State (bound to active profile initially)
  const [studioDraft] = useState(createStudioDraft);
  const [studioUtterance, setStudioUtterance] = useState('');
  const [pitch, setPitch] = useState<number>(activeProfile.pitch);
  const [rate, setRate] = useState<number>(activeProfile.rate);
  const [volume, setVolume] = useState<number>(activeProfile.volume);
  const [audioFilter, setAudioFilter] = useState<AudioFilterType>(activeProfile.audioFilter);
  const [expression, setExpression] = useState<Expression>(activeProfile.defaultExpression);
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState<boolean>(true);

  // Available Web Speech voices
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>(activeProfile.voiceURI || '');

  // Real-Time Lip-Sync & Viseme State
  const [activeViseme, setActiveViseme] = useState<VisemeType>('REST');
  const [currentMorph, setCurrentMorph] = useState<VisemeMorphTarget>(VISEME_TARGETS.REST);
  const currentMorphRef = useRef<VisemeMorphTarget>(VISEME_TARGETS.REST);
  const targetMorphRef = useRef<VisemeMorphTarget>(VISEME_TARGETS.REST);
  const lastVisualFrameAtRef = useRef(0);
  const lastVisualVisemeRef = useRef<VisemeType>('REST');

  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [activeWord, setActiveWord] = useState<string>('');
  const [activeWordIndex, setActiveWordIndex] = useState<number>(-1);
  const [wordsList, setWordsList] = useState<string[]>([]);

  // Modal State
  const [exportText, setExportText] = useState<string | null>(null);

  // Speech History
  const [history, setHistory] = useState<SpeechHistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed
            .filter(isStoredHistoryItem)
            .filter((item) => item.id !== 'hist-1')
            .slice(0, 50);
        }
      }
    } catch (e) {
      console.warn('Failed to load history', e);
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch (e) {
      console.warn('Failed to save history', e);
    }
  }, [history]);

  // TTS Engine Configuration State
  const [ttsEngine, setTtsEngine] = useState<TTSEngineType>(loadInitialTtsEngine);
  const [ttsError, setTtsError] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(TTS_ENGINE_STORAGE_KEY, ttsEngine);
    } catch {
      // A seleção permanece ativa durante esta abertura mesmo sem armazenamento.
    }
  }, [ttsEngine]);

  // Groq State
  const [groqVault, setGroqVault] = useState(loadInitialGroqVault);
  const [invalidGroqCredentialIds, setInvalidGroqCredentialIds] = useState<string[]>([]);
  const [groqVoice, setGroqVoice] = useState<string>('autumn');
  const [groqModel, setGroqModel] = useState<string>('canopylabs/orpheus-v1-english');

  // Azure Speech State — voz neural nativa pt-BR com cota F0 mensal.
  const [azureApiKey, setAzureApiKey] = useState<string>(() => loadSessionSecret('robovoice_azure_key'));
  const [azureRegion, setAzureRegion] = useState<string>(AZURE_DEFAULT_REGION);
  const [azureVoice, setAzureVoice] = useState<string>(AZURE_DEFAULT_VOICE);
  const [serverCapabilities, setServerCapabilities] = useState<ServerCapabilities | null>(null);
  const ttsServerStatus = serverCapabilities?.tts ?? null;
  const groqServerConfigured = ttsServerStatus?.groq ?? null;

  // OpenAI State
  const [openaiApiKey, setOpenaiApiKey] = useState<string>(() => {
    return loadSessionSecret('robovoice_openai_key');
  });
  const [openaiVoice, setOpenaiVoice] = useState<string>('alloy');
  const [openaiModel, setOpenaiModel] = useState<string>('tts-1');

  // ElevenLabs State
  const [elevenlabsApiKey, setElevenlabsApiKey] = useState<string>(() => {
    return loadSessionSecret('robovoice_eleven_key');
  });
  const [elevenlabsVoiceId, setElevenlabsVoiceId] = useState<string>('21m00Tcm4TlvDq8ikWAM');
  const [elevenlabsModelId, setElevenlabsModelId] = useState<string>('eleven_flash_v2_5');

  const orderedGroqCredentials = useMemo(() => orderGroqCredentials(
    groqVault.credentials,
    groqVault.activeId,
  ), [groqVault]);

  const addGroqCredential = useCallback((label: string, apiKey: string): string | null => {
    const validationError = validateGroqApiKey(apiKey);
    if (validationError) return validationError;
    const normalizedKey = normalizeGroqApiKey(apiKey);
    if (groqVault.credentials.some((credential) => credential.apiKey === normalizedKey)) {
      return 'Esta chave já está salva no cofre da sessão.';
    }
    if (groqVault.credentials.length >= GROQ_MAX_SAVED_CREDENTIALS) {
      return `É possível salvar até ${GROQ_MAX_SAVED_CREDENTIALS} chaves por sessão.`;
    }

    const credential = createGroqCredential(normalizedKey, label, groqVault.credentials.length);
    setGroqVault((current) => ({
      credentials: [...current.credentials, credential],
      activeId: current.activeId || credential.id,
    }));
    return null;
  }, [groqVault.credentials]);

  const removeGroqCredential = useCallback((credentialId: string) => {
    setGroqVault((current) => {
      const credentials = current.credentials.filter((credential) => credential.id !== credentialId);
      return {
        credentials,
        activeId: current.activeId === credentialId ? credentials[0]?.id || '' : current.activeId,
      };
    });
    setInvalidGroqCredentialIds((current) => current.filter((id) => id !== credentialId));
  }, []);

  const selectGroqCredential = useCallback((credentialId: string) => {
    setGroqVault((current) => current.credentials.some((credential) => credential.id === credentialId)
      ? { ...current, activeId: credentialId }
      : current);
    setInvalidGroqCredentialIds((current) => current.filter((id) => id !== credentialId));
  }, []);

  const handleGroqCredentialStateChange = useCallback((state: GroqCredentialAttemptState) => {
    setInvalidGroqCredentialIds((current) => Array.from(new Set([...current, ...state.rejectedIds])));
    if (!state.activeId) return;
    setGroqVault((current) => current.credentials.some((credential) => credential.id === state.activeId)
      ? { ...current, activeId: state.activeId || current.activeId }
      : current);
  }, []);

  // As credenciais do Groq permanecem somente na sessão atual do navegador.
  useEffect(() => {
    try {
      saveGroqCredentialVault(sessionStorage, groqVault.credentials, groqVault.activeId);
      localStorage.removeItem('robovoice_groq_key');
      sessionStorage.removeItem('robovoice_groq_key');
    } catch (error) {
      console.warn('Não foi possível salvar o cofre do Groq apenas nesta sessão.', error);
    }
  }, [groqVault]);
  useEffect(() => {
    storeSessionSecret('robovoice_openai_key', openaiApiKey);
  }, [openaiApiKey]);
  useEffect(() => {
    storeSessionSecret('robovoice_eleven_key', elevenlabsApiKey);
  }, [elevenlabsApiKey]);
  useEffect(() => {
    storeSessionSecret('robovoice_azure_key', azureApiKey);
  }, [azureApiKey]);

  useEffect(() => {
    if (isPortableFileRuntime()) return;
    let cancelled = false;
    getServerCapabilities()
      .then((status) => {
        if (!cancelled) setServerCapabilities(status);
      })
      .catch((error) => {
        if (!cancelled) console.warn('Não foi possível consultar a configuração dos provedores.', error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const compatibleVoices = getGroqVoicesForModel(groqModel);
    if (compatibleVoices.length > 0 && !compatibleVoices.some((voice) => voice.id === groqVoice)) {
      setGroqVoice(compatibleVoices[0].id);
    }
  }, [groqModel, groqVoice]);

  const [audioPlayer] = useState(() => new AIAudioController());
  const playingSystemVoice = useRef(false);
  const ttsAbortControllerRef = useRef<AbortController | null>(null);
  const handleSpeakRef = useRef<((script: string) => Promise<void>) | null>(null);
  const manualVisemeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelStudio = useCallback(() => {
    ttsAbortControllerRef.current?.abort();
    ttsAbortControllerRef.current = null;
    if (manualVisemeTimerRef.current !== null) clearTimeout(manualVisemeTimerRef.current);
    manualVisemeTimerRef.current = null;
  }, []);

  const resetPlayback = useCallback(() => {
    setIsSpeaking(false);
    setIsSynthesizing(false);
    setIsPaused(false);
    setActiveViseme('REST');
    setAudioLevel(0);
    setActiveWord('');
    setActiveWordIndex(-1);
  }, []);

  const prependHistoryItem = useCallback((historyItem: SpeechHistoryItem) => {
    setHistory((previous) => {
      const removedItems = previous.slice(49);
      removedItems.forEach((item) => {
        void deleteHistoryAudio(item.id).catch(() => undefined);
      });
      return [historyItem, ...previous.slice(0, 49)];
    });
  }, []);

  const handleConversationSpeechEnd = useCallback(() => {
    setConversationUtterance('');
    resetPlayback();
    setExpression(activeProfile.defaultExpression);
  }, [activeProfile.defaultExpression, resetPlayback]);

  const handleConversationStageChange = useCallback((stage: ConversationStage) => {
    setConversationStage(stage);
    if (stage === 'speaking') return;
    if (stage === 'idle') return handleConversationSpeechEnd();
    if (stage === 'acquiring' || stage === 'listening') setConversationUtterance('');
    const thinking = stage === 'thinking' || stage === 'transcribing';
    if (!thinking) setIsSpeaking(false);
    setIsSynthesizing(thinking || stage === 'acquiring');
    setExpression(thinking ? 'thinking' : 'focused');
    setActiveViseme('REST');
    const display = {
      acquiring: ['Abrindo microfone...', 0.05],
      listening: ['Ouvindo...', 0.12],
      ready: ['Fala pronta', 0],
      transcribing: ['Transcrevendo...', 0.08],
      thinking: ['Pensando...', 0.08],
    } as const satisfies Record<typeof stage, readonly [string, number]>;
    const [label, level] = display[stage];
    setActiveWord(label);
    setAudioLevel(level);
  }, [handleConversationSpeechEnd]);

  const handleConversationSpeechStart = useCallback((spokenText: string, words: string[]) => {
    setConversationUtterance(spokenText);
    setWordsList(words);
    setIsSynthesizing(false);
    setIsPaused(false);
    setIsSpeaking(true);
    setExpression('talking');
    setActiveWordIndex(words.length > 0 ? 0 : -1);
    setActiveWord(words[0] || '');
  }, []);

  const handleConversationSpeechWord = useCallback((word: string, index: number) => {
    setActiveWord(word);
    setActiveWordIndex(index);
  }, []);

  const handleConversationSpeechFrame = useCallback((level: number, viseme: VisemeType) => {
    const now = performance.now();
    if (viseme === lastVisualVisemeRef.current && now - lastVisualFrameAtRef.current < 45) return;
    lastVisualFrameAtRef.current = now;
    lastVisualVisemeRef.current = viseme;
    setAudioLevel(Math.min(1, Math.max(0, level)));
    setActiveViseme(viseme);
  }, []);

  useEffect(() => () => {
    cancelStudio();
    audioPlayer.destroy();
  }, [audioPlayer, cancelStudio]);

  // Sync profile settings when changing active profile
  const applyProfile = useCallback((profile: AvatarProfile) => {
    setActiveProfileId(profile.id);
    setPitch(profile.pitch);
    setRate(profile.rate);
    setVolume(profile.volume);
    setAudioFilter(profile.audioFilter);
    setExpression(profile.defaultExpression);
    setSelectedVoiceURI(profile.voiceURI || '');
  }, []);

  const handleSelectProfile = useCallback((profile: AvatarProfile) => {
    applyProfile(profile);
    if (soundEffectsEnabled) playRobotBeep('power_on');
  }, [applyProfile, soundEffectsEnabled]);

  // Load available system voices
  useEffect(() => {
    const updateVoices = () => {
      if (typeof window === 'undefined' || !window.speechSynthesis) return;
      const voices = window.speechSynthesis.getVoices();
      // voiceschanged and the delayed fallback can return a new array of the
      // same voice objects. Preserve the selection and avoid rebuilding options.
      setAvailableVoices((previous) =>
        previous.length === voices.length && previous.every((voice, index) => voice === voices[index])
          ? previous : voices);

      if (voices.length > 0) {
        setSelectedVoiceURI((currentVoiceURI) => {
          if (currentVoiceURI && voices.some((voice) => voice.voiceURI === currentVoiceURI)) return currentVoiceURI;
          const [ptVoice] = listPortugueseVoices(voices);
          return (ptVoice || voices[0]).voiceURI;
        });
      }
    };

    updateVoices();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.addEventListener('voiceschanged', updateVoices);
    }
    const delayedRefresh = window.setTimeout(updateVoices, 500);
    return () => {
      window.clearTimeout(delayedRefresh);
      window.speechSynthesis?.removeEventListener('voiceschanged', updateVoices);
    };
  }, []);

  // Smooth Viseme Interpolation Loop (Spring/Damped LERP on requestAnimationFrame)
  useEffect(() => {
    let animFrameId: number;
    let lastFrameAt = 0;
    let lastCommittedAt = 0;
    targetMorphRef.current = VISEME_TARGETS[activeViseme] || VISEME_TARGETS.REST;

    const animateMorph = (frameAt: number) => {
      const from = currentMorphRef.current;
      const to = targetMorphRef.current;

      const baseLerpSpeed = isSpeaking ? 0.28 : 0.18;
      const deltaMs = lastFrameAt === 0 ? 16.67 : Math.min(50, frameAt - lastFrameAt);
      const lerpSpeed = 1 - Math.pow(1 - baseLerpSpeed, deltaMs / 16.67);
      const { morph: nextMorph, remainingDifference } = advanceVisemes(from, to, lerpSpeed);

      lastFrameAt = frameAt;
      if (remainingDifference < 0.002) {
        currentMorphRef.current = to;
        setCurrentMorph(to);
        return;
      }

      currentMorphRef.current = nextMorph;
      if (frameAt - lastCommittedAt >= (economy ? 50 : 32)) {
        lastCommittedAt = frameAt;
        setCurrentMorph(nextMorph);
      }

      animFrameId = requestAnimationFrame(animateMorph);
    };

    animFrameId = requestAnimationFrame(animateMorph);
    return () => cancelAnimationFrame(animFrameId);
  }, [activeViseme, isSpeaking, economy]);

  const studioFrame = useCallback((level: number, pose: VisemeType) => {
    setAudioLevel(level);
    setActiveViseme(pose);
  }, []);

  const playStudioAudio = useCallback(async (
    blob: Blob, text: string, volume: number, signal: AbortSignal, historyExpression?: Expression,
  ) => {
    playingSystemVoice.current = false;
    try {
      return await playSpeechAudio(audioPlayer, blob, {
        text, signal, volume, provider: 'IA',
        onSpeechStart: () => {
          setIsSynthesizing(false);
          setIsSpeaking(true);
          setIsPaused(false);
          if (historyExpression) setExpression('talking');
        },
        onSpeechWord: handleConversationSpeechWord,
        onSpeechFrame: historyExpression ? studioFrame : handleConversationSpeechFrame,
      });
    } catch (error) {
      if (signal.aborted) return;
      console.error('Audio playback error', error);
      setTtsError(historyExpression ? 'O áudio original do histórico não pôde ser reproduzido.'
        : 'O áudio foi gerado, mas o navegador não conseguiu reproduzi-lo. Tente novamente.');
    } finally {
      if (!signal.aborted) {
        resetPlayback();
        if (historyExpression) setExpression(historyExpression);
      }
    }
  }, [audioPlayer, handleConversationSpeechFrame, handleConversationSpeechWord, resetPlayback, studioFrame]);

  const handleSpeak = useCallback(async (script: string) => {
    const text = script.trim();
    if (!text) return;
    // O desbloqueio deve começar no mesmo gesto, antes de qualquer await.
    void audioPlayer.unlock();
    try {
      window.speechSynthesis?.resume();
    } catch {
      // A tentativa de síntese exibirá um diagnóstico específico.
    }
    cancelStudio();
    const controller = new AbortController();
    ttsAbortControllerRef.current = controller;
    const { signal } = controller;
    const startedAt = Date.now();
    resetPlayback();
    setStudioUtterance(text);
    setTtsError('');
    if (soundEffectsEnabled) playRobotBeep('beep');

    const remember = (
      metadata: Pick<SpeechHistoryItem, 'voiceName' | 'lang' | 'voiceId' | 'modelId'>,
      duration = (Date.now() - startedAt) / 1000,
      audio?: Blob,
    ) => {
      const timestamp = Date.now();
      const id = `hist-${timestamp}`;
      prependHistoryItem({
        id, timestamp, text, pitch, rate, volume, audioFilter, ttsEngine, ...metadata,
        profileId: activeProfile.id, profileName: activeProfile.name,
        durationSec: Math.max(0.5, Number(duration.toFixed(1))), hasStoredAudio: false,
      });
      if (!audio) return;
      void saveHistoryAudio(id, audio).then(() => {
        setHistory(previous => previous.map(item => item.id === id ? { ...item, hasStoredAudio: true } : item));
      }).catch(error => console.warn('Não foi possível preservar o áudio original no histórico.', error));
    };

    if (ttsEngine === 'webspeech') {
      playingSystemVoice.current = true;
      const voice = availableVoices.find(v => selectedVoiceURI && v.voiceURI === selectedVoiceURI) ?? null;
      try {
        await playSystemVoice({
          mode: 'studio', text, voice, pitch, rate, volume, signal,
          onSpeechStart: (_, words) => {
            setWordsList(words);
            setIsSpeaking(true);
          },
          onSpeechWord: handleConversationSpeechWord,
          onSpeechFrame: studioFrame,
        });
        if (signal.aborted) return;
        resetPlayback();
        remember({
          voiceName: voice?.name || 'Voz Padrão', lang: voice?.lang || 'pt-BR',
          voiceId: voice?.voiceURI || selectedVoiceURI,
        });
      } catch (error) {
        if (signal.aborted) return;
        resetPlayback();
        if (error instanceof InterruptedVoiceError) {
          setTtsError(error.cause instanceof Error ? error.cause.message : error.message);
          return;
        }
        const unavailable = !window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function';
        const fallback = azureApiKey.trim() || ttsServerStatus?.azure ? 'azure'
          : elevenlabsApiKey.trim() || ttsServerStatus?.elevenlabs ? 'elevenlabs'
          : openaiApiKey.trim() || ttsServerStatus?.openai ? 'openai' : null;
        if (!fallback) {
          setTtsError(unavailable ? 'Este navegador não oferece voz do sistema e nenhuma voz em nuvem está configurada.'
            : error instanceof Error ? error.message : 'A voz selecionada não iniciou.');
          return;
        }
        const reason = unavailable ? 'Este navegador não oferece voz do sistema.' : 'A voz selecionada não iniciou.';
        const name = { azure: 'Azure', elevenlabs: 'ElevenLabs', openai: 'OpenAI' }[fallback];
        setTtsEngine(fallback);
        setTtsError(`${reason} Tentando automaticamente a voz ${name}…`);
        window.setTimeout(() => {
          if (!signal.aborted) void handleSpeakRef.current?.(text);
        }, 120);
      }
      return;
    }

    setWordsList(text.split(/\s+/u));
    setIsSynthesizing(true);
    try {
      const request = { input: text, speed: rate, signal };
      let audio: Blob;
      let voiceId: string;
      let modelId: string;
      let voiceName: string;
      let lang = 'pt-BR';
      if (ttsEngine === 'groq') {
        voiceId = groqVoice;
        modelId = groqModel;
        voiceName = `Groq Orpheus: ${voiceId}`;
        lang = modelId.includes('arabic') ? 'ar-SA' : 'en-US';
        audio = await synthesizeGroqAudio({
          ...request, credentials: orderedGroqCredentials, onCredentialStateChange: handleGroqCredentialStateChange,
          model: modelId, voice: voiceId,
        });
      } else if (ttsEngine === 'azure') {
        voiceId = azureVoice;
        modelId = azureRegion;
        voiceName = `Azure Neural: ${voiceId.replace(/^pt-BR-|Neural$/gu, '')}`;
        audio = await synthesizeAzureAudio({ ...request, apiKey: azureApiKey, region: modelId, voice: voiceId });
      } else if (ttsEngine === 'openai') {
        voiceId = openaiVoice;
        modelId = openaiModel;
        voiceName = `OpenAI: ${voiceId} (PT-BR)`;
        audio = await synthesizeOpenAIAudio({ ...request, apiKey: openaiApiKey, model: modelId, voice: voiceId });
      } else {
        voiceId = elevenlabsVoiceId;
        modelId = elevenlabsModelId;
        voiceName = `ElevenLabs: ${modelId}`;
        audio = await synthesizeElevenLabsAudio({ apiKey: elevenlabsApiKey, voiceId, modelId, text, signal });
      }
      if (signal.aborted) return;
      if (audioFilter !== 'natural') {
        const decoded = await audioBlobToBuffer(audio);
        if (signal.aborted) return;
        const filtered = await applyAudioFilter(decoded, audioFilter);
        if (signal.aborted) return;
        audio = await audioBufferToWavBlob(filtered);
        if (signal.aborted) return;
      }
      const duration = await playStudioAudio(audio, text, volume, signal);
      if (signal.aborted || duration === undefined) return;
      remember({ voiceId, modelId, voiceName, lang }, duration, audio);
    } catch (error) {
      if (signal.aborted) return;
      console.error('TTS Synthesis error', error);
      setTtsError(error instanceof Error ? error.message : 'Falha na conexão com o serviço de voz.');
      resetPlayback();
    }
  }, [
    audioPlayer, cancelStudio, handleConversationSpeechWord, playStudioAudio, resetPlayback, studioFrame,
    pitch,
    rate,
    volume,
    selectedVoiceURI,
    availableVoices,
    activeProfile,
    audioFilter,
    soundEffectsEnabled,
    ttsEngine,
    orderedGroqCredentials,
    handleGroqCredentialStateChange,
    groqVoice,
    groqModel,
    azureApiKey,
    azureRegion,
    azureVoice,
    openaiApiKey,
    openaiVoice,
    openaiModel,
    elevenlabsApiKey,
    elevenlabsVoiceId,
    elevenlabsModelId,
    ttsServerStatus,
    prependHistoryItem,
  ]);
  handleSpeakRef.current = handleSpeak;

  const speakFromStudio = useCallback(() => void handleSpeak(studioDraft.getText()), [handleSpeak, studioDraft]);
  const openAudioExport = useCallback(() => setExportText(studioDraft.getText()), [studioDraft]);
  const dismissTtsError = useCallback(() => setTtsError(''), []);

  const handlePause = useCallback(() => {
    if (playingSystemVoice.current) window.speechSynthesis?.pause();
    else audioPlayer.pause();
    setIsPaused(true);
    studioFrame(0, 'REST');
  }, [audioPlayer, studioFrame]);

  const handleResume = useCallback(async () => {
    const operation = ttsAbortControllerRef.current;
    try {
      if (playingSystemVoice.current) window.speechSynthesis?.resume();
      else await audioPlayer.resume();
      if (!operation?.signal.aborted) setIsPaused(false);
    } catch (error) {
      if (operation?.signal.aborted) return;
      console.error('Não foi possível retomar o áudio.', error);
      setTtsError('O navegador bloqueou a retomada do áudio. Toque em falar para tentar novamente.');
    }
  }, [audioPlayer]);

  const handleStop = useCallback(() => {
    cancelStudio();
    resetPlayback();
    setExpression(activeProfile.defaultExpression);
  }, [activeProfile.defaultExpression, cancelStudio, resetPlayback]);

  const pendingKeyField = useRef<string | null>(null);
  const focusProviderKey = useCallback((input: HTMLInputElement | null) => {
    if (!input || input.id !== pendingKeyField.current) return;
    pendingKeyField.current = null;
    input.focus({ preventScroll: true });
    input.scrollIntoView({ behavior: 'instant', block: 'center' });
  }, []);
  const handleTabChange = useCallback((nextTab: AppTab) => {
    if (nextTab !== 'studio') pendingKeyField.current = null;
    if (nextTab !== activeTab) {
      handleStop();
      window.scrollTo({top:0, behavior:'instant'});
    }
    if (nextTab !== 'chat') {
      setPresentRobot(false);
      setConversationStage('idle');
      resetConversationVisuals();
    }
    setActiveTab(nextTab);
  }, [activeTab, handleStop, resetConversationVisuals]);

  const openConversation = useCallback(() => handleTabChange('chat'), [handleTabChange]);
  const startPresentation = useCallback(() => {
    handleTabChange('chat');
    setPresentRobot(true);
  }, [handleTabChange]);

  const openStudioFromChat = useCallback((provider: 'groq' | 'azure' | 'elevenlabs' = 'groq') => {
    pendingKeyField.current = provider + '-api-key';
    setPresentRobot(false);
    setConversationStage('idle');
    resetConversationVisuals();
    setTtsEngine(provider);
    setActiveTab('studio');
  }, [resetConversationVisuals]);

  const portableFile = isPortableFileRuntime();
  const publishedZipHref = portableFile || isGitHubPages() || isDesktopApp()
    ? RELEASE_FILES + 'RoboVoice-fontes.zip'
    : hosted ? PROJECT_DOWNLOAD_PATH : null;
  const saveZipLocally = !publishedZipHref && canSaveProjectToLocalDownloads(window.location);

  const handleDownloadProject = useCallback(() => {
    if (isDownloadingProject) return;
    if (publishedZipHref) {
      setProjectDownloadFailed(false);
      setProjectDownloadRetryUrl(publishedZipHref);
      setProjectDownloadMessage('Acompanhe o ZIP na lista de downloads do navegador.');
      return;
    }

    const request = projectDownloadRequest;
    const abortController = new AbortController();
    projectDownloadAbortRef.current?.abort();
    projectDownloadAbortRef.current = abortController;
    setIsDownloadingProject(true);
    setProjectDownloadMessage('Pedido recebido. Preparando agora o ZIP mais recente…');
    setProjectDownloadFailed(false);
    setProjectDownloadRetryUrl(request.url);

    if (saveZipLocally) {
      setProjectDownloadMessage('Gerando o ZIP mais recente e salvando diretamente na pasta Downloads…');
      void saveProjectToLocalDownloads(abortController.signal)
        .then((download) => {
          setProjectDownloadFailed(false);
          setProjectDownloadMessage(`Salvo com sucesso em ${download.savedPath} · revisão ${download.revision}.`);
        })
        .catch((error) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          setProjectDownloadFailed(true);
          setProjectDownloadMessage(error instanceof Error ? error.message : 'Não foi possível salvar o ZIP.');
        })
        .finally(() => {
          if (projectDownloadAbortRef.current === abortController) {
            projectDownloadAbortRef.current = null;
          }
          setIsDownloadingProject(false);
          setProjectDownloadRequest(createProjectDownloadRequest());
        });
      return;
    }

    const progressMessages: Record<ProjectDownloadStage, string> = {
      pending: 'Pedido enviado ao navegador. Aguardando o servidor iniciar…',
      preparing: 'Compilando o modo portátil e reunindo o código mais recente…',
      streaming: 'ZIP pronto. Enviando o arquivo para o navegador…',
      complete: 'Download entregue ao navegador.',
      error: 'Não foi possível preparar o ZIP.',
    };

    void monitorProjectDownload(request, {
      signal: abortController.signal,
      onProgress: (stage) => setProjectDownloadMessage(progressMessages[stage]),
    })
      .then((download) => {
        setProjectDownloadFailed(false);
        setProjectDownloadMessage(`Download enviado: ${download.filename} · revisão ${download.revision}. Se ele não apareceu, use “Download direto”.`);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setProjectDownloadFailed(true);
        setProjectDownloadMessage(error instanceof Error ? error.message : 'Não foi possível baixar o ZIP.');
      })
      .finally(() => {
        if (projectDownloadAbortRef.current === abortController) {
          projectDownloadAbortRef.current = null;
        }
        setIsDownloadingProject(false);
        setProjectDownloadRequest(createProjectDownloadRequest());
      });
  }, [isDownloadingProject, projectDownloadRequest, publishedZipHref, saveZipLocally]);

  useEffect(() => () => projectDownloadAbortRef.current?.abort(), []);

  useEffect(() => {
    if (!projectDownloadMessage || projectDownloadFailed || isDownloadingProject) return;
    const timer = setTimeout(() => {
      setProjectDownloadMessage('');
      setProjectDownloadRetryUrl('');
    }, 18_000);
    return () => clearTimeout(timer);
  }, [isDownloadingProject, projectDownloadFailed, projectDownloadMessage]);

  useEffect(() => {
    if (!appNotice) return;
    const timer = setTimeout(() => setAppNotice(null), 4_500);
    return () => clearTimeout(timer);
  }, [appNotice]);

  // Reproduz o arquivo original quando ele foi preservado no IndexedDB.
  const handlePlayHistoryItem = async (item: SpeechHistoryItem) => {
    handleStop();
    const controller = new AbortController();
    ttsAbortControllerRef.current = controller;
    const { signal } = controller;
    await audioPlayer.unlock();
    if (signal.aborted) return;
    const matchedProfile = profiles.find((profile) => profile.id === item.profileId);
    studioDraft.setText(item.text);
    setStudioUtterance(item.text);
    setPitch(item.pitch);
    setRate(item.rate);
    setVolume(item.volume ?? matchedProfile?.volume ?? volume);
    setAudioFilter(item.audioFilter);
    if (matchedProfile) {
      setActiveProfileId(matchedProfile.id);
    }
    setActiveTab('studio');

    try {
      const storedAudio = item.hasStoredAudio ? await loadHistoryAudio(item.id) : null;
      if (signal.aborted) return;
      if (storedAudio) {
        setWordsList(item.text.split(/\s+/u).filter(Boolean));
        setIsSpeaking(true);
        await playStudioAudio(storedAudio, item.text, item.volume ?? matchedProfile?.volume ?? volume,
          signal, matchedProfile?.defaultExpression || activeProfile.defaultExpression);
        return;
      }
    } catch (storageError) {
      if (signal.aborted) return;
      console.warn('Não foi possível recuperar o áudio original.', storageError);
    }

    if (item.ttsEngine) setTtsEngine(item.ttsEngine);
    if (item.ttsEngine === 'groq') {
      if (item.modelId) setGroqModel(item.modelId);
      if (item.voiceId) setGroqVoice(item.voiceId);
    } else if (item.ttsEngine === 'azure') {
      if (item.modelId) setAzureRegion(item.modelId);
      if (item.voiceId) setAzureVoice(item.voiceId);
    } else if (item.ttsEngine === 'openai') {
      if (item.modelId) setOpenaiModel(item.modelId);
      if (item.voiceId) setOpenaiVoice(item.voiceId);
    } else if (item.ttsEngine === 'elevenlabs') {
      if (item.voiceId) setElevenlabsVoiceId(item.voiceId);
      if (item.modelId) setElevenlabsModelId(item.modelId);
    } else if (item.ttsEngine === 'webspeech' && item.voiceId) {
      setSelectedVoiceURI(item.voiceId);
    }
    setTimeout(() => {
      if (!signal.aborted) void handleSpeakRef.current?.(item.text);
    }, 100);
  };

  // Direct export from history item
  const handleExportHistoryAudio = async (item: SpeechHistoryItem, format: 'mp3' | 'wav') => {
    try {
      const storedAudio = item.hasStoredAudio ? await loadHistoryAudio(item.id) : null;
      let blob: Blob;
      if (storedAudio) {
        if ((format === 'mp3' && storedAudio.type.includes('mpeg')) || (format === 'wav' && storedAudio.type.includes('wav'))) {
          blob = storedAudio;
        } else {
          const decoded = await audioBlobToBuffer(storedAudio);
          blob = format === 'mp3' ? await audioBufferToMp3Blob(decoded, 192) : await audioBufferToWavBlob(decoded);
        }
      } else {
        const buffer = await generateRoboticAudioBuffer(item.text, item.pitch, item.rate, item.audioFilter);
        blob = format === 'mp3' ? await audioBufferToMp3Blob(buffer, 192) : await audioBufferToWavBlob(buffer);
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const actualExtension = blob.type.includes('wav') ? 'wav' : blob.type.includes('mpeg') || blob.type.includes('mp3') ? 'mp3' : format;
      a.download = `robovoice-${item.profileName}-${Date.now()}.${actualExtension}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      if (soundEffectsEnabled) playRobotBeep('success');
      setAppNotice({ kind: 'success', message: `Download ${actualExtension.toUpperCase()} iniciado.` });
    } catch (e) {
      console.error('Failed to export history audio', e);
      setAppNotice({ kind: 'error', message: 'Não foi possível exportar este item do histórico. Tente novamente.' });
    }
  };

  // Profile Save / Delete / Reset handlers
  const handleSaveProfile = (savedProfile: AvatarProfile) => {
    setProfiles((prev) => {
      const exists = prev.some((p) => p.id === savedProfile.id);
      if (exists) {
        return prev.map((p) => (p.id === savedProfile.id ? savedProfile : p));
      }
      return [...prev, savedProfile];
    });
    applyProfile(savedProfile);
    if (soundEffectsEnabled) playRobotBeep('success');
  };

  const handleDeleteProfile = (profileId: string) => {
    const remainingProfiles = profiles.filter((profile) => profile.id !== profileId);
    const safeProfiles = remainingProfiles.length > 0 ? remainingProfiles : PRESET_AVATARS;
    setProfiles(safeProfiles);
    if (activeProfileId === profileId) applyProfile(safeProfiles[0]);
    if (soundEffectsEnabled) playRobotBeep('click');
  };

  const handleResetPresets = () => {
    setProfiles(PRESET_AVATARS);
    handleSelectProfile(PRESET_AVATARS[0]);
  };

  // Direct Viseme Trigger in Phoneme Lab
  const handleSelectVisemeManual = (viseme: VisemeType) => {
    if (manualVisemeTimerRef.current !== null) {
      clearTimeout(manualVisemeTimerRef.current);
      manualVisemeTimerRef.current = null;
    }
    setActiveViseme(viseme);
    if (soundEffectsEnabled) playRobotBeep('click');
    if (viseme !== 'REST') {
      manualVisemeTimerRef.current = setTimeout(() => {
        setActiveViseme('REST');
        manualVisemeTimerRef.current = null;
      }, 1400);
    }
  };

  return (
    <Economy.Provider value={economy}>
    <div inert={presentRobot} className="relative min-h-screen text-slate-100 flex flex-col font-sans">
      <div aria-hidden="true" className="rv-workspace-grid-backdrop" />
      <a href="#main-content" className="rv-skip-link">
        Pular para o conteúdo principal
      </a>
      <h1 className="sr-only">RoboVoice Studio — síntese e conversa por voz</h1>
      {/* Top Navbar */}
      <Navbar
        liveUpdates={hosted || isGitHubPages()}
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        profiles={profiles}
        activeProfile={activeProfile}
        onSelectProfile={handleSelectProfile}
        soundEffectsEnabled={soundEffectsEnabled}
        setSoundEffectsEnabled={setSoundEffectsEnabled}
        historyCount={history.length}
        onDownloadProject={handleDownloadProject}
        isDownloadingProject={isDownloadingProject}
        projectDownloadHref={saveZipLocally ? null : publishedZipHref ?? projectDownloadRequest.url}
      />

      {/* Main Content Body */}
      <main id="main-content" data-view={activeTab} tabIndex={-1} className="flex-1 max-w-[1500px] w-full mx-auto p-3.5 sm:p-6 lg:p-8 flex flex-col gap-5 sm:gap-7">
        <DeviceModeBanner
          power={power} onPowerChange={changePower}
          onOpenConversation={openConversation}
          onStartPresentation={startPresentation}
        />
        {/* Tab Views */}
        {activeTab === 'studio' && (
          <div className="rv-studio-layout">
            <ConversationFace
              profile={activeProfile}
              currentMorph={currentMorph}
              expression={expression}
              isSpeaking={isSpeaking}
              audioLevel={audioLevel}
              activeWord={activeWord}
              spokenText={isSpeaking ? studioUtterance : ''}
              stage={isSpeaking ? 'speaking' : isSynthesizing ? 'thinking' : 'idle'}
              appearance={conversationAppearance}
              onAppearanceChange={handleConversationAppearanceChange}
              faceOnly={faceOnlyMode}
              onFaceOnlyChange={setFaceOnlyMode}
              className="rv-studio-face min-w-0 max-w-full xl:sticky xl:top-[5.5rem]"
            />
            <Suspense fallback={<p role="status">Carregando estúdio…</p>}>
            <SpeechStudio
            keyFieldRef={focusProviderKey}
            draft={studioDraft}
            isSpeaking={isSpeaking}
            isSynthesizing={isSynthesizing}
            isPaused={isPaused}
            onSpeak={speakFromStudio}
            onPause={handlePause}
            onResume={handleResume}
            onStop={handleStop}
            onExportClick={openAudioExport}
            pitch={pitch}
            setPitch={setPitch}
            rate={rate}
            setRate={setRate}
            volume={volume}
            setVolume={setVolume}
            audioFilter={audioFilter}
            setAudioFilter={setAudioFilter}
            expression={expression}
            setExpression={setExpression}
            availableVoices={availableVoices}
            selectedVoiceURI={selectedVoiceURI}
            setSelectedVoiceURI={setSelectedVoiceURI}
            activeWordIndex={activeWordIndex}
            wordsList={wordsList}
            ttsEngine={ttsEngine}
            setTtsEngine={setTtsEngine}
            groqCredentials={groqVault.credentials}
            activeGroqCredentialId={groqVault.activeId}
            invalidGroqCredentialIds={invalidGroqCredentialIds}
            onAddGroqCredential={addGroqCredential}
            onRemoveGroqCredential={removeGroqCredential}
            onSelectGroqCredential={selectGroqCredential}
            onGroqCredentialStateChange={handleGroqCredentialStateChange}
            groqVoice={groqVoice}
            setGroqVoice={setGroqVoice}
            groqModel={groqModel}
            setGroqModel={setGroqModel}
            groqServerConfigured={groqServerConfigured}
            ttsServerStatus={ttsServerStatus}
            ttsError={ttsError}
            onDismissTtsError={dismissTtsError}
            openaiApiKey={openaiApiKey}
            setOpenaiApiKey={setOpenaiApiKey}
            openaiVoice={openaiVoice}
            setOpenaiVoice={setOpenaiVoice}
            openaiModel={openaiModel}
            setOpenaiModel={setOpenaiModel}
            azureApiKey={azureApiKey}
            setAzureApiKey={setAzureApiKey}
            azureRegion={azureRegion}
            setAzureRegion={setAzureRegion}
            azureVoice={azureVoice}
            setAzureVoice={setAzureVoice}
            elevenlabsApiKey={elevenlabsApiKey}
            setElevenlabsApiKey={setElevenlabsApiKey}
            elevenlabsVoiceId={elevenlabsVoiceId}
            setElevenlabsVoiceId={setElevenlabsVoiceId}
            elevenlabsModelId={elevenlabsModelId}
            setElevenlabsModelId={setElevenlabsModelId}
            />
            </Suspense>
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="rv-chat-layout">
            <ConversationFace
              profile={activeProfile}
              currentMorph={currentMorph}
              expression={expression}
              isSpeaking={isSpeaking}
              audioLevel={audioLevel}
              activeWord={activeWord}
              spokenText={conversationUtterance}
              stage={conversationStage}
              presenting={presentRobot}
              onPresentingChange={setPresentRobot}
              onFullscreenVoiceTarget={setFullscreenVoiceTarget}
              appearance={conversationAppearance}
              onAppearanceChange={handleConversationAppearanceChange}
              faceOnly={faceOnlyMode}
              onFaceOnlyChange={setFaceOnlyMode}
              toolActivity={conversationToolActivity}
              latestPhoto={latestConversationPhoto}
              onDismissPhoto={() => setLatestConversationPhoto(null)}
              onSavePhoto={downloadCameraPhoto}
              className="order-first min-w-0 max-w-full xl:sticky xl:top-[5.75rem]"
            />
            <Suspense fallback={<div role="status" className="py-16 text-center text-sm text-slate-400">Carregando conversa por voz…</div>}>
              <VoiceChat
                fullscreenVoiceTarget={fullscreenVoiceTarget}
                groqCredentials={orderedGroqCredentials}
                onGroqCredentialStateChange={handleGroqCredentialStateChange}
                aiServerStatus={serverCapabilities?.ai}
                groqVoice={groqVoice}
                ttsServerStatus={ttsServerStatus}
                azureApiKey={azureApiKey}
                azureRegion={azureRegion}
                azureVoice={azureVoice}
                elevenlabsApiKey={elevenlabsApiKey}
                elevenlabsVoiceId={elevenlabsVoiceId}
                elevenlabsModelId={elevenlabsModelId}
                volume={volume}
                onOpenStudio={openStudioFromChat}
                onStageChange={handleConversationStageChange}
                onSpeechStart={handleConversationSpeechStart}
                onSpeechWord={handleConversationSpeechWord}
                onSpeechFrame={handleConversationSpeechFrame}
                onSpeechEnd={handleConversationSpeechEnd}
                onToolActivityChange={setConversationToolActivity}
                onPhotoCaptured={setLatestConversationPhoto}
                onVisualReset={resetConversationVisuals}
              />
            </Suspense>
          </div>
        )}

        {activeTab === 'profiles' && (
          <Suspense fallback={<div className="py-16 text-center text-sm text-slate-400">Carregando perfis...</div>}>
            <ProfileManager
              profiles={profiles}
              activeProfileId={activeProfileId}
              onSelectProfile={handleSelectProfile}
              onSaveProfile={handleSaveProfile}
              onDeleteProfile={handleDeleteProfile}
              onResetPresets={handleResetPresets}
            />
          </Suspense>
        )}

        {activeTab === 'history' && (
          <Suspense fallback={<div className="py-16 text-center text-sm text-slate-400">Carregando histórico...</div>}>
            <SpeechHistory
              history={history}
              onPlayHistoryItem={handlePlayHistoryItem}
              onExportWav={(item) => handleExportHistoryAudio(item, 'wav')}
              onExportMp3={(item) => handleExportHistoryAudio(item, 'mp3')}
              onToggleFavorite={(id) =>
                setHistory((prev) =>
                  prev.map((item) =>
                    item.id === id ? { ...item, favorite: !item.favorite } : item
                  )
                )
              }
              onDeleteItem={(id) => {
                setHistory((prev) => prev.filter((item) => item.id !== id));
                void deleteHistoryAudio(id).catch((error) => {
                  console.warn('Falha ao excluir o áudio do histórico.', error);
                  setAppNotice({ kind: 'error', message: 'A fala foi removida da lista, mas o áudio local não pôde ser apagado.' });
                });
              }}
              onClearHistory={() => {
                setHistory([]);
                void clearHistoryAudio().catch((error) => {
                  console.warn('Falha ao limpar os áudios do histórico.', error);
                  setAppNotice({ kind: 'error', message: 'A lista foi limpa, mas alguns áudios locais podem permanecer no navegador.' });
                });
              }}
            />
          </Suspense>
        )}

        {activeTab === 'lab' && (
          <div className="rv-lab-layout">
            <Suspense fallback={<div className="py-16 text-center text-sm text-slate-400">Carregando rosto...</div>}>
              <RobotFace
                profile={activeProfile}
                activeViseme={activeViseme}
                currentMorph={currentMorph}
                expression={expression}
                isSpeaking={isSpeaking}
                audioLevel={audioLevel}
                activeWord={activeWord}
                faceOnly={faceOnlyMode}
                onFaceOnlyChange={setFaceOnlyMode}
                className="min-w-0 max-w-full xl:sticky xl:top-[5.5rem] xl:min-h-[560px]"
                onEyeClick={() => {
                  setExpression((prev) => (prev === 'glitch' ? 'happy' : 'glitch'));
                  if (soundEffectsEnabled) playRobotBeep('glitch');
                }}
              />
            </Suspense>
            <Suspense fallback={<div className="py-16 text-center text-sm text-slate-400">Carregando laboratório...</div>}>
              <PhonemeLab
                activeViseme={activeViseme}
                currentMorph={currentMorph}
                onSelectViseme={handleSelectVisemeManual}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* Audio Export Modal */}
      {exportText !== null && (
        <Suspense fallback={null}>
          <AudioExportModal
            isOpen
            onClose={() => setExportText(null)}
            text={exportText}
            profile={activeProfile}
            pitch={pitch}
            rate={rate}
            audioFilter={audioFilter}
            ttsEngine={ttsEngine}
            groqCredentials={orderedGroqCredentials}
            onGroqCredentialStateChange={handleGroqCredentialStateChange}
            groqVoice={groqVoice}
            groqModel={groqModel}
            openaiApiKey={openaiApiKey}
            openaiVoice={openaiVoice}
            openaiModel={openaiModel}
            elevenlabsApiKey={elevenlabsApiKey}
            elevenlabsVoiceId={elevenlabsVoiceId}
            elevenlabsModelId={elevenlabsModelId}
            azureApiKey={azureApiKey}
            azureRegion={azureRegion}
            azureVoice={azureVoice}
          />
        </Suspense>
      )}
      {projectDownloadMessage && (
        <div
          role={projectDownloadFailed ? 'alert' : 'status'}
          aria-live={projectDownloadFailed ? 'assertive' : 'polite'}
          className={`rv-download-status backdrop-blur-xl ${projectDownloadFailed ? 'border-rose-500/30 text-rose-200' : 'border-emerald-500/25 text-emerald-100'}`}
        >
          <span className="min-w-0 flex-1 break-all leading-relaxed sm:break-words">{projectDownloadMessage}</span>
          <div className="flex shrink-0 items-center gap-2">
            {projectDownloadRetryUrl && (
              <a
                href={projectDownloadRetryUrl}
                download
                className="rv-download-retry"
              >
                Download direto
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setProjectDownloadMessage('');
                setProjectDownloadRetryUrl('');
              }}
              className="rv-download-dismiss"
              aria-label="Fechar aviso do download"
            >
              ×
            </button>
          </div>
        </div>
      )}
      {!projectDownloadMessage && appNotice && (
        <div
          role={appNotice.kind === 'error' ? 'alert' : 'status'}
          className={`rv-toast ${appNotice.kind === 'error' ? 'border-rose-500/30 text-rose-200' : 'border-emerald-500/25 text-emerald-200'}`}
        >
          {appNotice.message}
        </div>
      )}
    </div>
    </Economy.Provider>
  );
}
