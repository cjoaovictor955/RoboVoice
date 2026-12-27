import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AudioLines,
  Bot,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  LoaderCircle,
  Mic,
  Radio,
  Repeat2,
  Search,
  Send,
  Square,
  Trash2,
  User,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { WorkspaceHeading } from './WorkspaceHeading';
import {
  GROQ_MAX_MESSAGE_CHARS,
  GROQ_TRANSCRIPTION_MODEL,
  GROQ_TRANSCRIPTION_MODELS,
  GroqChatMessage,
  normalizeGroqChatMessages,
} from '../utils/groqChatConfig';
import { transcribeGroqVoice } from '../utils/groqVoiceChat';
import { GROQ_ENGLISH_MODEL, isGroqVoiceCompatible } from '../utils/groqConfig';
import {
  synthesizeAzureAudio,
  synthesizeElevenLabsAudio,
  synthesizeGroqAudio,
} from '../utils/ttsService';
import type { AIProviderServerStatus, TtsServerStatus } from '../utils/serverCapabilities';
import { AIAudioController } from '../utils/aiAudioPlayer';
import { loadBrowserAudioCore } from '../utils/browserAudioCore';
import { CaptureStage, VoiceCapture } from '../utils/voiceCapture';
import { takeCodePoints } from '../utils/unicodeText';
import { InterruptedVoiceError, playSpeechAudio, playSystemVoice, type SpeechEvents } from '../utils/speechPlayback';
import {
  listPortugueseVoices,
  prepareTextForSpeech,
  selectReplayVoice,
} from '../utils/browserSpeech';
import { microphoneCapabilityError } from '../utils/voiceRuntime';
import { GroqProxyError } from '../utils/groqCredentials';
import type { GroqCredential, GroqCredentialAttemptState } from '../utils/groqCredentials';
import {
  AI_MAX_TOOL_ROUNDS,
  AIToolRound,
  AIToolResult,
  AssistantPreferences,
  getAIModel,
  getAIProvider,
  loadAssistantPreferences,
  saveAssistantPreferences,
} from '../utils/aiProviders';
import {
  WebSearchResult,
  prepareAIReply,
  searchWebWithBrave,
} from '../utils/aiChat';
import {
  ExternalCredentialProviderId,
  MAX_PROVIDER_CREDENTIALS,
  ProviderCredentialAttemptState,
  ProviderCredentialVault,
  createProviderCredential,
  loadProviderCredentialVault,
  normalizeProviderApiKey,
  orderProviderCredentials,
  saveProviderCredentialVault,
  validateProviderApiKey,
} from '../utils/providerCredentials';
import {
  CapturedCameraPhoto,
  ConversationToolActivity,
  requestCameraPhoto,
  downloadCameraPhoto,
} from '../utils/cameraCapture';
import { AssistantSettings, type CredentialVaultActions, settingsUnavailable } from './AssistantSettings';
import { ConfirmDialog } from './ConfirmDialog';
import {
  createLocalDemoReply,
  describeBrowserRecognitionError,
  getBrowserSpeechRecognitionConstructor,
} from '../utils/tabletVoice';

export type ConversationStage = CaptureStage | 'idle' | 'thinking' | 'speaking';
const VOICE_OUTPUTS = {
  'browser-ptbr': { name: 'Voz do sistema' },
  'azure-ptbr': { name: 'Azure Speech', studio: 'azure' },
  'elevenlabs-flash': { name: 'ElevenLabs', studio: 'elevenlabs' },
  'groq-orpheus': { name: 'Groq Orpheus', studio: 'groq' },
} as const;
export type ChatVoiceOutputs = typeof VOICE_OUTPUTS;
type VoiceOutput = keyof ChatVoiceOutputs;
const ChatVoiceSettings = React.lazy(() => import('./ChatVoiceSettings').catch(settingsUnavailable));

interface ConversationOperation {
  id: number;
  controller: AbortController;
}

interface WebSearchBatch {
  id: string;
  query: string;
  results: WebSearchResult[];
}

const EXTERNAL_CREDENTIAL_PROVIDERS: readonly ExternalCredentialProviderId[] = [
  'cerebras',
  'openrouter',
  'gemini',
  'brave',
];

const EMPTY_AI_STATUS: AIProviderServerStatus = {
  groq: false, cerebras: false, openrouter: false, gemini: false, brave: false,
};

function loadExternalCredentialVaults(): Record<ExternalCredentialProviderId, ProviderCredentialVault> {
  return Object.fromEntries(EXTERNAL_CREDENTIAL_PROVIDERS.map((provider) => [
    provider,
    loadProviderCredentialVault({
      getItem: (key) => sessionStorage.getItem(key),
      setItem: (key, value) => sessionStorage.setItem(key, value),
      removeItem: (key) => sessionStorage.removeItem(key),
    }, provider),
  ])) as Record<ExternalCredentialProviderId, ProviderCredentialVault>;
}

interface VoiceChatProps extends SpeechEvents {
  fullscreenVoiceTarget?: HTMLDivElement | null;
  presenting?: boolean;
  availableVoices: SpeechSynthesisVoice[];
  groqCredentials: GroqCredential[];
  onGroqCredentialStateChange?: (state: GroqCredentialAttemptState) => void;
  aiServerStatus?: AIProviderServerStatus;
  groqVoice: string;
  ttsServerStatus: TtsServerStatus | null;
  azureApiKey: string;
  azureRegion: string;
  azureVoice: string;
  elevenlabsApiKey: string;
  elevenlabsVoiceId: string;
  elevenlabsModelId: string;
  volume: number;
  onOpenStudio: (provider?: 'groq' | 'azure' | 'elevenlabs') => void;
  onStageChange?: (stage: ConversationStage) => void;
  onMessageField: (field: HTMLInputElement | null) => void;
  onToolActivityChange?: (activity: ConversationToolActivity) => void;
  onPhotoCaptured?: (photo: CapturedCameraPhoto) => void;
  onVisualReset?: () => void;
}

const STAGE_LABELS: Record<ConversationStage, string> = {
  idle: 'Pronta para conversar',
  acquiring: 'Abrindo o microfone...',
  listening: 'Ouvindo você...',
  ready: 'Microfone fechado. Toque em Enviar para responder.',
  transcribing: 'Transformando voz em texto...',
  thinking: 'Pensando na resposta...',
  speaking: 'Respondendo em voz alta...',
};

const COMPACT_STAGE_LABELS: Record<ConversationStage, string> = {
  idle: 'Voltando a ouvir',
  acquiring: 'Abrindo microfone',
  listening: 'Ouvindo',
  ready: 'Fala pronta',
  transcribing: 'Transcrevendo',
  thinking: 'Pensando',
  speaking: 'Respondendo',
};

const SAVED_CONVERSATION_KEY = 'robovoice_saved_conversation_v1';
const SOUND_CHECK_GREETING = 'Oi! Eu sou a Aura, do CEP Bairro da Juventude. Como posso ajudar?';
const CONTINUOUS_KEY = 'robovoice_continuous_listening';
const BROWSER_VOICE_KEY = 'robovoice_chat_browser_voice';
const VOICE_PACE_KEY = 'robovoice_chat_voice_pace';
const REPLY_RESTART_DELAY_MS = 600;
const SILENCE_RETRY_DELAY_MS = 1_000;

type VoicePreference = typeof CONTINUOUS_KEY | typeof BROWSER_VOICE_KEY | typeof VOICE_PACE_KEY;

function readVoicePreference(key: VoicePreference) {
  try { return localStorage.getItem(key) || ''; }
  catch { return ''; }
}

function saveVoicePreference(key: VoicePreference, value: string | number | boolean) {
  try { localStorage.setItem(key, String(value)); }
  catch { /* Sem armazenamento, a preferência continua ativa na sessão. */ }
}

function loadSavedConversation(autoSave: boolean): GroqChatMessage[] {
  if (!autoSave) return [];
  try {
    return normalizeGroqChatMessages(JSON.parse(localStorage.getItem(SAVED_CONVERSATION_KEY) || '[]'));
  } catch {
    return [];
  }
}

function MessageForm({ inputRef, onMessageField, stage, send }: {
  onMessageField: VoiceChatProps['onMessageField'];
  inputRef: React.RefObject<HTMLInputElement | null>; stage: ConversationStage; send: (text: string) => boolean;
}) {
  const [hasText, setHasText] = useState(false);
  const linkInput = useCallback((input: HTMLInputElement | null) => {
    inputRef.current = input;
    onMessageField(input);
  }, [inputRef, onMessageField]);
  const handleTextSubmit = (event: FormEvent) => {
    event.preventDefault();
    const field = inputRef.current;
    if (field && send(field.value.trim())) {
      field.value = '';
      setHasText(false);
    }
  };
  return (
    <form onSubmit={handleTextSubmit} className="flex gap-2 border-t border-white/10 p-3">
      <input
        ref={linkInput}
        onFocus={() => { void loadBrowserAudioCore(); }}
        onChange={(event) => setHasText(/\S/.test(event.currentTarget.value))}
        maxLength={GROQ_MAX_MESSAGE_CHARS}
        placeholder="Digite sua mensagem"
        aria-label="Mensagem de texto para a assistente"
        className="rv-message-input"
      />
      <button type="submit" aria-label="Enviar mensagem" disabled={!hasText || stage !== 'idle'} className="rv-message-send">
        <Send className="h-4 w-4" />
      </button>
    </form>
  );
}

const VoiceChatComponent: React.FC<VoiceChatProps> = ({
  fullscreenVoiceTarget,
  presenting = false,
  availableVoices,
  groqCredentials,
  onGroqCredentialStateChange,
  aiServerStatus = EMPTY_AI_STATUS,
  groqVoice,
  ttsServerStatus,
  azureApiKey,
  azureRegion,
  azureVoice,
  elevenlabsApiKey,
  elevenlabsVoiceId,
  elevenlabsModelId,
  volume,
  onOpenStudio,
  onMessageField,
  onStageChange,
  onSpeechStart,
  onSpeechWord,
  onSpeechFrame,
  onSpeechEnd,
  onToolActivityChange,
  onPhotoCaptured,
  onVisualReset,
}) => {
  // A apresentação precisa dos controles no portal, sem montar os painéis
  // atrás do rosto. Uma vez vistos, mantenha o foco e os rascunhos ao voltar.
  const [workspaceVisited, setWorkspaceVisited] = useState(!presenting);
  const showWorkspace = workspaceVisited || !presenting;
  useEffect(() => {
    if (!presenting && !workspaceVisited) setWorkspaceVisited(true);
  }, [presenting, workspaceVisited]);
  // O gesto de apresentação nunca deve ler uma conversa restaurada de outro visitante.
  const [sessionReply, setSessionReply] = useState('');
  const textInputRef = useRef<HTMLInputElement>(null);
  const [stepsLoaded, setStepsLoaded] = useState(false);
  const [voiceSettingsLoaded, setVoiceSettingsLoaded] = useState(false);
  const [stage, setStage] = useState<ConversationStage>('idle');
  const [error, setError] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [continuous, setContinuous] = useState(() => readVoicePreference(CONTINUOUS_KEY) === 'true');
  const [waitingToListen, setWaitingToListen] = useState(false);
  const [transcriptionModel, setTranscriptionModel] = useState(GROQ_TRANSCRIPTION_MODEL);
  const [voiceOutput, setVoiceOutput] = useState<VoiceOutput>('browser-ptbr');
  const [assistantPreferences, setAssistantPreferences] = useState<AssistantPreferences>(() => {
    try {
      return loadAssistantPreferences(localStorage);
    } catch {
      return loadAssistantPreferences({ getItem: () => null });
    }
  });
  const [messages, setMessages] = useState(() => loadSavedConversation(assistantPreferences.autoSaveConversation));
  const pendingPreferences = useRef<AssistantPreferences | null>(null);
  const [externalVaults, setExternalVaults] = useState(loadExternalCredentialVaults);
  const [invalidExternalCredentialIds, setInvalidExternalCredentialIds] = useState<Record<ExternalCredentialProviderId, string[]>>({
    cerebras: [],
    openrouter: [],
    gemini: [],
    brave: [],
  });
  const [capturedPhotos, setCapturedPhotos] = useState<CapturedCameraPhoto[]>([]);
  const [webSearches, setWebSearches] = useState<WebSearchBatch[]>([]);
  const [toolActivity, setToolActivity] = useState<ConversationToolActivity>({ kind: 'idle' });
  const [showClearConfirmation, setShowClearConfirmation] = useState(false);
  const [browserVoiceURI, setBrowserVoiceURI] = useState(() => readVoicePreference(BROWSER_VOICE_KEY));
  const [voicePace, setVoicePace] = useState(() => {
    const saved = Number(readVoicePreference(VOICE_PACE_KEY));
    return saved >= 0.85 && saved <= 1.15 ? saved : 1;
  });

  const messagesRef = useRef(messages);
  const stageRef = useRef(stage);
  const continuousRef = useRef(continuous);
  const mountedRef = useRef(true);
  const captureRef = useRef<VoiceCapture | null>(null);
  const [audioPlayer] = useState(() => new AIAudioController());
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const operationSequenceRef = useRef(0);
  const operationAbortRef = useRef<AbortController | null>(null);
  const startRecordingRef = useRef<() => void>(() => undefined);
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const keepMessagesAtBottomRef = useRef(true);

  const hasGroqKey = groqCredentials.length > 0 || aiServerStatus.groq;
  const { provider: selectedProviderId } = assistantPreferences;
  const selectedProvider = getAIProvider(selectedProviderId);
  const selectedModel = assistantPreferences.models[selectedProviderId];
  const hasSelectedProviderKey = selectedProviderId === 'groq'
    ? hasGroqKey
    : externalVaults[selectedProviderId].credentials.length > 0 || aiServerStatus[selectedProviderId];
  const effectiveProviderId = hasSelectedProviderKey || !hasGroqKey ? selectedProviderId : 'groq';
  const effectiveProvider = effectiveProviderId === selectedProviderId ? selectedProvider : getAIProvider(effectiveProviderId);
  const replyProviderLabel = effectiveProviderId !== selectedProviderId
    ? `${effectiveProvider.shortName} · seleção automática`
    : `${effectiveProvider.shortName} · ${selectedProvider.models.find((model) => model.id === selectedModel)?.name || 'modelo padrão'}`;
  const browserRecognitionAvailable = typeof window !== 'undefined'
    && Boolean(getBrowserSpeechRecognitionConstructor(window));
  const canStartVoiceTurn = hasGroqKey || browserRecognitionAvailable;
  const localDemoMode = !hasSelectedProviderKey && !hasGroqKey;
  const braveCredentials = useMemo(() => orderProviderCredentials(externalVaults.brave), [externalVaults.brave]);
  const cameraAvailable = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const portugueseVoices = useMemo(() => listPortugueseVoices(availableVoices), [availableVoices]);
  const ptBrVoice = useMemo(() => (
    portugueseVoices.find((voice) => voice.voiceURI === browserVoiceURI)
    || portugueseVoices[0]
  ), [browserVoiceURI, portugueseVoices]);
  const chatTtsVoice = isGroqVoiceCompatible(GROQ_ENGLISH_MODEL, groqVoice) ? groqVoice : 'autumn';
  const azureReady = Boolean(azureApiKey.trim() || ttsServerStatus?.azure);
  const elevenReady = Boolean(elevenlabsApiKey.trim() || ttsServerStatus?.elevenlabs);
  const fallbackVoice = azureReady ? 'azure-ptbr' : elevenReady ? 'elevenlabs-flash' : null;
  const hasCloudVoiceFallback = fallbackVoice !== null;
  const voiceOutputReady = {
    'browser-ptbr': (typeof window !== 'undefined' && Boolean(window.speechSynthesis)) || hasCloudVoiceFallback,
    'azure-ptbr': azureReady,
    'elevenlabs-flash': elevenReady,
    'groq-orpheus': hasGroqKey,
  }[voiceOutput];
  const voiceOutputName = VOICE_OUTPUTS[voiceOutput].name;

  const updateStage = useCallback((nextStage: ConversationStage) => {
    stageRef.current = nextStage;
    if (mountedRef.current) {
      setStage(nextStage);
      onStageChange?.(nextStage);
    }
  }, [onStageChange]);

  const updateToolActivity = useCallback((activity: ConversationToolActivity) => {
    if (!mountedRef.current) return;
    setToolActivity(activity);
    onToolActivityChange?.(activity);
  }, [onToolActivityChange]);

  const cancelActiveOperation = useCallback(() => {
    operationSequenceRef.current += 1;
    operationAbortRef.current?.abort();
    operationAbortRef.current = null;
  }, []);

  const beginOperation = useCallback(() => {
    cancelActiveOperation();
    const controller = new AbortController();
    const id = operationSequenceRef.current;
    operationAbortRef.current = controller;
    return { id, controller };
  }, [cancelActiveOperation]);

  const operationIsCurrent = useCallback((id: number) => (
    mountedRef.current && id === operationSequenceRef.current
  ), []);

  const clearListeningRestart = useCallback(() => {
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    restartTimerRef.current = null;
    setWaitingToListen(false);
  }, []);

  const scheduleListening = useCallback((operationId: number, delay = REPLY_RESTART_DELAY_MS) => {
    if (!continuousRef.current) return;
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    setWaitingToListen(true);
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      setWaitingToListen(false);
      if (!document.hidden && operationIsCurrent(operationId) && stageRef.current === 'idle' && continuousRef.current) {
        startRecordingRef.current();
      }
    }, delay);
  }, [operationIsCurrent]);

  const setContinuousMode = useCallback((enabled: boolean) => {
    if (captureRef.current) return;
    continuousRef.current = enabled;
    setContinuous(enabled);
    saveVoicePreference(CONTINUOUS_KEY, enabled);
    if (!enabled) clearListeningRestart();
  }, [clearListeningRestart]);

  const unlockVoiceOutput = useCallback((deviceOnly = false) => {
    if (deviceOnly || (voiceOutput === 'browser-ptbr' && !hasCloudVoiceFallback)) void loadBrowserAudioCore();
    else void audioPlayer.unlock();
    try {
      window.speechSynthesis?.resume();
    } catch {
      // Alguns navegadores não implementam resume; a tentativa de fala exibirá o diagnóstico real.
    }
  }, [audioPlayer, hasCloudVoiceFallback, voiceOutput]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const flushAssistantPreferences = useCallback(() => {
    const pending = pendingPreferences.current;
    if (!pending) return;
    pendingPreferences.current = null;
    try {
      saveAssistantPreferences(localStorage, pending);
    } catch {
      // As preferências continuam válidas durante a sessão quando o armazenamento está bloqueado.
    }
  }, []);

  const lastPreferences = useRef(assistantPreferences);
  useEffect(() => {
    if (lastPreferences.current === assistantPreferences) return;
    lastPreferences.current = assistantPreferences;
    pendingPreferences.current = assistantPreferences;
    const timeout = window.setTimeout(flushAssistantPreferences, 300);
    return () => window.clearTimeout(timeout);
  }, [assistantPreferences, flushAssistantPreferences]);

  useEffect(() => {
    window.addEventListener('pagehide', flushAssistantPreferences);
    return () => {
      window.removeEventListener('pagehide', flushAssistantPreferences);
      flushAssistantPreferences();
    };
  }, [flushAssistantPreferences]);

  useEffect(() => {
    try {
      if (assistantPreferences.autoSaveConversation) {
        // Toda entrada no histórico já passa pelo normalizador.
        localStorage.setItem(SAVED_CONVERSATION_KEY, JSON.stringify(messages));
      } else {
        localStorage.removeItem(SAVED_CONVERSATION_KEY);
      }
    } catch {
      // A conversa continua funcionando quando o navegador bloqueia ou esgota o armazenamento local.
    }
  }, [assistantPreferences.autoSaveConversation, messages]);

  useEffect(() => {
    try {
      for (const provider of EXTERNAL_CREDENTIAL_PROVIDERS) {
        saveProviderCredentialVault(sessionStorage, provider, externalVaults[provider]);
      }
    } catch (storageError) {
      console.warn('Não foi possível salvar os cofres das nuvens apenas nesta sessão.', storageError);
    }
  }, [externalVaults]);

  useEffect(() => {
    if (presenting || !keepMessagesAtBottomRef.current || (!messages.length && stage === 'idle')) return;
    const frame = requestAnimationFrame(() => {
      const viewport = messagesViewportRef.current;
      if (viewport) viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, stage, presenting]);

  useEffect(() => {
    if (!ptBrVoice || browserVoiceURI === ptBrVoice.voiceURI) return;
    setBrowserVoiceURI(ptBrVoice.voiceURI);
  }, [browserVoiceURI, ptBrVoice]);

  useEffect(() => {
    if (browserVoiceURI) saveVoicePreference(BROWSER_VOICE_KEY, browserVoiceURI);
  }, [browserVoiceURI]);

  useEffect(() => saveVoicePreference(VOICE_PACE_KEY, voicePace), [voicePace]);

  const activateCredential = useCallback((provider: ExternalCredentialProviderId, activeId: string) => {
    setExternalVaults(current => current[provider].credentials.some(item => item.id === activeId)
      ? { ...current, [provider]: { ...current[provider], activeId } }
      : current);
  }, []);

  const handleExternalCredentialStateChange = useCallback((
    provider: ExternalCredentialProviderId,
    state: ProviderCredentialAttemptState,
  ) => {
    setInvalidExternalCredentialIds(current => ({
      ...current,
      [provider]: Array.from(new Set([...current[provider], ...state.rejectedIds])),
    }));
    if (state.activeId) activateCredential(provider, state.activeId);
  }, [activateCredential]);

  const createVaultActions = useCallback((provider: ExternalCredentialProviderId): CredentialVaultActions => {
    const vault = externalVaults[provider];
    const update = (change: (current: ProviderCredentialVault) => ProviderCredentialVault) =>
      setExternalVaults(current => ({ ...current, [provider]: change(current[provider]) }));
    const clearRejection = (id: string) => setInvalidExternalCredentialIds(current => ({
      ...current, [provider]: current[provider].filter(rejected => rejected !== id),
    }));
    return {
      vault,
      invalidIds: invalidExternalCredentialIds[provider],
      add(label, apiKey) {
        const error = validateProviderApiKey(provider, apiKey);
        if (error) return error;
        const key = normalizeProviderApiKey(apiKey);
        if (vault.credentials.some(item => item.apiKey === key)) {
          return 'Esta chave já está salva no cofre da sessão.';
        }
        if (vault.credentials.length >= MAX_PROVIDER_CREDENTIALS) {
          return `É possível salvar até ${MAX_PROVIDER_CREDENTIALS} chaves por provedor.`;
        }
        const credential = createProviderCredential(provider, key, label, vault.credentials.length);
        update(current => ({
          credentials: [...current.credentials, credential],
          activeId: current.activeId || credential.id,
        }));
        return null;
      },
      remove(id) {
        update(current => {
          const credentials = current.credentials.filter(item => item.id !== id);
          const activeId = current.activeId === id ? credentials[0]?.id || '' : current.activeId;
          return { credentials, activeId };
        });
        clearRejection(id);
      },
      select(id) {
        activateCredential(provider, id);
        clearRejection(id);
      },
    };
  }, [activateCredential, externalVaults, invalidExternalCredentialIds]);

  const selectedProviderVaultActions = useMemo(() => (
    selectedProviderId === 'groq'
      ? undefined
      : createVaultActions(selectedProviderId)
  ), [selectedProviderId, createVaultActions]);
  const braveVaultActions = useMemo(() => createVaultActions('brave'), [createVaultActions]);

  const playback = useMemo(() => ({
    onSpeechStart, onSpeechWord, onSpeechFrame, onSpeechEnd, volume,
  }), [onSpeechStart, onSpeechWord, onSpeechFrame, onSpeechEnd, volume]);

  const speakWithBrowserAttempt = useCallback((
    text: string, signal: AbortSignal, voice: SpeechSynthesisVoice | null,
  ) => playSystemVoice({
    ...playback, mode: 'conversation', pitch: 1, rate: voicePace, text, signal, voice,
  }), [playback, voicePace]);

  const speakWithBrowser = useCallback(async (text: string, signal: AbortSignal): Promise<void> => {
    try {
      await speakWithBrowserAttempt(text, signal, ptBrVoice || null);
    } catch (selectedVoiceError) {
      if (signal.aborted || !ptBrVoice || selectedVoiceError instanceof InterruptedVoiceError) throw selectedVoiceError;
      const alternateVoice = portugueseVoices.find((voice) => voice.voiceURI !== ptBrVoice.voiceURI);
      await speakWithBrowserAttempt(text, signal, alternateVoice || null);
      if (mountedRef.current) {
        setVoiceNotice(`A voz selecionada não iniciou. Usei ${alternateVoice?.name || 'a voz padrão do dispositivo'} nesta resposta.`);
      }
    }
  }, [portugueseVoices, ptBrVoice, speakWithBrowserAttempt]);

  const speakResponse = useCallback(async (reply: string, signal: AbortSignal) => {
    const text = prepareTextForSpeech(reply);
    if (!text || signal.aborted) return;
    const speakCloud = async (source: Exclude<VoiceOutput, 'browser-ptbr'>) => {
      const azure = source === 'azure-ptbr';
      const eleven = source === 'elevenlabs-flash';
      const audio = azure
        ? await synthesizeAzureAudio({ apiKey: azureApiKey, region: azureRegion, voice: azureVoice,
            input: text, speed: voicePace, signal })
        : eleven
          ? await synthesizeElevenLabsAudio({ apiKey: elevenlabsApiKey, voiceId: elevenlabsVoiceId,
              modelId: elevenlabsModelId, text, signal })
          : await synthesizeGroqAudio({ credentials: groqCredentials, onCredentialStateChange: onGroqCredentialStateChange,
              model: GROQ_ENGLISH_MODEL, voice: chatTtsVoice, input: takeCodePoints(text, 1_200), speed: voicePace, signal });
      const provider = azure ? 'Azure Speech' : eleven ? 'ElevenLabs' : 'Groq';
      await playSpeechAudio(audioPlayer, audio, { ...playback, text, signal, provider, playbackRate: eleven ? voicePace : 1 });
      return provider;
    };
    if (voiceOutput === 'browser-ptbr') {
      try {
        await speakWithBrowser(text, signal);
      } catch (browserVoiceError) {
        if (signal.aborted || browserVoiceError instanceof InterruptedVoiceError) throw browserVoiceError;

        if (!fallbackVoice) throw browserVoiceError;
        const fallbackName = await speakCloud(fallbackVoice);
        if (mountedRef.current) {
          setVoiceNotice(`A voz do dispositivo não iniciou; usei ${fallbackName} automaticamente nesta resposta.`);
        }
      }
      return;
    }

    try {
      await speakCloud(voiceOutput);
    } catch (primaryVoiceError) {
      if (signal.aborted || primaryVoiceError instanceof InterruptedVoiceError) throw primaryVoiceError;
      try {
        await speakWithBrowser(text, signal);
        if (mountedRef.current) {
          const reason = primaryVoiceError instanceof Error ? primaryVoiceError.message : 'falha na voz em nuvem';
          setVoiceNotice(`${voiceOutputName} falhou (${reason}). A resposta foi falada pela voz do dispositivo.`);
        }
      } catch (fallbackError) {
        if (fallbackError instanceof InterruptedVoiceError) throw fallbackError;
        throw primaryVoiceError;
      }
    }
  }, [audioPlayer, azureApiKey, azureRegion, azureVoice, chatTtsVoice, elevenlabsApiKey, elevenlabsModelId,
    elevenlabsVoiceId, groqCredentials, onGroqCredentialStateChange, playback, speakWithBrowser, fallbackVoice,
    voiceOutput, voiceOutputName, voicePace]);

  const runConversationTurn = useCallback(async (
    userText: string,
    existingOperation?: ConversationOperation,
    fromMicrophone = false,
  ) => {
    const cleanText = userText.trim();
    if (!cleanText) return;
    const operation = existingOperation || beginOperation();
    if (!operationIsCurrent(operation.id)) return;
    setError('');
    setVoiceNotice('');

    const withUser = normalizeGroqChatMessages([
      ...messagesRef.current,
      { role: 'user', content: cleanText },
    ]);
    messagesRef.current = withUser;
    setMessages(withUser);
    updateStage('thinking');

    try {
      if (localDemoMode) {
        const finalReply = createLocalDemoReply(cleanText);
        const withReply = normalizeGroqChatMessages([
          ...withUser,
          { role: 'assistant', content: finalReply },
        ]);
        messagesRef.current = withReply;
        setMessages(withReply);
        setSessionReply(finalReply);
        updateStage('speaking');
        await speakResponse(finalReply, operation.controller.signal);
        if (!operationIsCurrent(operation.id)) return;
        updateStage('idle');
        if (fromMicrophone && browserRecognitionAvailable) scheduleListening(operation.id);
        return;
      }

      const providerId = effectiveProviderId;
      const providerModel = getAIModel(providerId, assistantPreferences.models[providerId]);
      const credentials = providerId === 'groq'
        ? groqCredentials
        : orderProviderCredentials(externalVaults[providerId]);
      const handleCredentialState = (state: ProviderCredentialAttemptState) => {
        if (!operationIsCurrent(operation.id)) return;
        if (providerId === 'groq') onGroqCredentialStateChange?.(state as GroqCredentialAttemptState);
        else handleExternalCredentialStateChange(providerId, state);
      };
      const toolHistory: AIToolRound[] = [];
      const searchResultsByQuery = new Map<string, string>();
      const requestReply = prepareAIReply({
        provider: providerId,
        credentials,
        onCredentialStateChange: handleCredentialState,
        model: assistantPreferences.models[providerId],
        messages: withUser,
        systemPrompt: assistantPreferences.systemPrompt,
        knowledge: assistantPreferences.knowledge,
        enableWebSearch: assistantPreferences.enableWebSearch,
        enableCamera: assistantPreferences.enableCamera && cameraAvailable,
        signal: operation.controller.signal,
      });
      let finalReply = '';
      let photoRequested = false;

      for (let requestIndex = 0; requestIndex <= AI_MAX_TOOL_ROUNDS; requestIndex += 1) {
        const result = await requestReply(toolHistory);
        if (!operationIsCurrent(operation.id)) return;
        if (result.toolCalls.length === 0) {
          finalReply = result.reply;
          break;
        }
        if (requestIndex === AI_MAX_TOOL_ROUNDS) {
          throw new Error('A assistente tentou executar ferramentas vezes demais. Reformule o pedido e tente novamente.');
        }

        const toolResults: AIToolResult[] = [];
        for (const toolCall of result.toolCalls) {
          if (!operationIsCurrent(operation.id)) return;
          if (toolCall.name === 'web_search') {
            if (!assistantPreferences.enableWebSearch) throw new Error('A pesquisa na web está desativada.');
            const query = typeof toolCall.arguments.query === 'string' ? toolCall.arguments.query.trim() : cleanText;
            const existingSearch = searchResultsByQuery.get(query);
            if (existingSearch !== undefined) {
              toolResults.push({ callId: toolCall.id, name: toolCall.name, content: existingSearch });
              continue;
            }
            updateToolActivity({ kind: 'searching', query });
            try {
              const results = await searchWebWithBrave({
                query,
                credentials: braveCredentials,
                onCredentialStateChange: (state) => handleExternalCredentialStateChange('brave', state),
                signal: operation.controller.signal,
              });
              if (!operationIsCurrent(operation.id)) return;
              setWebSearches((current) => [...current, {
                id: crypto.randomUUID(),
                query,
                results,
              }].slice(-6));
              updateToolActivity({ kind: 'search-complete', query, resultCount: results.length });
              const content = results.length > 0
                ? results.map((item, index) => [
                  `${index + 1}. ${item.title}`,
                  `URL: ${item.url}`,
                  item.description ? `Resumo: ${item.description}` : '',
                  item.age ? `Data indicada: ${item.age}` : '',
                ].filter(Boolean).join('\n')).join('\n\n')
                : 'A pesquisa foi concluída, mas não encontrou resultados úteis.';
              searchResultsByQuery.set(query, content);
              toolResults.push({ callId: toolCall.id, name: toolCall.name, content });
            } catch (toolError) {
              if (operation.controller.signal.aborted) throw toolError;
              const message = toolError instanceof Error ? toolError.message : 'Não foi possível pesquisar na Web.';
              updateToolActivity({ kind: 'tool-error', tool: 'web', message });
              toolResults.push({
                callId: toolCall.id,
                name: toolCall.name,
                content: `ERRO DA PESQUISA: ${message}`,
              });
            }
          } else if (toolCall.name === 'take_photo') {
            if (photoRequested) throw new Error('Só é permitida uma solicitação de foto por pergunta.');
            photoRequested = true;
            updateToolActivity({ kind: 'capturing-photo' });
            try {
              const facingMode = toolCall.arguments.facing_mode === 'environment' ? 'environment' : 'user';
              const choice = await requestCameraPhoto({
                enabled: assistantPreferences.enableCamera && cameraAvailable,
                facingMode,
                signal: operation.controller.signal,
                save: assistantPreferences.autoSavePhotos,
                visionProvider: providerModel?.supportsVision ? effectiveProvider.shortName : undefined,
              }, message => !document.hidden && window.confirm(message));
              if (!operationIsCurrent(operation.id)) return;
              if (!choice) throw new Error('Captura não autorizada.');
              const { photo, send } = choice;
              setCapturedPhotos((current) => [...current, photo].slice(-6));
              onPhotoCaptured?.(photo);
              updateToolActivity({ kind: 'photo-captured', photoId: photo.id });
              if (assistantPreferences.autoSavePhotos) downloadCameraPhoto(photo);
              toolResults.push({
                callId: toolCall.id,
                name: toolCall.name,
                content: `Foto capturada com sucesso em ${photo.width} por ${photo.height} pixels.`,
                ...(send ? { imageDataUrl: photo.dataUrl } : {}),
              });
            } catch (toolError) {
              if (operation.controller.signal.aborted) throw toolError;
              const message = toolError instanceof Error ? toolError.message : 'Não foi possível tirar a foto.';
              updateToolActivity({ kind: 'tool-error', tool: 'camera', message });
              toolResults.push({
                callId: toolCall.id,
                name: toolCall.name,
                content: `ERRO DA CÂMERA: ${message}`,
              });
            }
          } else {
            setError('A nuvem solicitou uma ferramenta que este aplicativo não reconhece. A ação foi bloqueada com segurança.');
          }
        }
        toolHistory.push({ calls: result.toolCalls, results: toolResults });
      }

      if (!finalReply) throw new Error('A assistente terminou as ações sem produzir uma resposta final.');
      if (!operationIsCurrent(operation.id)) return;
      const withReply = normalizeGroqChatMessages([
        ...withUser,
        { role: 'assistant', content: finalReply },
      ]);
      messagesRef.current = withReply;
      setMessages(withReply);
      setSessionReply(finalReply);
      updateStage('speaking');
      await speakResponse(finalReply, operation.controller.signal);
      if (!operationIsCurrent(operation.id)) return;
      updateToolActivity({ kind: 'idle' });
      updateStage('idle');

      if (fromMicrophone) scheduleListening(operation.id);
    } catch (turnError) {
      if (!operationIsCurrent(operation.id) || operation.controller.signal.aborted) return;
      updateToolActivity({ kind: 'idle' });
      updateStage('idle');
      setError(turnError instanceof Error ? turnError.message : 'Não foi possível concluir esta conversa.');
    }
  }, [
    assistantPreferences,
    beginOperation,
    braveCredentials,
    cameraAvailable,
    externalVaults,
    effectiveProviderId,
    browserRecognitionAvailable,
    groqCredentials,
    localDemoMode,
    handleExternalCredentialStateChange,
    onGroqCredentialStateChange,
    onPhotoCaptured,
    operationIsCurrent,
    scheduleListening,
    speakResponse,
    updateToolActivity,
    updateStage,
  ]);

  const processRecording = useCallback(async (audio: Blob) => {
    if (audio.size === 0) {
      updateStage('idle');
      setError('Nenhuma gravação foi recebida. Toque em “Ouvir” e fale antes de terminar.');
      return;
    }
    const operation = beginOperation();
    updateStage('transcribing');
    setError('');
    try {
      const transcript = await transcribeGroqVoice({
        credentials: groqCredentials,
        onCredentialStateChange: onGroqCredentialStateChange,
        audio,
        signal: operation.controller.signal,
        model: transcriptionModel,
      });
      if (!operationIsCurrent(operation.id)) return;
      await runConversationTurn(transcript, operation, true);
    } catch (recordingError) {
      if (!operationIsCurrent(operation.id) || operation.controller.signal.aborted) return;
      updateStage('idle');
      if (recordingError instanceof GroqProxyError && recordingError.code === 'groq_empty_transcription' && continuousRef.current) {
        scheduleListening(operation.id, SILENCE_RETRY_DELAY_MS);
        return;
      }
      setError(recordingError instanceof Error ? recordingError.message : 'Não foi possível processar a gravação.');
    }
  }, [beginOperation, groqCredentials, onGroqCredentialStateChange, operationIsCurrent, runConversationTurn, scheduleListening, transcriptionModel, updateStage]);

  const startRecording = useCallback(() => {
    if (stageRef.current !== 'idle' || document.hidden) return;
    clearListeningRestart();
    const recognition = hasGroqKey ? null : getBrowserSpeechRecognitionConstructor(window);
    if (!hasGroqKey && !recognition) {
      if (!fullscreenVoiceTarget) textInputRef.current?.focus();
      setError(fullscreenVoiceTarget
        ? 'Sem reconhecimento de fala neste navegador. Saia da tela cheia para digitar ou conectar o Groq.'
        : 'Sem reconhecimento de fala neste navegador. Digite a mensagem ou conecte o Groq.');
      return;
    }
    if (hasGroqKey) {
      const capabilityError = microphoneCapabilityError({
        secureContext: window.isSecureContext,
        hostname: window.location.hostname,
        hasGetUserMedia: Boolean(navigator.mediaDevices?.getUserMedia),
        hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      });
      if (capabilityError) {
        setError(capabilityError);
        return;
      }
    }

    unlockVoiceOutput();
    setError('');
    setVoiceNotice(hasGroqKey
      ? (hasSelectedProviderKey ? '' : `A ${selectedProvider.shortName} está sem chave. O Groq responderá nesta conversa.`)
      : localDemoMode ? 'Modo demonstração local. O reconhecimento do navegador pode usar internet.'
        : 'Usando o reconhecimento de fala do próprio navegador.');
    const capture = new VoiceCapture({
      manual: !continuousRef.current,
      recognition: recognition || undefined,
      onStage: updateStage,
      onLevel: (level) => onSpeechFrame?.(level, 'REST', 0),
      onResult: (input) => {
        captureRef.current = null;
        if (typeof input === 'string') void runConversationTurn(input, undefined, true);
        else void processRecording(input);
      },
      onSilence: () => {
        captureRef.current = null;
        updateStage('idle');
        if (continuousRef.current) scheduleListening(operationSequenceRef.current, SILENCE_RETRY_DELAY_MS);
        else setError(describeBrowserRecognitionError('no-speech'));
      },
      onError: (message) => {
        captureRef.current = null;
        updateStage('idle');
        setError(message);
      },
    });
    captureRef.current = capture;
    capture.start();
  }, [clearListeningRestart, fullscreenVoiceTarget, hasGroqKey, hasSelectedProviderKey, localDemoMode, onSpeechFrame,
    processRecording, runConversationTurn, scheduleListening, selectedProvider.shortName, unlockVoiceOutput, updateStage]);
  startRecordingRef.current = startRecording;

  const finishRecording = () => captureRef.current?.send();

  const stopConversationActivity = useCallback(() => {
    cancelActiveOperation();
    captureRef.current?.cancel();
    captureRef.current = null;
    clearListeningRestart();
    updateToolActivity({ kind: 'idle' });
    updateStage('idle');
  }, [cancelActiveOperation, clearListeningRestart, updateStage, updateToolActivity]);

  const stopIfActive = useCallback(() => {
    if (stageRef.current !== 'idle' || restartTimerRef.current) stopConversationActivity();
  }, [stopConversationActivity]);

  const wasFullscreen = useRef(Boolean(fullscreenVoiceTarget));
  useEffect(() => {
    if (wasFullscreen.current && !fullscreenVoiceTarget) stopIfActive();
    wasFullscreen.current = Boolean(fullscreenVoiceTarget);
  }, [fullscreenVoiceTarget, stopIfActive]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) stopIfActive();
    };
    window.addEventListener('pagehide', stopIfActive);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', stopIfActive);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [stopIfActive]);

  useEffect(() => {
    const timeout = stage === 'transcribing' ? 45_000 : stage === 'thinking' ? 90_000 : stage === 'speaking' ? 180_000 : 0;
    if (!timeout) return;
    const timer = setTimeout(() => {
      if (stageRef.current !== stage) return;
      stopConversationActivity();
      setError('A resposta demorou demais. Confira a conexão e tente novamente.');
    }, timeout);
    return () => clearTimeout(timer);
  }, [stage, stopConversationActivity]);

  const clearConversation = useCallback(() => {
    stopConversationActivity();
    messagesRef.current = [];
    setMessages([]);
    setSessionReply('');
    setCapturedPhotos([]);
    setWebSearches([]);
    setError('');
    updateToolActivity({ kind: 'idle' });
    onVisualReset?.();
    try {
      localStorage.removeItem(SAVED_CONVERSATION_KEY);
    } catch {
      // Nada adicional é necessário quando o armazenamento está bloqueado.
    }
  }, [onVisualReset, stopConversationActivity, updateToolActivity]);

  const sendText = (text: string) => {
    if (!text || stageRef.current !== 'idle') return false;
    clearListeningRestart();
    unlockVoiceOutput();
    void runConversationTurn(text);
    return true;
  };

  const replayMessage = useCallback((text: string, mode: 'message' | 'device' | 'preview' = 'message') => {
    const deviceOnly = mode === 'device';
    if (!mountedRef.current || document.hidden || stageRef.current !== 'idle' || captureRef.current) return;
    clearListeningRestart();
    unlockVoiceOutput(deviceOnly);
    const operation = beginOperation();
    setError('');
    if (mode !== 'preview') setVoiceNotice('');
    updateStage('speaking');
    // Uma repetição pelo rosto não deve cair no TTS pago se a síntese do sistema falhar.
    const playback = deviceOnly
      ? speakWithBrowserAttempt(
        prepareTextForSpeech(text),
        operation.controller.signal,
        selectReplayVoice(portugueseVoices, browserVoiceURI),
      )
      : speakResponse(text, operation.controller.signal);
    void playback
      .then(() => {
        if (operationIsCurrent(operation.id)) updateStage('idle');
      })
      .catch((replayError) => {
        if (!operationIsCurrent(operation.id) || operation.controller.signal.aborted) return;
        updateStage('idle');
        setError(replayError instanceof Error ? replayError.message
          : mode === 'preview' ? 'Não foi possível testar esta voz.' : 'Não foi possível reproduzir a resposta.');
      });
  }, [beginOperation, browserVoiceURI, clearListeningRestart, operationIsCurrent, portugueseVoices,
    speakResponse, speakWithBrowserAttempt, unlockVoiceOutput, updateStage]);

  const repeatAnswer = useCallback(() => {
    replayMessage(sessionReply || SOUND_CHECK_GREETING, 'device');
  }, [replayMessage, sessionReply]);

  useEffect(() => {
    if (!fullscreenVoiceTarget) return;
    const repeatOnStage = () => {
      if (fullscreenVoiceTarget.isConnected) repeatAnswer();
    };
    window.addEventListener('robovoice:repeat-answer', repeatOnStage);
    return () => window.removeEventListener('robovoice:repeat-answer', repeatOnStage);
  }, [fullscreenVoiceTarget, repeatAnswer]);

  const canReplayMessages = stage === 'idle';
  const renderedMessages = useMemo(() => showWorkspace && messages.map((message, index) => (
    <div key={`${message.role}-${index}`} className={`flex items-start gap-2 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      {message.role === 'assistant' && <div className="mt-1 rounded-lg bg-violet-500/15 p-2 text-violet-300"><Bot className="h-4 w-4" /></div>}
      <div className={`rv-message-bubble ${message.role === 'user' ? 'bg-cyan-500 text-black' : 'border border-white/10 bg-white/5 text-slate-200'}`}>
        <p>{message.content}</p>
        {message.role === 'assistant' && (
          <button type="button" onClick={() => replayMessage(message.content)} disabled={!canReplayMessages} className="rv-message-replay">
            <Volume2 className="h-3 w-3" /> Ouvir novamente
          </button>
        )}
      </div>
      {message.role === 'user' && <div className="mt-1 rounded-lg bg-cyan-500/15 p-2 text-cyan-300"><User className="h-4 w-4" /></div>}
    </div>
  )), [canReplayMessages, messages, replayMessage, showWorkspace]);

  const openGroqSettings = useCallback(() => onOpenStudio('groq'), [onOpenStudio]);
  const previewBrowserVoice = () => {
    if (window.speechSynthesis || hasCloudVoiceFallback) {
      replayMessage('Olá! Agora minha voz está mais fluida, natural e pronta para conversar com você.', 'preview');
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelActiveOperation();
      captureRef.current?.cancel();
      captureRef.current = null;
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      audioPlayer.destroy();
      onToolActivityChange?.({ kind: 'idle' });
    };
  }, [audioPlayer, cancelActiveOperation, onToolActivityChange]);

  const canSend = stage === 'listening' || stage === 'ready';
  const isIdle = stage === 'idle' && !waitingToListen;
  const actionLabel = waitingToListen ? 'Pausar escuta'
    : stage === 'idle' ? 'Ouvir'
      : canSend ? 'Enviar'
        : stage === 'speaking' ? 'Interromper' : 'Cancelar';

  return (
    <section className="rv-panel min-w-0 max-w-full p-4 sm:p-7">
      {showWorkspace && <div className="flex flex-col gap-5">
        <div className="rv-workspace-divider flex flex-col items-start justify-between gap-3 lg:flex-row lg:items-center">
          <WorkspaceHeading
            section="chat"
            title="Conversa por voz"
            description={localDemoMode
              ? 'Experimente o microfone com a voz do dispositivo ou conecte um provedor de IA.'
              : `${hasGroqKey ? 'O Groq' : 'O navegador'} transcreve o áudio. ${effectiveProvider.shortName} usa a personalidade, o conhecimento e as ferramentas configuradas.`}
          />
          <div className={`rv-chat-stage ${stage === 'idle' && localDemoMode ? 'border-amber-300/20 bg-amber-300/[0.06]' : 'border-white/10 bg-black/30'}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${stage === 'idle' ? (localDemoMode ? 'bg-amber-300' : 'bg-emerald-400') : 'animate-pulse bg-cyan-400'}`} />
            <span className="text-xs font-mono uppercase tracking-wider text-slate-300">
              {stage === 'ready' ? 'Fala pronta' : stage === 'idle' && localDemoMode ? 'Demonstração local' : STAGE_LABELS[stage]}
            </span>
          </div>
        </div>

        <details className="group rounded-2xl border border-white/8 bg-white/[0.02]"
          onToggle={(event) => { if (event.currentTarget.open) setStepsLoaded(true); }}>
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-slate-300 marker:hidden">
            Como a conversa funciona <span className="ml-1 text-slate-400 group-open:hidden">· ver etapas</span><span className="ml-1 hidden text-slate-400 group-open:inline">· ocultar</span>
          </summary>
          {stepsLoaded && <div className="grid gap-3 border-t border-white/8 p-3 md:grid-cols-3">
            {([
              [AudioLines, '1. Entende sua voz', 'border-cyan-500/20 bg-cyan-500/5', 'text-cyan-300',
                hasGroqKey ? GROQ_TRANSCRIPTION_MODELS.find(model => model.id === transcriptionModel)?.name + ' em português'
                  : browserRecognitionAvailable ? 'Reconhecimento do próprio navegador, sem chave' : 'Digitação disponível neste navegador'],
              [Zap, '2. Formula a resposta', 'border-violet-500/20 bg-violet-500/5', 'text-violet-300',
                localDemoMode ? 'Demonstração local imediata' : replyProviderLabel],
              [Volume2, '3. Responde falando', 'border-amber-500/20 bg-amber-500/5', 'text-amber-300',
                voiceOutputReady ? voiceOutputName : voiceOutputName + ' · requer configuração'],
            ] as const).map(([Icon, title, background, color, detail]) => (
              <div key={title} className={'rounded-2xl border p-3 ' + background}>
                <div className={'mb-1 flex items-center gap-2 ' + color}>
                  <Icon className="h-4 w-4" /><b className="text-xs">{title}</b>
                </div>
                <p className="text-xs text-slate-400">{detail}</p>
              </div>
            ))}
          </div>}
        </details>

        {(!hasSelectedProviderKey || !canStartVoiceTurn) && (
          <div className="rv-chat-notice">
            <div className="flex min-w-0 items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-amber-50">{localDemoMode ? 'Experimente a Aura sem chave' : !canStartVoiceTurn ? 'Converse por texto' : 'Usando o Groq nas respostas'}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{localDemoMode ? 'Conecte um provedor na Central da IA para usar sua base de conhecimento.' : !canStartVoiceTurn ? 'Para falar neste navegador, conecte o Groq.' : `Ainda falta configurar ${selectedProvider.shortName}.`}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <span className={`rounded-full border px-2.5 py-1 ${canStartVoiceTurn ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200' : 'border-amber-300/20 bg-amber-300/[0.08] text-amber-100'}`}>Microfone · {hasGroqKey ? 'Groq' : browserRecognitionAvailable ? 'navegador' : 'use texto'}</span>
                  <span className={`rounded-full border px-2.5 py-1 ${!localDemoMode ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200' : 'border-violet-300/20 bg-violet-300/[0.08] text-violet-100'}`}>Respostas · {!localDemoMode ? effectiveProvider.shortName : 'demonstração local'}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              {!hasGroqKey && (
                <button type="button" onClick={() => onOpenStudio('groq')} className="rv-connect-groq">
                  Configurar Groq
                </button>
              )}
              {!hasSelectedProviderKey && hasGroqKey && selectedProviderId !== 'groq' && (
                <button type="button" onClick={() => setAssistantPreferences((current) => ({ ...current, provider: 'groq' }))} className="rv-use-groq">
                  Usar Groq nas respostas
                </button>
              )}
              {!hasSelectedProviderKey && selectedProviderId !== 'groq' && (
                <a href={selectedProvider.apiKeyUrl} target="_blank" rel="noreferrer" className="rv-provider-key">
                  Chave {selectedProvider.shortName} <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        )}

        <AssistantSettings
          providerName={selectedProvider.shortName}
          configured={hasSelectedProviderKey}
          preferences={assistantPreferences}
          onChange={setAssistantPreferences}
          selectedProviderVault={selectedProviderVaultActions}
          selectedProviderServerConfigured={aiServerStatus[selectedProviderId]}
          groqCredentialCount={groqCredentials.length}
          onOpenGroqSettings={openGroqSettings}
          braveVault={braveVaultActions}
          braveServerConfigured={aiServerStatus.brave}
          cameraAvailable={cameraAvailable}
          disabled={stage !== 'idle'}
        />

        <div className="rv-chat-columns">
          <div className="rv-transcript">
            <div
              ref={messagesViewportRef}
              onScroll={(event) => {
                const viewport = event.currentTarget;
                keepMessagesAtBottomRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80;
              }}
              className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
              aria-live="polite"
              aria-label="Mensagens da conversa"
            >
              {toolActivity.kind !== 'idle' && (
                <div role="status" className={`relative overflow-hidden rounded-2xl border p-4 ${toolActivity.kind === 'searching' || toolActivity.kind === 'search-complete' ? 'border-sky-400/25 bg-sky-500/[0.07]' : toolActivity.kind === 'tool-error' ? 'border-rose-400/25 bg-rose-500/[0.07]' : 'border-fuchsia-400/25 bg-fuchsia-500/[0.07]'}`}>
                  <div className="rv-tool-shimmer" />
                  <div className="relative flex items-center gap-3">
                    <div className={`rv-tool-icon ${toolActivity.kind === 'searching' || toolActivity.kind === 'search-complete' ? 'border-sky-300/30 bg-sky-400/10 text-sky-200' : toolActivity.kind === 'tool-error' ? 'border-rose-300/30 bg-rose-400/10 text-rose-200' : 'border-fuchsia-300/30 bg-fuchsia-400/10 text-fuchsia-200'}`}>
                      {toolActivity.kind === 'searching' && <span className="absolute inset-0 animate-ping rounded-full border border-sky-300/35" />}
                      {toolActivity.kind === 'searching' ? <Search className="h-5 w-5 animate-pulse" />
                        : toolActivity.kind === 'search-complete' ? <CheckCircle2 className="h-5 w-5" />
                          : toolActivity.kind === 'capturing-photo' ? <Camera className="h-5 w-5 animate-pulse" />
                            : toolActivity.kind === 'photo-captured' ? <CheckCircle2 className="h-5 w-5" />
                              : <AlertCircle className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {toolActivity.kind === 'searching' ? 'Pesquisando na Web agora'
                          : toolActivity.kind === 'search-complete' ? `Pesquisa concluída · ${toolActivity.resultCount} fonte(s)`
                            : toolActivity.kind === 'capturing-photo' ? 'Abrindo a câmera e preparando a foto'
                              : toolActivity.kind === 'photo-captured' ? 'Foto capturada e enviada para a conversa'
                                : toolActivity.tool === 'web' ? 'A pesquisa não pôde ser concluída' : 'A câmera não pôde concluir a foto'}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-400">
                        {'query' in toolActivity ? toolActivity.query : toolActivity.kind === 'tool-error' ? toolActivity.message : 'Aguarde um instante; a Aura mostrará o resultado aqui.'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {messages.length === 0 && toolActivity.kind === 'idle' ? (
                <div className="rv-empty-transcript">
                  <div className="rv-empty-mic">
                    <Mic className="h-8 w-8" />
                  </div>
                  <p className="font-semibold text-slate-200">Fale naturalmente ou digite uma mensagem</p>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-400">{localDemoMode ? 'Experimente perguntar como funciona o robô.' : 'Use o microfone ou envie sua pergunta por texto.'}</p>
                </div>
              ) : renderedMessages}
              {capturedPhotos.map((photo) => (
                <figure key={photo.id} className="rv-chat-photo">
                  <img src={photo.dataUrl} alt="Foto capturada pela assistente" className="max-h-64 w-full rounded-xl object-contain" />
                  <figcaption className="rv-chat-caption">
                    <span className="flex items-center gap-1.5"><Camera className="h-3 w-3" /> Foto capturada · {photo.width}×{photo.height}</span>
                    <button type="button" onClick={() => downloadCameraPhoto(photo)} className="rv-save-photo" aria-label="Salvar esta foto em JPG"><Download className="h-3 w-3" /> Salvar</button>
                  </figcaption>
                </figure>
              ))}
              {webSearches.map((search) => (
                <div key={search.id} className="rounded-2xl border border-sky-400/20 bg-sky-500/5 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-sky-300">Fontes da pesquisa: {search.query}</p>
                  <div className="mt-2 space-y-1.5">
                    {search.results.length === 0 ? <p className="text-xs text-slate-400">Nenhum resultado encontrado.</p> : search.results.map((result) => (
                      <a key={result.url} href={result.url} target="_blank" rel="noreferrer" className="rv-web-source">
                        <span className="flex items-center gap-1 text-xs font-semibold text-sky-200">{result.title} <ExternalLink className="h-3 w-3 shrink-0" /></span>
                        {result.description && <span className="mt-0.5 block line-clamp-2 text-xs leading-relaxed text-slate-400">{result.description}</span>}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {error && (
              <div role="alert" className="rv-chat-error">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}
            {!error && voiceNotice && (
              <div role="status" className="rv-voice-notice">
                <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>{voiceNotice}</span>
              </div>
            )}

            <MessageForm stage={stage} inputRef={textInputRef} onMessageField={onMessageField} send={sendText}/>
          </div>

          <aside className="rv-chat-controls" aria-label="Controles da conversa por voz">
            <div className="flex flex-col items-center gap-2 py-1">
              {canSend ? (
                <button type="button" onClick={finishRecording} className="rv-send-recording" aria-label="Enviar fala para responder">
                  <Send className="h-6 w-6" aria-hidden="true" /> Enviar
                </button>
              ) : (
                <button type="button" onClick={() => void startRecording()} disabled={stage !== 'idle'} className={`rv-listen ${canStartVoiceTurn ? 'border-cyan-400/30 bg-cyan-500 shadow-[0_0_30px_rgba(6,182,212,0.35)] hover:bg-cyan-400' : 'border-amber-300/30 bg-amber-400 shadow-[0_0_30px_rgba(251,191,36,0.2)] hover:bg-amber-300'}`} aria-label={canStartVoiceTurn ? 'Começar a falar' : 'Usar a alternativa por texto'}>
                  {stage === 'idle' ? <Mic className="h-9 w-9" /> : stage === 'speaking'
                    ? <Volume2 className="h-9 w-9" /> : <LoaderCircle className="h-9 w-9 animate-spin motion-reduce:animate-none" />}
                </button>
              )}
              <span role="status" className="text-center text-sm text-slate-300">
                {stage === 'listening' ? (continuous ? 'Fale e faça uma pausa ao terminar' : 'Fale e toque novamente quando terminar')
                  : waitingToListen ? 'Voltando a ouvir…' : STAGE_LABELS[stage]}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={stopConversationActivity} disabled={stage === 'idle' && !waitingToListen} className="rv-stop-chat">
                <Radio className="h-3.5 w-3.5" /> Encerrar
              </button>
              <button type="button" onClick={() => setShowClearConfirmation(true)} disabled={messages.length === 0 && capturedPhotos.length === 0 && webSearches.length === 0} className="rv-clear-chat">
                <Trash2 className="h-3.5 w-3.5" /> Limpar
              </button>
            </div>
            <label className="rv-continuous">
              <span>
                <b className="block text-sm text-slate-200">Conversa contínua</b>
                <span className="text-sm text-slate-400">{continuous ? 'Volta a ouvir após responder' : 'Por toque, ideal para locais com barulho'}</span>
              </span>
              <input type="checkbox" checked={continuous} disabled={canSend || stage === 'acquiring' || stage === 'transcribing'} onChange={(event) => setContinuousMode(event.target.checked)} className="h-5 w-5 shrink-0 accent-cyan-500" />
            </label>

            <details className="rounded-xl border border-white/10 bg-white/[0.025]"
              onToggle={event => { if (event.currentTarget.open) setVoiceSettingsLoaded(true); }}>
              <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-100">
                Ajustes de voz
                <span className={`mt-1 block text-xs font-normal ${voiceOutputReady ? 'text-slate-400' : 'text-amber-200'}`}>
                  {voiceOutputName} · {voiceOutputReady ? `${voicePace.toFixed(2).replace('.', ',')}×` : 'Configurar voz'}
                </span>
              </summary>
              {voiceSettingsLoaded && (
                <React.Suspense fallback={<p className="p-3 text-sm" role="status">Carregando ajustes de voz…</p>}>
                  <ChatVoiceSettings
                    {...{
                      hasGroqKey, transcriptionModel, setTranscriptionModel, browserRecognitionAvailable,
                      localDemoMode, replyProviderLabel, voiceOutput, setVoiceOutput, azureVoice, chatTtsVoice,
                      voiceOutputReady, previewBrowserVoice, setBrowserVoiceURI, portugueseVoices,
                      voicePace, setVoicePace, repeatAnswer,
                    }}
                    busy={stage !== 'idle'}
                    outputs={VOICE_OUTPUTS}
                    voiceURI={ptBrVoice?.voiceURI}
                    hasReply={Boolean(sessionReply)}
                    configureOutput={() => {
                      if (voiceOutput !== 'browser-ptbr') onOpenStudio(VOICE_OUTPUTS[voiceOutput].studio);
                    }}
                  />
                </React.Suspense>
              )}
            </details>
          </aside>
        </div>
      </div>}

      <ConfirmDialog
        open={showClearConfirmation}
        title="Limpar esta conversa?"
        description="Mensagens, fotos capturadas e resultados de pesquisa serão removidos deste navegador. Suas chaves, o prompt e a preferência de conversa contínua serão preservados."
        confirmLabel="Limpar conversa"
        onCancel={() => setShowClearConfirmation(false)}
        onConfirm={() => {
          clearConversation();
          setShowClearConfirmation(false);
        }}
      />
      {fullscreenVoiceTarget && createPortal(
        <>
          {error && (
            <p role="alert" className="rv-fullscreen-error">
              {error}
            </p>
          )}
          <div className="rv-fullscreen-controls">
            <button
              type="button"
              onClick={isIdle ? startRecording : canSend ? finishRecording : stopConversationActivity}
              aria-label={canSend ? 'Enviar fala e responder' : actionLabel}
              className={`rv-fullscreen-mic ${canSend
                ? 'bg-emerald-300 hover:bg-emerald-200' : isIdle ? 'bg-cyan-200 hover:bg-cyan-100' : 'bg-amber-200 hover:bg-amber-100'}`}
            >
              {isIdle ? <Mic size={21} aria-hidden="true" /> : canSend ? <Send size={19} aria-hidden="true" />
                : <Square size={15} fill="currentColor" aria-hidden="true" />}
              <span className="flex min-w-0 flex-col leading-tight">
                {!isIdle && <span className="truncate text-xs font-normal">{COMPACT_STAGE_LABELS[stage]}</span>}
                {actionLabel}
              </span>
            </button>
            {canSend ? (
              <button
                type="button"
                onClick={stopConversationActivity}
                aria-label="Descartar fala e cancelar turno"
                className="rv-discard-recording"
              >
                <X size={17} aria-hidden="true" /> Descartar
              </button>
            ) : (
              <button
                type="button"
                aria-label="Conversa contínua"
                aria-pressed={continuous}
                disabled={stage === 'acquiring' || stage === 'transcribing'}
                title={continuous ? 'Ativar o envio por toque' : 'Ativar a conversa contínua'}
                onClick={() => setContinuousMode(!continuousRef.current)}
                className={`rv-fullscreen-continuous ${continuous ? 'text-emerald-200' : 'text-slate-200'}`}
              >
                <Repeat2 size={17} aria-hidden="true" /> {continuous ? 'Contínua' : 'Por toque'}
              </button>
            )}
            <span className="sr-only" role="status">{waitingToListen ? 'Voltando a ouvir' : STAGE_LABELS[stage]}</span>
          </div>
        </>,
        fullscreenVoiceTarget,
      )}
    </section>
  );
};

export const VoiceChat = React.memo(VoiceChatComponent);
