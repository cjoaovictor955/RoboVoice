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
import { VISEME_TARGETS, wordToVisemes } from '../utils/phonemeEngine';
import {
  estimateSpeechDurationMs,
  listPortugueseVoices,
  prepareTextForSpeech,
  segmentSpeechText,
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
import { AssistantSettings, CredentialVaultActions } from './AssistantSettings';
import { ConfirmDialog } from './ConfirmDialog';
import { VisemeType } from '../types';
import {
  createLocalDemoReply,
  describeBrowserRecognitionError,
  getBrowserSpeechRecognitionConstructor,
} from '../utils/tabletVoice';

export type ConversationStage = CaptureStage | 'idle' | 'thinking' | 'speaking';
type VoiceOutput = 'browser-ptbr' | 'azure-ptbr' | 'elevenlabs-flash' | 'groq-orpheus';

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

interface VoiceChatProps {
  fullscreenVoiceTarget?: HTMLDivElement | null;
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
  onSpeechStart?: (text: string) => void;
  onSpeechWord?: (word: string, index: number) => void;
  onSpeechFrame?: (level: number, viseme: VisemeType, progress: number) => void;
  onSpeechEnd?: () => void;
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
const REPLY_RESTART_DELAY_MS = 600;
const SILENCE_RETRY_DELAY_MS = 1_000;

class InterruptedVoiceError extends Error {
  constructor(cause: unknown) {
    super('A reprodução foi interrompida. A resposta continua disponível no histórico da conversa.', { cause });
  }
}

function loadSavedConversation(): GroqChatMessage[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const preferences = loadAssistantPreferences(localStorage);
    if (!preferences.autoSaveConversation) return [];
    return normalizeGroqChatMessages(JSON.parse(localStorage.getItem(SAVED_CONVERSATION_KEY) || '[]'));
  } catch {
    return [];
  }
}

function wordSpans(text: string): Array<{ word: string; start: number }> {
  return Array.from(text.matchAll(/\S+/gu), (match) => ({ word: match[0], start: match.index }));
}

function MessageForm({ inputRef, stage, send }: {
  inputRef: React.RefObject<HTMLInputElement | null>; stage: ConversationStage; send: (text: string) => boolean;
}) {
  const [draft, setDraft] = useState('');
  const handleTextSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (send(draft.trim())) setDraft('');
  };
  return (
    <form onSubmit={handleTextSubmit} className="flex gap-2 border-t border-white/10 p-3">
      <input
        ref={inputRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        maxLength={GROQ_MAX_MESSAGE_CHARS}
        placeholder="Digite sua mensagem"
        aria-label="Mensagem de texto para a assistente"
        className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-4 py-2.5 text-sm text-white outline-hidden focus:border-cyan-500"
      />
      <button type="submit" aria-label="Enviar mensagem" disabled={!draft.trim() || stage !== 'idle'} className="min-h-11 min-w-11 rounded-xl bg-cyan-500 px-4 text-black hover:bg-cyan-400 disabled:opacity-40">
        <Send className="h-4 w-4" />
      </button>
    </form>
  );
}

const VoiceChatComponent: React.FC<VoiceChatProps> = ({
  fullscreenVoiceTarget,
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
  onStageChange,
  onSpeechStart,
  onSpeechWord,
  onSpeechFrame,
  onSpeechEnd,
  onToolActivityChange,
  onPhotoCaptured,
  onVisualReset,
}) => {
  const [messages, setMessages] = useState<GroqChatMessage[]>(loadSavedConversation);
  // O gesto de apresentação nunca deve ler uma conversa restaurada de outro visitante.
  const [sessionReply, setSessionReply] = useState('');
  const textInputRef = useRef<HTMLInputElement>(null);
  const [stepsLoaded, setStepsLoaded] = useState(false);
  const [voiceSettingsLoaded, setVoiceSettingsLoaded] = useState(false);
  const [stage, setStage] = useState<ConversationStage>('idle');
  const [error, setError] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [continuous, setContinuous] = useState(() => {
    try {
      return localStorage.getItem(CONTINUOUS_KEY) === 'true';
    } catch {
      return false;
    }
  });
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
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [browserVoiceURI, setBrowserVoiceURI] = useState(() => {
    try {
      return localStorage.getItem('robovoice_chat_browser_voice') || '';
    } catch {
      return '';
    }
  });
  const [voicePace, setVoicePace] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('robovoice_chat_voice_pace'));
      if (saved >= 0.85 && saved <= 1.15) return saved;
    } catch {
      // O navegador ainda pode usar a velocidade padrão.
    }
    return 1;
  });

  const messagesRef = useRef(messages);
  const stageRef = useRef(stage);
  const continuousRef = useRef(continuous);
  const mountedRef = useRef(true);
  const captureRef = useRef<VoiceCapture | null>(null);
  const generatedAudioControllerRef = useRef(new AIAudioController());
  const speechUtterancesRef = useRef<SpeechSynthesisUtterance[]>([]);
  const speechStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechCancelRef = useRef<(() => void) | null>(null);
  const faceFrameRef = useRef<number | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const operationSequenceRef = useRef(0);
  const operationAbortRef = useRef<AbortController | null>(null);
  const startRecordingRef = useRef<() => void>(() => undefined);
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const keepMessagesAtBottomRef = useRef(true);

  const hasGroqKey = groqCredentials.length > 0 || aiServerStatus.groq;
  const selectedProvider = getAIProvider(assistantPreferences.provider);
  const selectedModel = assistantPreferences.models[assistantPreferences.provider];
  const selectedProviderCredentials = assistantPreferences.provider === 'groq'
    ? groqCredentials
    : orderProviderCredentials(externalVaults[assistantPreferences.provider]);
  const hasSelectedProviderKey = Boolean(
    selectedProviderCredentials.length > 0 || aiServerStatus[assistantPreferences.provider],
  );
  const effectiveProviderId = hasSelectedProviderKey || !hasGroqKey ? assistantPreferences.provider : 'groq';
  const effectiveProvider = getAIProvider(effectiveProviderId);
  const replyProviderLabel = effectiveProviderId !== assistantPreferences.provider
    ? `${effectiveProvider.shortName} · seleção automática`
    : `${effectiveProvider.shortName} · ${selectedProvider.models.find((model) => model.id === selectedModel)?.name || 'modelo padrão'}`;
  const hasEffectiveProviderKey = hasSelectedProviderKey || hasGroqKey;
  const browserRecognitionAvailable = typeof window !== 'undefined'
    && Boolean(getBrowserSpeechRecognitionConstructor(window));
  const canStartVoiceTurn = hasGroqKey || browserRecognitionAvailable;
  const localDemoMode = !hasEffectiveProviderKey;
  const braveCredentials = orderProviderCredentials(externalVaults.brave);
  const cameraAvailable = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const portugueseVoices = useMemo(() => listPortugueseVoices(browserVoices), [browserVoices]);
  const ptBrVoice = useMemo(() => (
    portugueseVoices.find((voice) => voice.voiceURI === browserVoiceURI)
    || portugueseVoices[0]
  ), [browserVoiceURI, portugueseVoices]);
  const chatTtsVoice = isGroqVoiceCompatible(GROQ_ENGLISH_MODEL, groqVoice) ? groqVoice : 'autumn';
  const hasCloudVoiceFallback = Boolean(
    azureApiKey.trim()
    || ttsServerStatus?.azure
    || elevenlabsApiKey.trim()
    || ttsServerStatus?.elevenlabs,
  );
  const voiceOutputReady = voiceOutput === 'browser-ptbr'
    ? (typeof window !== 'undefined' && Boolean(window.speechSynthesis)) || hasCloudVoiceFallback
    : voiceOutput === 'azure-ptbr'
      ? Boolean(azureApiKey.trim() || ttsServerStatus?.azure)
      : voiceOutput === 'elevenlabs-flash'
        ? Boolean(elevenlabsApiKey.trim() || ttsServerStatus?.elevenlabs)
        : hasGroqKey;
  const voiceOutputName = voiceOutput === 'browser-ptbr'
    ? 'Voz do sistema'
    : voiceOutput === 'azure-ptbr'
      ? 'Azure Speech'
      : voiceOutput === 'elevenlabs-flash'
        ? 'ElevenLabs'
        : 'Groq Orpheus';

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

  const clearFaceAnimation = useCallback(() => {
    if (faceFrameRef.current !== null) cancelAnimationFrame(faceFrameRef.current);
    faceFrameRef.current = null;
  }, []);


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
    try {
      localStorage.setItem(CONTINUOUS_KEY, String(enabled));
    } catch {
      // O modo escolhido permanece nesta sessão.
    }
    if (!enabled) clearListeningRestart();
  }, [clearListeningRestart]);

  const stopSpokenOutput = useCallback(() => {
    if (speechStartTimerRef.current) clearTimeout(speechStartTimerRef.current);
    speechStartTimerRef.current = null;
    const cancelSpeech = speechCancelRef.current;
    speechCancelRef.current = null;
    cancelSpeech?.();
    window.speechSynthesis?.cancel();
    speechUtterancesRef.current = [];
    generatedAudioControllerRef.current.stop();
    clearFaceAnimation();
  }, [clearFaceAnimation]);

  const unlockVoiceOutput = useCallback((deviceOnly = false) => {
    if (deviceOnly || (voiceOutput === 'browser-ptbr' && !hasCloudVoiceFallback)) void loadBrowserAudioCore();
    else void generatedAudioControllerRef.current.unlock();
    try {
      window.speechSynthesis?.resume();
    } catch {
      // Alguns navegadores não implementam resume; a tentativa de fala exibirá o diagnóstico real.
    }
  }, [hasCloudVoiceFallback, voiceOutput]);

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

  useEffect(() => {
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
    if (!keepMessagesAtBottomRef.current) return;
    const frame = requestAnimationFrame(() => {
      const viewport = messagesViewportRef.current;
      if (viewport) viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, stage]);

  useEffect(() => {
    if (!window.speechSynthesis) return;
    const loadVoices = () => setBrowserVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    window.addEventListener('focus', loadVoices);
    const retryTimer = window.setTimeout(loadVoices, 500);
    return () => {
      window.clearTimeout(retryTimer);
      window.removeEventListener('focus', loadVoices);
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  useEffect(() => {
    if (!ptBrVoice || browserVoiceURI === ptBrVoice.voiceURI) return;
    setBrowserVoiceURI(ptBrVoice.voiceURI);
  }, [browserVoiceURI, ptBrVoice]);

  useEffect(() => {
    if (!browserVoiceURI) return;
    try {
      localStorage.setItem('robovoice_chat_browser_voice', browserVoiceURI);
    } catch {
      // A preferência continua válida durante a sessão mesmo sem armazenamento.
    }
  }, [browserVoiceURI]);

  useEffect(() => {
    try {
      localStorage.setItem('robovoice_chat_voice_pace', String(voicePace));
    } catch {
      // A velocidade escolhida continua neste turno.
    }
  }, [voicePace]);

  const addExternalCredential = useCallback((
    provider: ExternalCredentialProviderId,
    label: string,
    apiKey: string,
  ): string | null => {
    const validationError = validateProviderApiKey(provider, apiKey);
    if (validationError) return validationError;
    const normalizedKey = normalizeProviderApiKey(apiKey);
    const currentVault = externalVaults[provider];
    if (currentVault.credentials.some((credential) => credential.apiKey === normalizedKey)) {
      return 'Esta chave já está salva no cofre da sessão.';
    }
    if (currentVault.credentials.length >= MAX_PROVIDER_CREDENTIALS) {
      return `É possível salvar até ${MAX_PROVIDER_CREDENTIALS} chaves por provedor.`;
    }
    const credential = createProviderCredential(
      provider,
      normalizedKey,
      label,
      currentVault.credentials.length,
    );
    setExternalVaults((current) => ({
      ...current,
      [provider]: {
        credentials: [...current[provider].credentials, credential],
        activeId: current[provider].activeId || credential.id,
      },
    }));
    return null;
  }, [externalVaults]);

  const removeExternalCredential = useCallback((provider: ExternalCredentialProviderId, credentialId: string) => {
    setExternalVaults((current) => {
      const credentials = current[provider].credentials.filter((credential) => credential.id !== credentialId);
      return {
        ...current,
        [provider]: {
          credentials,
          activeId: current[provider].activeId === credentialId
            ? credentials[0]?.id || ''
            : current[provider].activeId,
        },
      };
    });
    setInvalidExternalCredentialIds((current) => ({
      ...current,
      [provider]: current[provider].filter((id) => id !== credentialId),
    }));
  }, []);

  const selectExternalCredential = useCallback((provider: ExternalCredentialProviderId, credentialId: string) => {
    setExternalVaults((current) => current[provider].credentials.some((credential) => credential.id === credentialId)
      ? { ...current, [provider]: { ...current[provider], activeId: credentialId } }
      : current);
    setInvalidExternalCredentialIds((current) => ({
      ...current,
      [provider]: current[provider].filter((id) => id !== credentialId),
    }));
  }, []);

  const handleExternalCredentialStateChange = useCallback((
    provider: ExternalCredentialProviderId,
    state: ProviderCredentialAttemptState,
  ) => {
    setInvalidExternalCredentialIds((current) => ({
      ...current,
      [provider]: Array.from(new Set([...current[provider], ...state.rejectedIds])),
    }));
    if (!state.activeId) return;
    setExternalVaults((current) => current[provider].credentials.some((credential) => credential.id === state.activeId)
      ? { ...current, [provider]: { ...current[provider], activeId: state.activeId || current[provider].activeId } }
      : current);
  }, []);

  const createVaultActions = useCallback((provider: ExternalCredentialProviderId): CredentialVaultActions => ({
    vault: externalVaults[provider],
    invalidIds: invalidExternalCredentialIds[provider],
    add: (label, apiKey) => addExternalCredential(provider, label, apiKey),
    remove: (credentialId) => removeExternalCredential(provider, credentialId),
    select: (credentialId) => selectExternalCredential(provider, credentialId),
  }), [addExternalCredential, externalVaults, invalidExternalCredentialIds, removeExternalCredential, selectExternalCredential]);

  const selectedProviderVaultActions = useMemo(() => (
    assistantPreferences.provider === 'groq'
      ? undefined
      : createVaultActions(assistantPreferences.provider)
  ), [assistantPreferences.provider, createVaultActions]);
  const braveVaultActions = useMemo(() => createVaultActions('brave'), [createVaultActions]);

  const speakWithBrowserAttempt = useCallback((
    text: string,
    signal: AbortSignal,
    selectedBrowserVoice: SpeechSynthesisVoice | null,
  ): Promise<void> => {
    return new Promise((resolve, reject) => {
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance !== 'function') {
        reject(new Error('Este navegador não oferece síntese de voz em português.'));
        return;
      }

      clearFaceAnimation();
      const spokenText = text;
      const chunks = segmentSpeechText(spokenText, 280);
      const words = wordSpans(spokenText);
      let completedChunks = 0;
      let settled = false;
      let started = false;
      let lastWordIndex = -1;
      let lastProgress = 0;
      let lastBoundaryAt = 0;
      let lastPaintAt = 0;
      let wordStartedAt = 0;
      let wordVisemes: ReturnType<typeof wordToVisemes> = [];
      let activeChunk: { start: number; length: number; startedAt: number; duration: number } | null = null;
      let drawnViseme: VisemeType | undefined;
      let drawnProgress = -1;
      let abortListener: (() => void) | null = null;
      let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
      let startWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
      const estimatedPlaybackDuration = estimateSpeechDurationMs(spokenText, voicePace);

      const finish = (playbackError?: Error) => {
        if (settled) return;
        settled = true;
        if (speechStartTimerRef.current) clearTimeout(speechStartTimerRef.current);
        speechStartTimerRef.current = null;
        if (watchdogTimer) clearTimeout(watchdogTimer);
        watchdogTimer = null;
        if (startWatchdogTimer) clearTimeout(startWatchdogTimer);
        startWatchdogTimer = null;
        clearFaceAnimation();
        speechUtterancesRef.current = [];
        if (speechCancelRef.current === cancelPlayback) speechCancelRef.current = null;
        if (abortListener) signal.removeEventListener('abort', abortListener);
        if (started) onSpeechEnd?.();
        if (playbackError) reject(started ? new InterruptedVoiceError(playbackError) : playbackError);
        else resolve();
      };
      const cancelPlayback = () => {
        finish();
        if (synth.speaking || synth.pending) synth.cancel();
      };
      const failPlayback = (error: Error) => {
        if (settled) return;
        finish(error);
        if (synth.speaking || synth.pending) synth.cancel();
      };
      speechCancelRef.current = cancelPlayback;
      abortListener = cancelPlayback;
      signal.addEventListener('abort', abortListener, { once: true });
      watchdogTimer = setTimeout(() => {
        failPlayback(new Error('A voz do navegador parou de responder. Selecione outra voz ou use o Azure Speech.'));
      }, Math.min(120_000, Math.max(12_000, estimatedPlaybackDuration * 2 + 5_000)));

      const animateWordAt = (globalCharIndex: number, now: number) => {
        let wordIndex = lastWordIndex;
        let nextWord = words[wordIndex + 1];
        while (nextWord && nextWord.start <= globalCharIndex) {
          wordIndex += 1;
          nextWord = words[wordIndex + 1];
        }
        const word = words[wordIndex]?.word || '';
        if (!word || wordIndex <= lastWordIndex) return;
        lastWordIndex = wordIndex;
        lastProgress = words[wordIndex].start / spokenText.length;
        wordStartedAt = now;
        onSpeechWord?.(word, wordIndex);

        const estimatedDuration = Math.max(180, Math.min(680, (word.length * 66) / voicePace));
        wordVisemes = wordToVisemes(word, estimatedDuration);
      };

      const drawFace = (now: number) => {
        if (settled) return;
        faceFrameRef.current = requestAnimationFrame(drawFace);
        if (now - lastPaintAt < 33) return;
        lastPaintAt = now;

        if (activeChunk && now - lastBoundaryAt >= 340) {
          const fraction = Math.min(0.999, Math.max(0, (now - activeChunk.startedAt) / activeChunk.duration));
          animateWordAt(activeChunk.start + fraction * activeChunk.length, now);
        }

        let viseme: VisemeType = 'REST';
        if (activeChunk) {
          let end = wordStartedAt;
          for (const item of wordVisemes) {
            end += item.durationMs;
            if (now < end) {
              viseme = item.viseme;
              break;
            }
          }
        }
        if (viseme === drawnViseme && lastProgress === drawnProgress) return;
        drawnViseme = viseme;
        drawnProgress = lastProgress;
        const level = viseme === 'REST' ? 0.04 : Math.min(0.86, 0.22 + VISEME_TARGETS[viseme].openY * 0.62);
        onSpeechFrame?.(level, viseme, lastProgress);
      };

      const utterances = chunks.map((chunk, chunkIndex) => {
        const utterance = new SpeechSynthesisUtterance(chunk.text);
        utterance.lang = selectedBrowserVoice?.lang.replace(/_/g, '-') || 'pt-BR';
        utterance.voice = selectedBrowserVoice;
        utterance.rate = voicePace;
        utterance.pitch = 1;
        utterance.volume = volume;
        utterance.onstart = () => {
          if (settled) return;
          const now = performance.now();
          activeChunk = { start: chunk.start, length: chunk.text.length, startedAt: now, duration: estimateSpeechDurationMs(chunk.text, voicePace) };
          lastBoundaryAt = now;
          if (!started) {
            started = true;
            if (startWatchdogTimer) clearTimeout(startWatchdogTimer);
            startWatchdogTimer = null;
            onSpeechStart?.(spokenText);
            faceFrameRef.current = requestAnimationFrame(drawFace);
          }
          animateWordAt(chunk.start, now);
        };
        utterance.onboundary = (event) => {
          if (settled || (event.name && event.name !== 'word')) return;
          lastBoundaryAt = performance.now();
          animateWordAt(chunk.start + event.charIndex, lastBoundaryAt);
        };
        utterance.onend = () => {
          if (settled) return;
          activeChunk = null;
          completedChunks += 1;
          if (completedChunks === chunks.length) finish();
        };
        utterance.onerror = (event) => {
          if ((event.error === 'canceled' || event.error === 'interrupted') && signal.aborted) finish();
          else failPlayback(new Error(`A voz falhou no trecho ${chunkIndex + 1}. Escolha outra voz e tente novamente.`));
        };
        return utterance;
      });

      if (utterances.length === 0) {
        finish();
        return;
      }
      speechUtterancesRef.current = utterances;
      const enqueueSpeech = () => {
        speechStartTimerRef.current = null;
        if (!mountedRef.current || settled || signal.aborted) return finish();
        try {
          for (const utterance of utterances) {
            if (settled || signal.aborted) break;
            synth.speak(utterance);
          }
        } catch {
          failPlayback(new Error('A voz do dispositivo não iniciou.'));
        }
      };
      startWatchdogTimer = setTimeout(() => {
        if (started || settled) return;
        failPlayback(new Error('A voz selecionada não iniciou no navegador.'));
      }, 4_000);
      if (synth.speaking || synth.pending) {
        synth.cancel();
        speechStartTimerRef.current = setTimeout(enqueueSpeech, 70);
      } else {
        enqueueSpeech();
      }
    });
  }, [clearFaceAnimation, onSpeechEnd, onSpeechFrame, onSpeechStart, onSpeechWord, voicePace, volume]);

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

  const playGeneratedAudio = useCallback(async (
    audioBlob: Blob,
    text: string,
    signal: AbortSignal,
    providerName: string,
    playbackRate = 1,
  ): Promise<void> => {
    if (signal.aborted) return;
    const audioUrl = URL.createObjectURL(audioBlob);
    const words = wordSpans(text);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let started = false;
      let lastWordIndex = -1;
      let abortListener: (() => void) | null = null;
      const finish = (playbackError?: unknown) => {
        if (settled) return;
        settled = true;
        if (speechCancelRef.current === cancelPlayback) speechCancelRef.current = null;
        if (abortListener) signal.removeEventListener('abort', abortListener);
        onSpeechEnd?.();
        if (playbackError) {
          const error = playbackError instanceof Error ? playbackError : new Error(`O áudio gerado pela ${providerName} não pôde ser reproduzido.`);
          reject(started ? new InterruptedVoiceError(error) : error);
        } else resolve();
      };
      const cancelPlayback = () => {
        generatedAudioControllerRef.current.stop();
        finish();
      };
      speechCancelRef.current = cancelPlayback;
      abortListener = cancelPlayback;
      signal.addEventListener('abort', abortListener, { once: true });
      if (signal.aborted) {
        URL.revokeObjectURL(audioUrl);
        finish();
        return;
      }
      void generatedAudioControllerRef.current.play({
        audioUrl,
        volume,
        playbackRate,
        onPlay: () => {
          started = true;
          onSpeechStart?.(text);
        },
        onFrame: (level, viseme, progress) => {
          onSpeechFrame?.(level, viseme, progress);
          const wordIndex = Math.min(words.length - 1, Math.max(0, Math.floor(progress * words.length)));
          if (wordIndex !== lastWordIndex && words[wordIndex]) {
            lastWordIndex = wordIndex;
            onSpeechWord?.(words[wordIndex].word, wordIndex);
          }
        },
        onEnded: () => finish(),
        onStopped: () => finish(),
        onError: (playbackError) => finish(playbackError),
      }).catch((playbackError) => finish(playbackError));
    });
  }, [onSpeechEnd, onSpeechFrame, onSpeechStart, onSpeechWord, volume]);

  const speakWithGroq = useCallback(async (text: string, signal: AbortSignal): Promise<void> => {
    const audioBlob = await synthesizeGroqAudio({
      credentials: groqCredentials,
      onCredentialStateChange: onGroqCredentialStateChange,
      model: GROQ_ENGLISH_MODEL,
      voice: chatTtsVoice,
      input: takeCodePoints(text, 1_200),
      speed: voicePace,
      signal,
    });
    await playGeneratedAudio(audioBlob, text, signal, 'Groq');
  }, [chatTtsVoice, groqCredentials, onGroqCredentialStateChange, playGeneratedAudio, voicePace]);

  const speakWithAzure = useCallback(async (text: string, signal: AbortSignal): Promise<void> => {
    const audioBlob = await synthesizeAzureAudio({
      apiKey: azureApiKey,
      region: azureRegion,
      voice: azureVoice,
      input: text,
      speed: voicePace,
      signal,
    });
    await playGeneratedAudio(audioBlob, text, signal, 'Azure Speech');
  }, [azureApiKey, azureRegion, azureVoice, playGeneratedAudio, voicePace]);

  const speakWithElevenLabs = useCallback(async (text: string, signal: AbortSignal): Promise<void> => {
    const audioBlob = await synthesizeElevenLabsAudio({
      apiKey: elevenlabsApiKey,
      voiceId: elevenlabsVoiceId,
      modelId: elevenlabsModelId,
      text,
      signal,
    });
    await playGeneratedAudio(audioBlob, text, signal, 'ElevenLabs', voicePace);
  }, [elevenlabsApiKey, elevenlabsModelId, elevenlabsVoiceId, playGeneratedAudio, voicePace]);

  const speakResponse = useCallback(async (reply: string, signal: AbortSignal) => {
    const text = prepareTextForSpeech(reply);
    if (!text || signal.aborted) return;
    if (voiceOutput === 'browser-ptbr') {
      try {
        await speakWithBrowser(text, signal);
      } catch (browserVoiceError) {
        if (signal.aborted || browserVoiceError instanceof InterruptedVoiceError) throw browserVoiceError;

        let fallbackName = '';
        if (azureApiKey.trim() || ttsServerStatus?.azure) {
          await speakWithAzure(text, signal);
          fallbackName = 'Azure Speech';
        } else if (elevenlabsApiKey.trim() || ttsServerStatus?.elevenlabs) {
          await speakWithElevenLabs(text, signal);
          fallbackName = 'ElevenLabs';
        } else {
          throw browserVoiceError;
        }

        if (mountedRef.current) {
          setVoiceNotice(`A voz do dispositivo não iniciou; usei ${fallbackName} automaticamente nesta resposta.`);
        }
      }
      return;
    }

    try {
      if (voiceOutput === 'groq-orpheus') await speakWithGroq(text, signal);
      else if (voiceOutput === 'azure-ptbr') await speakWithAzure(text, signal);
      else await speakWithElevenLabs(text, signal);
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
  }, [azureApiKey, elevenlabsApiKey, speakWithAzure, speakWithBrowser, speakWithElevenLabs, speakWithGroq, ttsServerStatus, voiceOutput, voiceOutputName]);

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
      if (!hasEffectiveProviderKey) {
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
    hasEffectiveProviderKey,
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
    stopSpokenOutput();
    updateToolActivity({ kind: 'idle' });
    updateStage('idle');
  }, [cancelActiveOperation, clearListeningRestart, stopSpokenOutput, updateStage, updateToolActivity]);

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

  const replayMessage = useCallback((text: string, deviceOnly = false) => {
    if (!mountedRef.current || document.hidden || stageRef.current !== 'idle' || captureRef.current) return;
    clearListeningRestart();
    unlockVoiceOutput(deviceOnly);
    const operation = beginOperation();
    setError('');
    setVoiceNotice('');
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
        setError(replayError instanceof Error ? replayError.message : 'Não foi possível reproduzir a resposta.');
      });
  }, [beginOperation, browserVoiceURI, clearListeningRestart, operationIsCurrent, portugueseVoices,
    speakResponse, speakWithBrowserAttempt, unlockVoiceOutput, updateStage]);

  const repeatAnswer = useCallback(() => {
    replayMessage(sessionReply || SOUND_CHECK_GREETING, true);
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
  const renderedMessages = useMemo(() => messages.map((message, index) => (
    <div key={`${message.role}-${index}`} className={`flex items-start gap-2 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      {message.role === 'assistant' && <div className="mt-1 rounded-lg bg-violet-500/15 p-2 text-violet-300"><Bot className="h-4 w-4" /></div>}
      <div className={`min-w-0 max-w-[82%] [overflow-wrap:anywhere] rounded-2xl px-4 py-3 text-sm leading-relaxed ${message.role === 'user' ? 'bg-cyan-500 text-black' : 'border border-white/10 bg-white/5 text-slate-200'}`}>
        <p>{message.content}</p>
        {message.role === 'assistant' && (
          <button type="button" onClick={() => replayMessage(message.content)} disabled={!canReplayMessages} className="mt-2 flex min-h-11 items-center gap-1 text-sm text-violet-300 hover:text-white disabled:opacity-40">
            <Volume2 className="h-3 w-3" /> Ouvir novamente
          </button>
        )}
      </div>
      {message.role === 'user' && <div className="mt-1 rounded-lg bg-cyan-500/15 p-2 text-cyan-300"><User className="h-4 w-4" /></div>}
    </div>
  )), [canReplayMessages, messages, replayMessage]);

  const previewBrowserVoice = () => {
    if (stageRef.current !== 'idle' || (!window.speechSynthesis && !hasCloudVoiceFallback)) return;
    clearListeningRestart();
    unlockVoiceOutput();
    const operation = beginOperation();
    setError('');
    updateStage('speaking');
    void speakResponse(
      'Olá! Agora minha voz está mais fluida, natural e pronta para conversar com você.',
      operation.controller.signal,
    )
      .then(() => {
        if (operationIsCurrent(operation.id)) updateStage('idle');
      })
      .catch((previewError) => {
        if (!operationIsCurrent(operation.id) || operation.controller.signal.aborted) return;
        updateStage('idle');
        setError(previewError instanceof Error ? previewError.message : 'Não foi possível testar esta voz.');
      });
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelActiveOperation();
      captureRef.current?.cancel();
      captureRef.current = null;
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      stopSpokenOutput();
      generatedAudioControllerRef.current.destroy();
      onToolActivityChange?.({ kind: 'idle' });
    };
  }, [cancelActiveOperation, onToolActivityChange, stopSpokenOutput]);

  const canSend = stage === 'listening' || stage === 'ready';
  const isIdle = stage === 'idle' && !waitingToListen;
  const actionLabel = waitingToListen ? 'Pausar escuta'
    : stage === 'idle' ? 'Ouvir'
      : canSend ? 'Enviar'
        : stage === 'speaking' ? 'Interromper' : 'Cancelar';

  return (
    <section className="rv-panel min-w-0 max-w-full p-4 sm:p-7">
      <div className="flex flex-col gap-5">
        <div className="rv-workspace-divider flex flex-col items-start justify-between gap-3 lg:flex-row lg:items-center">
          <WorkspaceHeading
            section="chat"
            title="Conversa por voz"
            description={localDemoMode
              ? 'Experimente o microfone com a voz do dispositivo ou conecte um provedor de IA.'
              : `${hasGroqKey ? 'O Groq' : 'O navegador'} transcreve o áudio. ${effectiveProvider.shortName} usa a personalidade, o conhecimento e as ferramentas configuradas.`}
          />
          <div className={`flex max-w-full shrink-0 items-center gap-2 rounded-full border px-3 py-2 ${stage === 'idle' && !hasEffectiveProviderKey ? 'border-amber-300/20 bg-amber-300/[0.06]' : 'border-white/10 bg-black/30'}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${stage === 'idle' ? (!hasEffectiveProviderKey ? 'bg-amber-300' : 'bg-emerald-400') : 'animate-pulse bg-cyan-400'}`} />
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
          <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-3">
            <div className="mb-1 flex items-center gap-2 text-cyan-300"><AudioLines className="h-4 w-4" /><b className="text-xs">1. Entende sua voz</b></div>
            <p className="text-xs text-slate-400">{hasGroqKey ? `${GROQ_TRANSCRIPTION_MODELS.find((model) => model.id === transcriptionModel)?.name} em português` : browserRecognitionAvailable ? 'Reconhecimento do próprio navegador, sem chave' : 'Digitação disponível neste navegador'}</p>
          </div>
          <div className="rounded-2xl border border-violet-500/20 bg-violet-500/5 p-3">
            <div className="mb-1 flex items-center gap-2 text-violet-300"><Zap className="h-4 w-4" /><b className="text-xs">2. Formula a resposta</b></div>
            <p className="text-xs text-slate-400">{localDemoMode ? 'Demonstração local imediata' : replyProviderLabel}</p>
          </div>
          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3">
            <div className="mb-1 flex items-center gap-2 text-amber-300"><Volume2 className="h-4 w-4" /><b className="text-xs">3. Responde falando</b></div>
            <p className="text-xs text-slate-400">{voiceOutputReady ? voiceOutputName : `${voiceOutputName} · requer configuração`}</p>
          </div>
          </div>}
        </details>

        {(!hasSelectedProviderKey || !canStartVoiceTurn) && (
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="text-sm font-semibold text-amber-50">{localDemoMode ? 'Experimente a Aura sem chave' : !canStartVoiceTurn ? 'Converse por texto' : 'Usando o Groq nas respostas'}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{localDemoMode ? 'Conecte um provedor na Central da IA para usar sua base de conhecimento.' : !canStartVoiceTurn ? 'Para falar neste navegador, conecte o Groq.' : `Ainda falta configurar ${selectedProvider.shortName}.`}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <span className={`rounded-full border px-2.5 py-1 ${canStartVoiceTurn ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200' : 'border-amber-300/20 bg-amber-300/[0.08] text-amber-100'}`}>Microfone · {hasGroqKey ? 'Groq' : browserRecognitionAvailable ? 'navegador' : 'use texto'}</span>
                  <span className={`rounded-full border px-2.5 py-1 ${hasEffectiveProviderKey ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200' : 'border-violet-300/20 bg-violet-300/[0.08] text-violet-100'}`}>Respostas · {hasEffectiveProviderKey ? effectiveProvider.shortName : 'demonstração local'}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              {!hasGroqKey && (
                <button type="button" onClick={() => onOpenStudio('groq')} className="min-h-11 whitespace-nowrap rounded-xl bg-amber-300 px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-200">
                  Configurar Groq
                </button>
              )}
              {!hasSelectedProviderKey && hasGroqKey && assistantPreferences.provider !== 'groq' && (
                <button type="button" onClick={() => setAssistantPreferences((current) => ({ ...current, provider: 'groq' }))} className="rounded-xl border border-violet-300/25 bg-violet-300/10 px-3 py-2 text-xs font-bold text-violet-100 hover:bg-violet-300/20">
                  Usar Groq nas respostas
                </button>
              )}
              {!hasSelectedProviderKey && assistantPreferences.provider !== 'groq' && (
                <a href={selectedProvider.apiKeyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-white/10">
                  Chave {selectedProvider.shortName} <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        )}

        <AssistantSettings
          preferences={assistantPreferences}
          onChange={setAssistantPreferences}
          selectedProviderVault={selectedProviderVaultActions}
          selectedProviderServerConfigured={aiServerStatus[assistantPreferences.provider]}
          groqCredentialCount={groqCredentials.length}
          onOpenGroqSettings={() => onOpenStudio('groq')}
          braveVault={braveVaultActions}
          braveServerConfigured={aiServerStatus.brave}
          cameraAvailable={cameraAvailable}
          disabled={stage !== 'idle'}
        />

        <div className="grid gap-4 items-start md:grid-cols-[minmax(0,1fr)_minmax(17rem,19rem)]">
          <div className="order-last flex h-[clamp(20rem,60dvh,29rem)] min-h-80 min-w-0 flex-col rounded-2xl border border-white/10 bg-[#08080A] md:order-first">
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
                  <div className="pointer-events-none absolute inset-0 opacity-40 [background-image:linear-gradient(90deg,transparent,rgba(255,255,255,.08),transparent)] [background-size:220%_100%] animate-[shimmer_1.8s_linear_infinite]" />
                  <div className="relative flex items-center gap-3">
                    <div className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border ${toolActivity.kind === 'searching' || toolActivity.kind === 'search-complete' ? 'border-sky-300/30 bg-sky-400/10 text-sky-200' : toolActivity.kind === 'tool-error' ? 'border-rose-300/30 bg-rose-400/10 text-rose-200' : 'border-fuchsia-300/30 bg-fuchsia-400/10 text-fuchsia-200'}`}>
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
                <div className="flex h-full min-h-[250px] flex-col items-center justify-center text-center">
                  <div className="mb-4 rounded-full border border-cyan-500/20 bg-cyan-500/10 p-5 text-cyan-400">
                    <Mic className="h-8 w-8" />
                  </div>
                  <p className="font-semibold text-slate-200">Fale naturalmente ou digite uma mensagem</p>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-400">{localDemoMode ? 'Experimente perguntar como funciona o robô.' : 'Use o microfone ou envie sua pergunta por texto.'}</p>
                </div>
              ) : renderedMessages}
              {capturedPhotos.map((photo) => (
                <figure key={photo.id} className="ml-auto max-w-sm overflow-hidden rounded-2xl border border-fuchsia-400/20 bg-fuchsia-500/5 p-2">
                  <img src={photo.dataUrl} alt="Foto capturada pela assistente" className="max-h-64 w-full rounded-xl object-contain" />
                  <figcaption className="mt-1.5 flex items-center justify-between gap-3 px-1 text-xs text-fuchsia-200">
                    <span className="flex items-center gap-1.5"><Camera className="h-3 w-3" /> Foto capturada · {photo.width}×{photo.height}</span>
                    <button type="button" onClick={() => downloadCameraPhoto(photo)} className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-300/15 px-2 py-1 font-semibold text-fuchsia-200 hover:border-fuchsia-300/35 hover:text-white" aria-label="Salvar esta foto em JPG"><Download className="h-3 w-3" /> Salvar</button>
                  </figcaption>
                </figure>
              ))}
              {webSearches.map((search) => (
                <div key={search.id} className="rounded-2xl border border-sky-400/20 bg-sky-500/5 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-sky-300">Fontes da pesquisa: {search.query}</p>
                  <div className="mt-2 space-y-1.5">
                    {search.results.length === 0 ? <p className="text-xs text-slate-400">Nenhum resultado encontrado.</p> : search.results.map((result) => (
                      <a key={result.url} href={result.url} target="_blank" rel="noreferrer" className="block rounded-lg border border-white/8 bg-black/20 px-2.5 py-2 hover:border-sky-400/30">
                        <span className="flex items-center gap-1 text-xs font-semibold text-sky-200">{result.title} <ExternalLink className="h-3 w-3 shrink-0" /></span>
                        {result.description && <span className="mt-0.5 block line-clamp-2 text-xs leading-relaxed text-slate-400">{result.description}</span>}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {error && (
              <div role="alert" className="mx-4 mb-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}
            {!error && voiceNotice && (
              <div role="status" className="mx-4 mb-3 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-3 text-xs leading-relaxed text-amber-100">
                <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>{voiceNotice}</span>
              </div>
            )}

            <MessageForm stage={stage} inputRef={textInputRef} send={sendText}/>
          </div>

          <aside className="order-first flex min-w-0 flex-col gap-3 rounded-2xl border border-white/10 bg-black/20 p-3 md:order-last" aria-label="Controles da conversa por voz">
            <div className="flex flex-col items-center gap-2 py-1">
              {canSend ? (
                <button type="button" onClick={finishRecording} className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-full border-4 border-emerald-400/30 bg-emerald-300 font-semibold text-slate-950 hover:bg-emerald-200" aria-label="Enviar fala para responder">
                  <Send className="h-6 w-6" aria-hidden="true" /> Enviar
                </button>
              ) : (
                <button type="button" onClick={() => void startRecording()} disabled={stage !== 'idle'} className={`flex h-24 w-24 items-center justify-center rounded-full border-4 text-black transition disabled:opacity-40 ${canStartVoiceTurn ? 'border-cyan-400/30 bg-cyan-500 shadow-[0_0_30px_rgba(6,182,212,0.35)] hover:bg-cyan-400' : 'border-amber-300/30 bg-amber-400 shadow-[0_0_30px_rgba(251,191,36,0.2)] hover:bg-amber-300'}`} aria-label={canStartVoiceTurn ? 'Começar a falar' : 'Usar a alternativa por texto'}>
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
              <button type="button" onClick={stopConversationActivity} disabled={stage === 'idle' && !waitingToListen} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5 disabled:opacity-40">
                <Radio className="h-3.5 w-3.5" /> Encerrar
              </button>
              <button type="button" onClick={() => setShowClearConfirmation(true)} disabled={messages.length === 0 && capturedPhotos.length === 0 && webSearches.length === 0} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300 hover:text-rose-300 disabled:opacity-40">
                <Trash2 className="h-3.5 w-3.5" /> Limpar
              </button>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
              <span>
                <b className="block text-sm text-slate-200">Conversa contínua</b>
                <span className="text-sm text-slate-400">{continuous ? 'Volta a ouvir após responder' : 'Por toque, ideal para locais com barulho'}</span>
              </span>
              <input type="checkbox" checked={continuous} disabled={canSend || stage === 'acquiring' || stage === 'transcribing'} onChange={(event) => setContinuousMode(event.target.checked)} className="h-5 w-5 shrink-0 accent-cyan-500" />
            </label>

            <details className="rounded-xl border border-white/10 bg-white/[0.025]"
              onToggle={e=>{ if (e.currentTarget.open) setVoiceSettingsLoaded(true); }}>
              <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-100">
                Ajustes de voz
                <span className={`mt-1 block text-xs font-normal ${voiceOutputReady ? 'text-slate-400' : 'text-amber-200'}`}>
                  {voiceOutputName} · {voiceOutputReady ? `${voicePace.toFixed(2).replace('.', ',')}×` : 'Configurar voz'}
                </span>
              </summary>
              {voiceSettingsLoaded && <div className="space-y-4 border-t border-white/10 p-3">
                <div>
                  <label htmlFor="voice-chat-transcription-model" className="mb-1.5 block text-xs font-semibold text-slate-400">Como entende sua voz</label>
                  <select
                    id="voice-chat-transcription-model"
                    value={transcriptionModel}
                    onChange={(event) => setTranscriptionModel(event.target.value)}
                    disabled={stage !== 'idle' || !hasGroqKey}
                    className="min-h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#09090B] px-2 py-2 text-sm text-white outline-hidden focus:border-cyan-500"
                  >
                    {!hasGroqKey && <option value={transcriptionModel}>{browserRecognitionAvailable ? 'Microfone do navegador' : 'Entrada por texto'}</option>}
                    {hasGroqKey && GROQ_TRANSCRIPTION_MODELS.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
                  </select>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{hasGroqKey ? GROQ_TRANSCRIPTION_MODELS.find((model) => model.id === transcriptionModel)?.description : browserRecognitionAvailable ? 'O reconhecimento do navegador pode usar a internet.' : 'A caixa de texto continua disponível sem configuração.'}</p>
                </div>
                <div className="rounded-xl border border-violet-400/15 bg-violet-400/[0.045] p-3">
                  <p className="text-xs font-semibold text-slate-400">Resposta inteligente</p>
                  <p className="mt-1 text-xs font-semibold text-violet-100">{localDemoMode ? 'Demonstração local · sem chave' : replyProviderLabel}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{localDemoMode ? 'Conecte um provedor na Central da IA para conversar além da demonstração.' : 'Altere o modelo na Central da IA.'}</p>
                </div>

                <div>
                  <label htmlFor="voice-chat-output" className="mb-1.5 block text-xs font-semibold text-slate-400">Voz da resposta</label>
                  <select id="voice-chat-output" value={voiceOutput} onChange={(event) => setVoiceOutput(event.target.value as VoiceOutput)} disabled={stage !== 'idle'} className="min-h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#09090B] px-2 py-2 text-sm text-white outline-hidden focus:border-amber-500">
                    <option value="browser-ptbr">Voz do sistema</option>
                    <option value="azure-ptbr">Azure Neural PT-BR</option>
                    <option value="elevenlabs-flash">ElevenLabs</option>
                    <option value="groq-orpheus">Groq Orpheus</option>
                  </select>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {voiceOutput === 'browser-ptbr'
                      ? 'A fala usa a voz do dispositivo.'
                      : voiceOutput === 'azure-ptbr'
                        ? `Voz ${azureVoice.replace(/^pt-BR-|Neural$/gu, '')} em português brasileiro, com áudio em MP3.`
                        : voiceOutput === 'elevenlabs-flash'
                          ? 'Voz multilíngue. Verifique os créditos na sua conta.'
                          : `Orpheus ${chatTtsVoice} é indicado para texto em inglês. Para português, escolha uma das outras vozes.`}
                  </p>
                  {voiceOutput !== 'browser-ptbr' && !voiceOutputReady && (
                    <button type="button" disabled={stage !== 'idle'} onClick={() => onOpenStudio(voiceOutput === 'azure-ptbr' ? 'azure' : voiceOutput === 'groq-orpheus' ? 'groq' : 'elevenlabs')} className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-amber-400/20 text-sm font-medium text-amber-300 hover:text-white disabled:opacity-50">
                      Configurar no Estúdio
                    </button>
                  )}
                </div>

                {voiceOutput === 'browser-ptbr' && (
                  <div className="rounded-xl border border-cyan-500/15 bg-cyan-500/5 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <label htmlFor="voice-chat-browser-voice" className="text-xs font-semibold text-slate-400">Voz brasileira</label>
                      <button
                        type="button"
                        onClick={previewBrowserVoice}
                        disabled={stage !== 'idle' || (!window.speechSynthesis && !hasCloudVoiceFallback)}
                        className="flex min-h-11 items-center gap-1 rounded-lg border border-cyan-400/20 px-2 py-1 text-xs font-semibold text-cyan-300 transition hover:border-cyan-300/50 hover:text-white disabled:opacity-40"
                      >
                        <Volume2 className="h-3 w-3" /> Testar
                      </button>
                    </div>
                    <select
                      id="voice-chat-browser-voice"
                      value={ptBrVoice?.voiceURI || ''}
                      onChange={(event) => setBrowserVoiceURI(event.target.value)}
                      disabled={stage !== 'idle' || portugueseVoices.length === 0}
                      className="mt-2 min-h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#09090B] px-2 py-2 text-sm text-white outline-hidden focus:border-cyan-500"
                    >
                      {portugueseVoices.length === 0 && <option value="">Nenhuma voz em português encontrada</option>}
                      {portugueseVoices.map((voice, index) => (
                        <option key={voice.voiceURI} value={voice.voiceURI}>
                          {voice.name}{index === 0 && portugueseVoices.length > 1 ? ' — sugerida' : ''}
                        </option>
                      ))}
                    </select>
                    {portugueseVoices.length === 1 && (
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">
                        Este navegador oferece uma voz em português. As vozes do Azure Speech e da ElevenLabs aparecem na seleção de provedores e exigem uma chave.
                      </p>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label htmlFor="voice-chat-pace" className="text-xs font-semibold text-slate-400">Ritmo da fala</label>
                    <span className="text-xs font-semibold text-cyan-300">{voicePace.toFixed(2).replace('.', ',')}x</span>
                  </div>
                  <input
                    id="voice-chat-pace"
                    type="range"
                    min="0.85"
                    max="1.15"
                    step="0.05"
                    value={voicePace}
                    onChange={(event) => setVoicePace(Number(event.target.value))}
                    disabled={stage !== 'idle'}
                    className="w-full accent-cyan-400 disabled:opacity-40"
                  />
                  <div className="mt-1 flex justify-between text-xs text-slate-400"><span>Calma</span><span>Natural</span><span>Ágil</span></div>
                </div>

                <details className="text-sm text-slate-300">
                  <summary className="cursor-pointer py-3">Atalho de voz na apresentação</summary>
                  <p id="voice-repeat-tip" className="leading-relaxed">
                    Com a conversa em repouso, mantenha o dedo no rosto para repetir a última resposta com a voz do aparelho.
                    Antes da primeira resposta, a Aura diz uma saudação.
                  </p>
                  <button
                    type="button"
                    onClick={repeatAnswer}
                    disabled={stage !== 'idle'}
                    aria-describedby="voice-repeat-tip"
                    className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/30 px-3 text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-50"
                  >
                    <Volume2 size={18} aria-hidden="true" /> {sessionReply ? 'Repetir última resposta' : 'Ouvir saudação'}
                  </button>
                </details>
              </div>}
            </details>
          </aside>
        </div>
      </div>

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
            <p role="alert" className="pointer-events-auto mb-2 max-h-[25dvh] max-w-lg overflow-auto rounded-xl border border-rose-300/30 bg-slate-950/95 px-3 py-2 text-center text-sm text-rose-100">
              {error}
            </p>
          )}
          <div className="pointer-events-auto relative flex w-full max-w-[18rem] items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/95 p-1.5 text-slate-100">
            <button
              type="button"
              onClick={isIdle ? startRecording : canSend ? finishRecording : stopConversationActivity}
              aria-label={canSend ? 'Enviar fala e responder' : actionLabel}
              className={`inline-flex min-h-12 min-w-0 flex-1 touch-manipulation items-center justify-center gap-2 rounded-full px-2 py-1 font-semibold text-slate-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 ${canSend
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
                className="inline-flex min-h-12 w-[6.75rem] items-center justify-center gap-1 rounded-full text-sm text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"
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
                className={`inline-flex min-h-12 w-[6.75rem] items-center justify-center gap-1 rounded-full text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-60 ${continuous ? 'text-emerald-200' : 'text-slate-200'}`}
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
