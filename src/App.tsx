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
import {
  VISEME_TARGETS,
  wordToVisemes,
  TimedViseme,
} from './utils/phonemeEngine';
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
import { estimateSpeechDurationMs, listPortugueseVoices } from './utils/browserSpeech';
import {
  canSaveProjectToLocalDownloads,
  createProjectDownloadRequest,
  monitorProjectDownload,
  PROJECT_DOWNLOAD_PATH,
  saveProjectToLocalDownloads,
} from './utils/projectDownload';
import type { ProjectDownloadStage } from './utils/projectDownload';
import { REPOSITORY } from './utils/siteLinks';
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

  // Dedicated AI Audio Controller instance with Web Audio Analyser
  const aiAudioControllerRef = useRef<AIAudioController>(new AIAudioController());
  const speechTimelineRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const fallbackTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const webSpeechStartGuardRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webSpeechEndGuardRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const speechStartRef = useRef<number>(0);
  const conversationWordsRef = useRef<string[]>([]);
  const ttsOperationSequenceRef = useRef(0);
  const ttsAbortControllerRef = useRef<AbortController | null>(null);
  const handleSpeakRef = useRef<((script: string) => Promise<void>) | null>(null);
  const manualVisemeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimeline = useCallback(() => {
    speechTimelineRef.current.forEach(clearTimeout);
    speechTimelineRef.current = [];
  }, []);

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const clearWebSpeechGuards = useCallback(() => {
    if (webSpeechStartGuardRef.current !== null) clearTimeout(webSpeechStartGuardRef.current);
    if (webSpeechEndGuardRef.current !== null) clearTimeout(webSpeechEndGuardRef.current);
    webSpeechStartGuardRef.current = null;
    webSpeechEndGuardRef.current = null;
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

  const handleConversationStageChange = useCallback((stage: ConversationStage) => {
    setConversationStage(stage);
    if (stage === 'acquiring') {
      setConversationUtterance('');
      setIsSynthesizing(true);
      setIsSpeaking(false);
      setExpression('focused');
      setActiveWord('Abrindo microfone...');
      setActiveViseme('REST');
      setAudioLevel(0.05);
    } else if (stage === 'listening') {
      setConversationUtterance('');
      setIsSynthesizing(false);
      setIsSpeaking(false);
      setExpression('focused');
      setActiveWord('Ouvindo...');
      setActiveViseme('REST');
      setAudioLevel(0.12);
    } else if (stage === 'ready') {
      setIsSynthesizing(false);
      setIsSpeaking(false);
      setExpression('focused');
      setActiveWord('Fala pronta');
      setActiveViseme('REST');
      setAudioLevel(0);
    } else if (stage === 'transcribing') {
      setIsSynthesizing(true);
      setExpression('thinking');
      setActiveWord('Transcrevendo...');
      setActiveViseme('REST');
      setAudioLevel(0.08);
    } else if (stage === 'thinking') {
      setIsSynthesizing(true);
      setExpression('thinking');
      setActiveWord('Pensando...');
      setActiveViseme('REST');
      setAudioLevel(0.08);
    } else if (stage === 'idle') {
      setConversationUtterance('');
      setIsSynthesizing(false);
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveWord('');
      setActiveWordIndex(-1);
      setActiveViseme('REST');
      setAudioLevel(0);
      setExpression(activeProfile.defaultExpression);
    }
  }, [activeProfile.defaultExpression]);

  const handleConversationSpeechStart = useCallback((spokenText: string) => {
    const words = spokenText.split(/\s+/u).filter(Boolean);
    setConversationUtterance(spokenText);
    conversationWordsRef.current = words;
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

  const handleConversationSpeechEnd = useCallback(() => {
    conversationWordsRef.current = [];
    setConversationUtterance('');
    setIsSpeaking(false);
    setIsSynthesizing(false);
    setIsPaused(false);
    setActiveViseme('REST');
    setAudioLevel(0);
    setActiveWord('');
    setActiveWordIndex(-1);
    setExpression(activeProfile.defaultExpression);
  }, [activeProfile.defaultExpression]);

  useEffect(() => {
    return () => {
      ttsOperationSequenceRef.current += 1;
      ttsAbortControllerRef.current?.abort();
      speechTimelineRef.current.forEach(clearTimeout);
      if (fallbackTimerRef.current !== null) clearInterval(fallbackTimerRef.current);
      clearWebSpeechGuards();
      if (manualVisemeTimerRef.current !== null) clearTimeout(manualVisemeTimerRef.current);
      aiAudioControllerRef.current.destroy();
      window.speechSynthesis?.cancel();
    };
  }, []);

  // Sync profile settings when changing active profile
  const handleSelectProfile = useCallback((profile: AvatarProfile) => {
    setActiveProfileId(profile.id);
    setPitch(profile.pitch);
    setRate(profile.rate);
    setVolume(profile.volume);
    setAudioFilter(profile.audioFilter);
    setExpression(profile.defaultExpression);
    setSelectedVoiceURI(profile.voiceURI || '');
    if (soundEffectsEnabled) playRobotBeep('power_on');
  }, [soundEffectsEnabled]);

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
      const nextMorph: VisemeMorphTarget = {
        openY: from.openY + (to.openY - from.openY) * lerpSpeed,
        scaleX: from.scaleX + (to.scaleX - from.scaleX) * lerpSpeed,
        roundness: from.roundness + (to.roundness - from.roundness) * lerpSpeed,
        curve: from.curve + (to.curve - from.curve) * lerpSpeed,
        teeth: from.teeth + (to.teeth - from.teeth) * lerpSpeed,
        glowBoost: from.glowBoost + (to.glowBoost - from.glowBoost) * lerpSpeed,
      };

      const remainingDifference = Math.max(
        Math.abs(to.openY - nextMorph.openY),
        Math.abs(to.scaleX - nextMorph.scaleX),
        Math.abs(to.roundness - nextMorph.roundness),
        Math.abs(to.curve - nextMorph.curve),
        Math.abs(to.teeth - nextMorph.teeth),
        Math.abs(to.glowBoost - nextMorph.glowBoost),
      );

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

  // Unified Speak Handler: Groq Orpheus / OpenAI / ElevenLabs / WebSpeech API
  const handleSpeak = useCallback(async (script: string) => {
    const cleanText = script.trim();
    if (!cleanText) return;
    // A liberação precisa começar no mesmo gesto do usuário. Aguardar aqui pode
    // fazer Safari/Chrome perderem a ativação e silenciarem o áudio depois.
    void aiAudioControllerRef.current.unlock();
    try {
      window.speechSynthesis?.resume();
    } catch {
      // A tentativa de síntese abaixo exibirá um diagnóstico específico.
    }
    ttsOperationSequenceRef.current += 1;
    const operationId = ttsOperationSequenceRef.current;
    ttsAbortControllerRef.current?.abort();
    const abortController = new AbortController();
    ttsAbortControllerRef.current = abortController;
    const operationIsCurrent = () => (
      operationId === ttsOperationSequenceRef.current && !abortController.signal.aborted
    );

    aiAudioControllerRef.current.stop();
    if (window.speechSynthesis?.speaking || window.speechSynthesis?.pending) {
      window.speechSynthesis.cancel();
    }
    setTtsError('');

    if (soundEffectsEnabled) playRobotBeep('beep');

    clearTimeline();
    clearFallbackTimer();
    clearWebSpeechGuards();
    if (manualVisemeTimerRef.current !== null) {
      clearTimeout(manualVisemeTimerRef.current);
      manualVisemeTimerRef.current = null;
    }
    const parsedWords = cleanText.split(/\s+/).filter(Boolean);
    setStudioUtterance(cleanText);
    setWordsList(parsedWords);
    setActiveWordIndex(-1);
    setActiveWord('');
    setIsPaused(false);
    speechStartRef.current = Date.now();

    let cloudFallbackScheduled = false;
    const retryWithConfiguredCloudVoice = (reason: string): boolean => {
      if (cloudFallbackScheduled || !operationIsCurrent()) return cloudFallbackScheduled;
      const fallbackEngine: TTSEngineType | null = (azureApiKey.trim() || ttsServerStatus?.azure)
        ? 'azure'
        : (elevenlabsApiKey.trim() || ttsServerStatus?.elevenlabs)
          ? 'elevenlabs'
          : (openaiApiKey.trim() || ttsServerStatus?.openai)
            ? 'openai'
            : null;
      if (!fallbackEngine) return false;

      cloudFallbackScheduled = true;
      clearWebSpeechGuards();
      clearFallbackTimer();
      clearTimeline();
      setIsSpeaking(false);
      setActiveViseme('REST');
      setAudioLevel(0);
      setTtsEngine(fallbackEngine);
      setTtsError(`${reason} Tentando automaticamente a voz ${fallbackEngine === 'azure' ? 'Azure' : fallbackEngine === 'elevenlabs' ? 'ElevenLabs' : 'OpenAI'}…`);
      window.setTimeout(() => {
        if (operationIsCurrent()) void handleSpeakRef.current?.(cleanText);
      }, 120);
      return true;
    };

    // 1. External AI Engine (Groq / Azure / OpenAI / ElevenLabs)
    if (ttsEngine !== 'webspeech') {
      setIsSynthesizing(true);
      try {
        let audioBlob: Blob;
        let voiceLabel = '';
        let langLabel = 'pt-BR';

        if (ttsEngine === 'groq') {
          audioBlob = await synthesizeGroqAudio({
            credentials: orderedGroqCredentials,
            onCredentialStateChange: handleGroqCredentialStateChange,
            model: groqModel,
            voice: groqVoice,
            input: cleanText,
            speed: rate,
            signal: abortController.signal,
          });
          voiceLabel = `Groq Orpheus: ${groqVoice}`;
          langLabel = groqModel.includes('arabic') ? 'ar-SA' : 'en-US';
        } else if (ttsEngine === 'azure') {
          audioBlob = await synthesizeAzureAudio({
            apiKey: azureApiKey,
            region: azureRegion,
            voice: azureVoice,
            input: cleanText,
            speed: rate,
            signal: abortController.signal,
          });
          voiceLabel = `Azure Neural: ${azureVoice.replace(/^pt-BR-|Neural$/gu, '')}`;
          langLabel = 'pt-BR';
        } else if (ttsEngine === 'openai') {
          audioBlob = await synthesizeOpenAIAudio({
            apiKey: openaiApiKey,
            model: openaiModel,
            voice: openaiVoice,
            input: cleanText,
            speed: rate,
            signal: abortController.signal,
          });
          voiceLabel = `OpenAI: ${openaiVoice} (PT-BR)`;
          langLabel = 'pt-BR';
        } else {
          // ElevenLabs
          audioBlob = await synthesizeElevenLabsAudio({
            apiKey: elevenlabsApiKey,
            voiceId: elevenlabsVoiceId,
            text: cleanText,
            modelId: elevenlabsModelId,
            signal: abortController.signal,
          });
          voiceLabel = `ElevenLabs: ${elevenlabsModelId}`;
          langLabel = 'pt-BR';
        }

        if (!operationIsCurrent()) return;

        if (audioFilter !== 'natural') {
          const decodedAudio = await audioBlobToBuffer(audioBlob);
          if (!operationIsCurrent()) return;
          const filteredAudio = await applyAudioFilter(decodedAudio, audioFilter);
          if (!operationIsCurrent()) return;
          audioBlob = await audioBufferToWavBlob(filteredAudio);
        }

        const audioUrl = URL.createObjectURL(audioBlob);
        let lastWordIndex = -1;

        await aiAudioControllerRef.current.play({
          audioUrl,
          volume,
          onPlay: () => {
            if (!operationIsCurrent()) return;
            setIsSynthesizing(false);
            setIsSpeaking(true);
            setIsPaused(false);
          },
          onFrame: (level, viseme, progress) => {
            if (!operationIsCurrent()) return;
            const now = performance.now();
            if (viseme !== lastVisualVisemeRef.current || now - lastVisualFrameAtRef.current >= 45) {
              lastVisualFrameAtRef.current = now;
              lastVisualVisemeRef.current = viseme;
              setAudioLevel(level);
              setActiveViseme(viseme);
            }
            if (parsedWords.length > 0 && Number.isFinite(progress)) {
              const nextWordIndex = Math.min(parsedWords.length - 1, Math.floor(Math.max(0, progress) * parsedWords.length));
              if (nextWordIndex !== lastWordIndex) {
                lastWordIndex = nextWordIndex;
                setActiveWordIndex(nextWordIndex);
                setActiveWord(parsedWords[nextWordIndex] || '');
              }
            }
          },
          onEnded: (audioDurationSec) => {
            if (!operationIsCurrent()) return;
            setIsSynthesizing(false);
            setIsSpeaking(false);
            setIsPaused(false);
            setActiveViseme('REST');
            setAudioLevel(0);
            setActiveWord('');
            setActiveWordIndex(-1);

            const durationSec = Number.isFinite(audioDurationSec)
              ? Number(audioDurationSec.toFixed(1))
              : Number(((Date.now() - speechStartRef.current) / 1000).toFixed(1));
            const historyItem: SpeechHistoryItem = {
              id: `hist-${Date.now()}`,
              text: cleanText,
              timestamp: Date.now(),
              durationSec: Math.max(0.5, durationSec),
              profileId: activeProfile.id,
              profileName: activeProfile.name,
              voiceName: voiceLabel,
              lang: langLabel,
              pitch,
              rate,
              volume,
              audioFilter,
              ttsEngine,
              voiceId: ttsEngine === 'groq'
                ? groqVoice
                : ttsEngine === 'azure'
                  ? azureVoice
                : ttsEngine === 'openai'
                  ? openaiVoice
                  : elevenlabsVoiceId,
              modelId: ttsEngine === 'groq'
                ? groqModel
                : ttsEngine === 'azure'
                  ? azureRegion
                : ttsEngine === 'openai'
                  ? openaiModel
                  : elevenlabsModelId,
              hasStoredAudio: false,
            };
            prependHistoryItem(historyItem);
            void saveHistoryAudio(historyItem.id, audioBlob)
              .then(() => {
                setHistory((previous) => previous.map((item) => (
                  item.id === historyItem.id ? { ...item, hasStoredAudio: true } : item
                )));
              })
              .catch((storageError) => {
                console.warn('Não foi possível preservar o áudio original no histórico.', storageError);
              });
          },
          onError: (err) => {
            if (!operationIsCurrent()) return;
            console.error('Audio playback error', err);
            setTtsError('O áudio foi gerado, mas o navegador não conseguiu reproduzi-lo. Tente novamente.');
            setIsSynthesizing(false);
            setIsSpeaking(false);
            setIsPaused(false);
            setActiveViseme('REST');
            setAudioLevel(0);
            setActiveWord('');
            setActiveWordIndex(-1);
          },
        });

      } catch (err: unknown) {
        if (!operationIsCurrent()) return;
        console.error('TTS Synthesis error', err);
        setTtsError(err instanceof Error ? err.message : 'Falha na conexão com o serviço de voz.');
        setIsSynthesizing(false);
        setIsSpeaking(false);
        setIsPaused(false);
        setActiveViseme('REST');
        setAudioLevel(0);
        setActiveWord('');
        setActiveWordIndex(-1);
      }
      return;
    }

    // 2. Web Speech API (Navegador nativo)
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      if (retryWithConfiguredCloudVoice('Este navegador não oferece voz do sistema.')) return;
      setTtsError('Este navegador não oferece voz do sistema e nenhuma voz em nuvem está configurada.');
      setIsSpeaking(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = 'pt-BR';
    currentUtteranceRef.current = utterance;

    if (selectedVoiceURI) {
      const selectedVoice = availableVoices.find((v) => v.voiceURI === selectedVoiceURI);
      if (selectedVoice) {
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang.replace(/_/g, '-');
      }
    }

    utterance.pitch = pitch;
    utterance.rate = rate;
    utterance.volume = volume;

    let fallbackSuppressedUntil = 0;
    let webSpeechStarted = false;
    utterance.onboundary = (e: SpeechSynthesisEvent) => {
      if (!operationIsCurrent()) return;
      if (e.name === 'word') {
        const charIdx = e.charIndex;
        let currentIdx = 0;
        let charCounter = 0;
        for (let i = 0; i < parsedWords.length; i++) {
          const w = parsedWords[i];
          const wordPos = cleanText.indexOf(w, charCounter);
          if (wordPos <= charIdx) {
            currentIdx = i;
            charCounter = wordPos + w.length;
          } else {
            break;
          }
        }

        setActiveWordIndex(currentIdx);
        const currentWordText = parsedWords[currentIdx] || '';
        setActiveWord(currentWordText);

        clearTimeline();
        const estimatedWordDur = Math.max(160, Math.min(800, (currentWordText.length * 70) / rate));
        fallbackSuppressedUntil = Date.now() + estimatedWordDur;
        const visemeSequence = wordToVisemes(currentWordText, estimatedWordDur);

        let accumulatedTime = 0;
        visemeSequence.forEach((item: TimedViseme) => {
          const timeout = setTimeout(() => {
            if (!operationIsCurrent()) return;
            setActiveViseme(item.viseme);
            setAudioLevel(item.viseme === 'REST' ? 0.1 : 0.4 + Math.random() * 0.5);
          }, accumulatedTime);
          speechTimelineRef.current.push(timeout);
          accumulatedTime += item.durationMs;
        });
      }
    };

    utterance.onstart = () => {
      if (!operationIsCurrent()) return;
      webSpeechStarted = true;
      if (webSpeechStartGuardRef.current !== null) clearTimeout(webSpeechStartGuardRef.current);
      webSpeechStartGuardRef.current = null;
      webSpeechEndGuardRef.current = setTimeout(() => {
        if (!operationIsCurrent()) return;
        window.speechSynthesis.cancel();
        setTtsError('A voz do navegador parou de responder. Escolha outra voz brasileira ou tente novamente.');
        setIsSpeaking(false);
        setActiveViseme('REST');
        setAudioLevel(0);
      }, Math.min(120_000, Math.max(12_000, estimateSpeechDurationMs(cleanText, rate) * 2 + 5_000)));
      setIsSpeaking(true);
      setIsPaused(false);
      fallbackTimerRef.current = setInterval(() => {
        if (!operationIsCurrent()) {
          clearFallbackTimer();
          return;
        }
        if (!window.speechSynthesis.speaking) {
          clearFallbackTimer();
          return;
        }
        if (Date.now() < fallbackSuppressedUntil) return;

        const dynamicVisemes: VisemeType[] = ['AA', 'EE', 'OO', 'TH_SZ', 'FV', 'MBP'];
        setActiveViseme((previous) => {
          const alternatives = dynamicVisemes.filter((viseme) => viseme !== previous);
          return alternatives[Math.floor(Math.random() * alternatives.length)] || 'AA';
        });
        setAudioLevel(0.3 + Math.random() * 0.6);
      }, 120);
    };

    utterance.onend = () => {
      if (!operationIsCurrent()) return;
      clearWebSpeechGuards();
      clearFallbackTimer();
      clearTimeline();
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveViseme('REST');
      setAudioLevel(0);
      setActiveWord('');
      setActiveWordIndex(-1);

      const durationSec = Number(((Date.now() - speechStartRef.current) / 1000).toFixed(1));
      const historyItem: SpeechHistoryItem = {
        id: `hist-${Date.now()}`,
        text: cleanText,
        timestamp: Date.now(),
        durationSec: Math.max(0.5, durationSec),
        profileId: activeProfile.id,
        profileName: activeProfile.name,
        voiceName: utterance.voice?.name || 'Voz Padrão',
        lang: utterance.voice?.lang || 'pt-BR',
        pitch,
        rate,
        volume,
        audioFilter,
        ttsEngine: 'webspeech',
        voiceId: utterance.voice?.voiceURI || selectedVoiceURI,
        hasStoredAudio: false,
      };

      prependHistoryItem(historyItem);
    };

    utterance.onerror = (e) => {
      if (!operationIsCurrent()) return;
      console.warn('Speech synthesis error', e);
      clearFallbackTimer();
      clearTimeline();
      clearWebSpeechGuards();
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveViseme('REST');
      setAudioLevel(0);
      setActiveWord('');
      setActiveWordIndex(-1);
      if (webSpeechStarted || !retryWithConfiguredCloudVoice('A voz selecionada não iniciou.')) {
        setTtsError('A voz do navegador foi interrompida. Selecione outra voz brasileira e tente novamente.');
      }
    };

    webSpeechStartGuardRef.current = setTimeout(() => {
      if (!operationIsCurrent() || webSpeechStarted) return;
      const recovered = retryWithConfiguredCloudVoice('A voz selecionada não iniciou.');
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      setActiveViseme('REST');
      setAudioLevel(0);
      if (!recovered) setTtsError('A voz selecionada não iniciou. Escolha outra voz brasileira e toque em falar novamente.');
    }, 4_000);
    if (operationIsCurrent()) window.speechSynthesis.speak(utterance);
  }, [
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
    if (ttsEngine !== 'webspeech') {
      aiAudioControllerRef.current.pause();
      setIsPaused(true);
      setActiveViseme('REST');
      setAudioLevel(0);
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      setActiveViseme('REST');
      setAudioLevel(0);
    }
  }, [ttsEngine]);

  const handleResume = useCallback(async () => {
    if (ttsEngine !== 'webspeech') {
      try {
        await aiAudioControllerRef.current.resume();
        setIsPaused(false);
      } catch (error) {
        console.error('Não foi possível retomar o áudio.', error);
        setTtsError('O navegador bloqueou a retomada do áudio. Toque em falar para tentar novamente.');
      }
      return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    }
  }, [ttsEngine]);

  const handleStop = useCallback(() => {
    ttsOperationSequenceRef.current += 1;
    ttsAbortControllerRef.current?.abort();
    ttsAbortControllerRef.current = null;
    aiAudioControllerRef.current.stop();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    clearTimeline();
    clearFallbackTimer();
    clearWebSpeechGuards();
    if (manualVisemeTimerRef.current !== null) {
      clearTimeout(manualVisemeTimerRef.current);
      manualVisemeTimerRef.current = null;
    }
    setIsSynthesizing(false);
    setIsSpeaking(false);
    setIsPaused(false);
    setActiveViseme('REST');
    setAudioLevel(0);
    setActiveWord('');
    setActiveWordIndex(-1);
    setExpression(activeProfile.defaultExpression);
  }, [activeProfile.defaultExpression, clearTimeline, clearFallbackTimer, clearWebSpeechGuards]);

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
    ? REPOSITORY + '/releases/latest/download/RoboVoice-fontes.zip'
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
    await aiAudioControllerRef.current.unlock();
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
      if (storedAudio) {
        const operationId = ttsOperationSequenceRef.current + 1;
        ttsOperationSequenceRef.current = operationId;
        const parsedWords = item.text.split(/\s+/u).filter(Boolean);
        setWordsList(parsedWords);
        setIsSynthesizing(false);
        setIsSpeaking(true);
        speechStartRef.current = Date.now();
        let lastWordIndex = -1;
        await aiAudioControllerRef.current.play({
          audioUrl: URL.createObjectURL(storedAudio),
          volume: item.volume ?? matchedProfile?.volume ?? volume,
          onPlay: () => {
            if (operationId !== ttsOperationSequenceRef.current) return;
            setIsSpeaking(true);
            setExpression('talking');
          },
          onFrame: (level, viseme, progress) => {
            if (operationId !== ttsOperationSequenceRef.current) return;
            setAudioLevel(level);
            setActiveViseme(viseme);
            const wordIndex = Math.min(parsedWords.length - 1, Math.max(0, Math.floor(progress * parsedWords.length)));
            if (wordIndex !== lastWordIndex && parsedWords[wordIndex]) {
              lastWordIndex = wordIndex;
              setActiveWordIndex(wordIndex);
              setActiveWord(parsedWords[wordIndex]);
            }
          },
          onEnded: () => {
            if (operationId !== ttsOperationSequenceRef.current) return;
            setIsSpeaking(false);
            setActiveViseme('REST');
            setAudioLevel(0);
            setActiveWord('');
            setActiveWordIndex(-1);
            setExpression(matchedProfile?.defaultExpression || activeProfile.defaultExpression);
          },
          onError: () => {
            if (operationId !== ttsOperationSequenceRef.current) return;
            setIsSpeaking(false);
            setActiveViseme('REST');
            setAudioLevel(0);
            setActiveWord('');
            setActiveWordIndex(-1);
            setTtsError('O áudio original do histórico não pôde ser reproduzido.');
          },
        });
        return;
      }
    } catch (storageError) {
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
      void handleSpeakRef.current?.(item.text);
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
    setActiveProfileId(savedProfile.id);
    setPitch(savedProfile.pitch);
    setRate(savedProfile.rate);
    setVolume(savedProfile.volume);
    setAudioFilter(savedProfile.audioFilter);
    setExpression(savedProfile.defaultExpression);
    setSelectedVoiceURI(savedProfile.voiceURI || '');
    if (soundEffectsEnabled) playRobotBeep('success');
  };

  const handleDeleteProfile = (profileId: string) => {
    const remainingProfiles = profiles.filter((profile) => profile.id !== profileId);
    const safeProfiles = remainingProfiles.length > 0 ? remainingProfiles : PRESET_AVATARS;
    setProfiles(safeProfiles);
    if (activeProfileId === profileId) {
      const fallbackProfile = safeProfiles[0];
      setActiveProfileId(fallbackProfile.id);
      setPitch(fallbackProfile.pitch);
      setRate(fallbackProfile.rate);
      setVolume(fallbackProfile.volume);
      setAudioFilter(fallbackProfile.audioFilter);
      setExpression(fallbackProfile.defaultExpression);
      setSelectedVoiceURI(fallbackProfile.voiceURI || '');
    }
    if (soundEffectsEnabled) playRobotBeep('click');
  };

  const handleResetPresets = () => {
    setProfiles(PRESET_AVATARS);
    const fallbackProfile = PRESET_AVATARS[0];
    setActiveProfileId(fallbackProfile.id);
    setPitch(fallbackProfile.pitch);
    setRate(fallbackProfile.rate);
    setVolume(fallbackProfile.volume);
    setAudioFilter(fallbackProfile.audioFilter);
    setExpression(fallbackProfile.defaultExpression);
    setSelectedVoiceURI(fallbackProfile.voiceURI || '');
    if (soundEffectsEnabled) playRobotBeep('power_on');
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
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 opacity-70 [background-image:linear-gradient(rgba(255,255,255,.018)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.018)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:linear-gradient(to_bottom,black,transparent_78%)]" />
      <a href="#main-content" className="sr-only z-[10000] rounded-lg bg-cyan-400 px-4 py-2 font-bold text-black focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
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
          <div className="rv-studio-layout grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(340px,0.72fr)_minmax(0,1.28fr)] 2xl:gap-7">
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
          <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(300px,0.64fr)_minmax(0,1.36fr)] 2xl:gap-7">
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
          <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(380px,0.86fr)_minmax(0,1.14fr)] 2xl:gap-7">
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
          className={`fixed bottom-4 left-1/2 z-[900] flex w-[min(42rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-3 rounded-2xl border bg-[#101418]/98 px-4 py-3 text-xs shadow-2xl backdrop-blur-xl sm:flex-row sm:items-center ${projectDownloadFailed ? 'border-rose-500/30 text-rose-200' : 'border-emerald-500/25 text-emerald-100'}`}
        >
          <span className="min-w-0 flex-1 break-all leading-relaxed sm:break-words">{projectDownloadMessage}</span>
          <div className="flex shrink-0 items-center gap-2">
            {projectDownloadRetryUrl && (
              <a
                href={projectDownloadRetryUrl}
                download
                className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 font-bold text-emerald-200 transition hover:bg-emerald-400/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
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
              className="h-9 w-9 rounded-lg border border-white/10 text-base text-slate-400 transition hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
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
          className={`fixed bottom-4 left-1/2 z-[900] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border bg-[#101418] px-4 py-3 text-xs shadow-2xl ${appNotice.kind === 'error' ? 'border-rose-500/30 text-rose-200' : 'border-emerald-500/25 text-emerald-200'}`}
        >
          {appNotice.message}
        </div>
      )}
    </div>
    </Economy.Provider>
  );
}
