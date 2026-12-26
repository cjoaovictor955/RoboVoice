import React, { useState } from 'react';
import {
  Bot, Check, Cloud, ExternalLink, Eye, EyeOff, Flame, Key, Plus, RefreshCw,
  ShieldCheck, Sparkles, Trash2, Zap,
} from 'lucide-react';
import type { TTSEngineType } from '../types';
import { isGitHubPages } from '../utils/runtimeMode';
import {
  GROQ_MODELS,
  GROQ_EMOTION_TAGS,
  getGroqModel,
  getGroqVoicesForModel,
  testGroqConnection,
  OPENAI_VOICES,
  ELEVENLABS_VOICES,
  ELEVENLABS_MODELS,
  AZURE_DEFAULT_REGION,
  AZURE_DEFAULT_VOICE,
  AZURE_PT_BR_VOICES,
  listElevenLabsVoices,
} from '../utils/ttsService';
import type { ElevenLabsAccountVoice, TtsServerStatus } from '../utils/ttsService';
import {
  GroqCredential,
  GroqCredentialAttemptState,
  GROQ_MAX_SAVED_CREDENTIALS,
  maskGroqApiKey,
  orderGroqCredentials,
} from '../utils/groqCredentials';

export interface StudioCloudProps {
  keyFieldRef?: (input: HTMLInputElement | null) => void;
  // Groq
  groqCredentials: GroqCredential[];
  activeGroqCredentialId: string;
  invalidGroqCredentialIds: string[];
  onAddGroqCredential: (label: string, apiKey: string) => string | null;
  onRemoveGroqCredential: (credentialId: string) => void;
  onSelectGroqCredential: (credentialId: string) => void;
  onGroqCredentialStateChange: (state: GroqCredentialAttemptState) => void;
  groqVoice: string;
  setGroqVoice: (voice: string) => void;
  groqModel: string;
  setGroqModel: (model: string) => void;
  groqServerConfigured: boolean | null;
  ttsServerStatus: TtsServerStatus | null;
  onDismissTtsError: () => void;
  // OpenAI
  openaiApiKey: string;
  setOpenaiApiKey: (key: string) => void;
  openaiVoice: string;
  setOpenaiVoice: (voice: string) => void;
  openaiModel: string;
  setOpenaiModel: (model: string) => void;
  // Azure Speech
  azureApiKey: string;
  setAzureApiKey: (key: string) => void;
  azureRegion: string;
  setAzureRegion: (region: string) => void;
  azureVoice: string;
  setAzureVoice: (voice: string) => void;
  // ElevenLabs
  elevenlabsApiKey: string;
  setElevenlabsApiKey: (key: string) => void;
  elevenlabsVoiceId: string;
  setElevenlabsVoiceId: (id: string) => void;
  elevenlabsModelId: string;
  setElevenlabsModelId: (id: string) => void;
}

interface ProviderPanelProps extends StudioCloudProps {
  ttsEngine: TTSEngineType;
  setTtsEngine: (engine: TTSEngineType) => void;
  busy: boolean;
  activeDirection?: string;
  handleInsertEmotion: (tag: string | null) => void;
}

export default React.memo(function StudioCloudVoices({
  ttsEngine,
  setTtsEngine,
  busy,
  activeDirection,
  handleInsertEmotion,
  keyFieldRef,
  groqCredentials,
  activeGroqCredentialId,
  invalidGroqCredentialIds,
  onAddGroqCredential,
  onRemoveGroqCredential,
  onSelectGroqCredential,
  onGroqCredentialStateChange,
  groqVoice,
  setGroqVoice,
  groqModel,
  setGroqModel,
  groqServerConfigured,
  ttsServerStatus,
  onDismissTtsError,
  openaiApiKey,
  setOpenaiApiKey,
  openaiVoice,
  setOpenaiVoice,
  openaiModel,
  setOpenaiModel,
  azureApiKey,
  setAzureApiKey,
  azureRegion,
  setAzureRegion,
  azureVoice,
  setAzureVoice,
  elevenlabsApiKey,
  setElevenlabsApiKey,
  elevenlabsVoiceId,
  setElevenlabsVoiceId,
  elevenlabsModelId,
  setElevenlabsModelId,
}: ProviderPanelProps) {
  const [showGroqKey, setShowGroqKey] = useState(false);
  const [newGroqKey, setNewGroqKey] = useState('');
  const [newGroqKeyLabel, setNewGroqKeyLabel] = useState('');
  const [groqVaultMessage, setGroqVaultMessage] = useState('');
  const [showOpenaiKey, setShowOpenaiKey] = useState(false);
  const [showElevenKey, setShowElevenKey] = useState(false);
  const [showAzureKey, setShowAzureKey] = useState(false);
  const [groqConnectionState, setGroqConnectionState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [groqConnectionMessage, setGroqConnectionMessage] = useState('');
  const [elevenAccountVoices, setElevenAccountVoices] = useState<ElevenLabsAccountVoice[]>([]);
  const [elevenVoiceCatalogState, setElevenVoiceCatalogState] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [elevenVoiceCatalogMessage, setElevenVoiceCatalogMessage] = useState('');

  // Preserve unsaved key drafts while switching engines within this Studio session.
  if (ttsEngine === 'webspeech') return null;
  const pages = isGitHubPages();

  const groqModelConfig = getGroqModel(groqModel);
  const groqVoices = getGroqVoicesForModel(groqModel);
  const activeGroqCredential = groqCredentials.find((credential) => credential.id === activeGroqCredentialId);

  const handleGroqModelChange = (modelId: string) => {
    const nextVoices = getGroqVoicesForModel(modelId);
    if (!getGroqModel(modelId)?.supportsVocalDirections) handleInsertEmotion(null);
    onDismissTtsError();
    setGroqModel(modelId);
    setGroqConnectionState('idle');
    setGroqConnectionMessage('');
    if (!nextVoices.some((voice) => voice.id === groqVoice)) {
      setGroqVoice(nextVoices[0]?.id || '');
    }
  };

  const handleTestGroqConnection = async () => {
    setGroqConnectionState('testing');
    setGroqConnectionMessage('');
    try {
      let validatedCredentialId = activeGroqCredentialId;
      const result = await testGroqConnection({
        credentials: orderGroqCredentials(groqCredentials, activeGroqCredentialId),
        onCredentialStateChange: (state) => {
          onGroqCredentialStateChange(state);
          if (state.activeId) validatedCredentialId = state.activeId;
        },
      });
      if (!pages && !result.availableModels.includes(groqModel)) {
        throw new Error('A conexão funcionou, mas o modelo selecionado não está disponível para esta conta.');
      }
      setGroqConnectionState('ok');
      const validatedCredential = groqCredentials.find((credential) => credential.id === validatedCredentialId);
      setGroqConnectionMessage(pages
        ? 'O Groq reconheceu a chave. A síntese em nuvem exige o app para Windows.'
        : `${validatedCredential?.label || 'Chave ativa'} validada. No primeiro uso, aceite os termos do modelo antes de sintetizar.`);
    } catch (error) {
      setGroqConnectionState('error');
      setGroqConnectionMessage(error instanceof Error ? error.message : 'Não foi possível validar a conexão com o Groq.');
    }
  };

  const handleAddGroqCredential = () => {
    const error = onAddGroqCredential(newGroqKeyLabel, newGroqKey);
    if (error) {
      setGroqVaultMessage(error);
      return;
    }
    setNewGroqKey('');
    setNewGroqKeyLabel('');
    setShowGroqKey(false);
    setGroqVaultMessage('Chave adicionada ao cofre desta sessão.');
    setGroqConnectionState('idle');
    setGroqConnectionMessage('');
  };

  const selectableElevenVoices = elevenAccountVoices.length > 0
    ? elevenAccountVoices
    : ELEVENLABS_VOICES.map((voice) => ({
        id: voice.id,
        name: voice.name,
        category: 'padrão',
        gender: voice.gender === 'female' ? 'feminina' : 'masculina',
        accent: '',
      }));

  const handleLoadElevenLabsVoices = async () => {
    setElevenVoiceCatalogState('loading');
    setElevenVoiceCatalogMessage('');
    try {
      const voices = await listElevenLabsVoices(elevenlabsApiKey);
      if (voices.length === 0) throw new Error('Nenhuma voz disponível foi encontrada nesta conta.');
      setElevenAccountVoices(voices);
      if (!voices.some((voice) => voice.id === elevenlabsVoiceId)) setElevenlabsVoiceId(voices[0].id);
      setElevenVoiceCatalogState('ok');
      setElevenVoiceCatalogMessage(`${voices.length} vozes da sua conta carregadas.`);
    } catch (error) {
      setElevenVoiceCatalogState('error');
      setElevenVoiceCatalogMessage(error instanceof Error ? error.message : 'Não foi possível carregar as vozes da sua conta.');
    }
  };

  return (
    <>
      {pages && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-300/25 bg-cyan-300/5 p-3">
          <p className="min-w-0 flex-1 basis-56 text-sm leading-relaxed text-slate-200">
            No GitHub Pages, o robô fala com a voz do dispositivo. Para usar a síntese em nuvem, abra o app para Windows.
            {ttsEngine === 'groq' && ' Na conversa, sua chave e os dados são enviados diretamente ao Groq.'}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onDismissTtsError();
              setTtsEngine('webspeech');
            }}
            className="rv-studio-play min-h-11 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Usar voz do sistema
          </button>
        </div>
      )}
      {/* 1. GROQ ORPHEUS ENGINE CONFIGURATION */}
      {ttsEngine === 'groq' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-xs text-amber-200">
                <b>Groq Orpheus:</b> vozes de inteligência artificial em inglês e árabe. O plano gratuito possui limites de uso.
              </span>
            </div>
            <a
              href="https://console.groq.com/keys"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-amber-400 hover:underline flex items-center gap-1 font-mono shrink-0"
            >
              Criar chave no Groq <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Cofre de chaves da sessão */}
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 md:col-span-2">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <ShieldCheck className="h-4 w-4 text-amber-400" /> Cofre de chaves Groq
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">Somente nesta sessão; as chaves não entram no código nem no ZIP.</p>
                </div>
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-mono text-slate-400">
                  {groqCredentials.length}/{GROQ_MAX_SAVED_CREDENTIALS} salvas
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {groqCredentials.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 p-3 text-xs text-slate-500 sm:col-span-2">
                    Nenhuma chave salva. Adicione uma abaixo ou use a chave configurada no servidor.
                  </div>
                ) : groqCredentials.map((credential) => {
                  const isActive = credential.id === activeGroqCredentialId;
                  const isInvalid = invalidGroqCredentialIds.includes(credential.id);
                  return (
                    <div
                      key={credential.id}
                      className={`flex items-center gap-2 rounded-xl border p-2 transition ${isActive ? 'border-amber-400/45 bg-amber-400/10' : isInvalid ? 'border-rose-500/30 bg-rose-500/5' : 'border-white/10 bg-white/[0.03]'}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectGroqCredential(credential.id);
                          setGroqConnectionState('idle');
                          setGroqConnectionMessage('');
                        }}
                        className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
                        aria-pressed={isActive}
                      >
                        <span className="flex items-center gap-2">
                          <Key className={`h-3.5 w-3.5 shrink-0 ${isInvalid ? 'text-rose-400' : isActive ? 'text-amber-300' : 'text-slate-500'}`} />
                          <span className="truncate text-xs font-semibold text-slate-200">{credential.label}</span>
                        </span>
                        <span className="mt-1 block truncate font-mono text-[10px] text-slate-400">{maskGroqApiKey(credential.apiKey)}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {isActive && <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[9px] font-bold text-black">ATIVA</span>}
                        {isInvalid && <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[9px] font-bold text-rose-300">INVÁLIDA</span>}
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveGroqCredential(credential.id);
                            setGroqVaultMessage('');
                            setGroqConnectionMessage('');
                            setGroqConnectionState('idle');
                          }}
                          className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300 focus-visible:outline-2 focus-visible:outline-rose-400"
                          aria-label={`Remover ${credential.label}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,0.6fr)_minmax(0,1fr)_auto]">
                <input
                  value={newGroqKeyLabel}
                  onChange={(event) => setNewGroqKeyLabel(event.target.value)}
                  maxLength={40}
                  placeholder="Nome: Principal"
                  aria-label="Nome da nova chave Groq"
                  className="rounded-xl border border-white/10 bg-[#0A0A0B] px-3.5 py-2.5 text-xs text-white outline-hidden focus:border-amber-500"
                />
                <div className="relative">
                  <input
                    id="groq-api-key"
                    ref={keyFieldRef}
                    type={showGroqKey ? 'text' : 'password'}
                    value={newGroqKey}
                    onChange={(event) => {
                      setNewGroqKey(event.target.value);
                      setGroqVaultMessage('');
                      onDismissTtsError();
                    }}
                    placeholder="gsk_..."
                    autoComplete="off"
                    aria-label="Nova chave da API do Groq"
                    className="w-full rounded-xl border border-white/10 bg-[#0A0A0B] px-3.5 py-2.5 pr-10 font-mono text-xs text-white outline-hidden focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGroqKey(!showGroqKey)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                    aria-label={showGroqKey ? 'Ocultar nova chave da API do Groq' : 'Mostrar nova chave da API do Groq'}
                    aria-controls="groq-api-key"
                    aria-pressed={showGroqKey}
                  >
                    {showGroqKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleAddGroqCredential}
                  disabled={!newGroqKey.trim() || groqCredentials.length >= GROQ_MAX_SAVED_CREDENTIALS}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-black transition hover:bg-amber-300 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" /> Salvar chave
                </button>
              </div>

              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div className="min-w-0 text-xs [overflow-wrap:anywhere]" role="status">
                  <p className={groqVaultMessage.includes('adicionada') ? 'text-emerald-300' : groqVaultMessage ? 'text-rose-300' : 'text-slate-500'}>
                    {groqVaultMessage || 'Se a chave ativa for inválida ou revogada, a próxima chave válida assume automaticamente.'}
                  </p>
                  <p className="mt-1 text-slate-600">Limite 429 não troca de chave: o aplicativo respeita o tempo de espera informado pelo Groq.</p>
                  {groqConnectionMessage && (
                    <p className={`mt-1 ${groqConnectionState === 'error' ? 'text-rose-300' : 'text-emerald-300'}`}>{groqConnectionMessage}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleTestGroqConnection}
                  disabled={groqConnectionState === 'testing' || (groqCredentials.length === 0 && !groqServerConfigured)}
                  className="min-h-10 min-w-0 rounded-lg border border-amber-500/30 px-3 py-1.5 text-xs text-amber-300 [overflow-wrap:anywhere] transition-colors hover:bg-amber-500/10 disabled:pointer-events-none disabled:opacity-40 sm:max-w-[40%]"
                >
                  {groqConnectionState === 'testing' ? 'Testando...' : activeGroqCredential ? `Testar ${activeGroqCredential.label}` : 'Testar servidor'}
                </button>
              </div>
            </div>

            {/* Model selection */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="groq-model" className="text-[11px] font-mono text-slate-300 uppercase tracking-widest">
                Modelo Orpheus (Canopy Labs)
              </label>
              <select
                id="groq-model"
                value={groqModel}
                onChange={(e) => handleGroqModelChange(e.target.value)}
                className="w-full bg-[#0A0A0B] border border-white/10 focus:border-amber-500 rounded-xl px-3.5 py-2.5 text-xs text-white outline-hidden cursor-pointer"
              >
                {GROQ_MODELS.map((m) => (
                  <option key={m.id} value={m.id} title={m.name}>
                    Orpheus · {m.lang}
                  </option>
                ))}
              </select>
              <a
                href={groqModelConfig?.termsUrl}
                target="_blank"
                rel="noreferrer"
                className="self-start text-[10px] text-amber-400 hover:text-amber-300 hover:underline flex items-center gap-1"
              >
                Aceitar termos deste modelo no Groq <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-white/5 border border-white/5 px-3 py-2 text-[10px] text-slate-400">
            <span>
              Idioma aceito pelo modelo: <b className="text-amber-300">{groqModelConfig?.lang || 'não identificado'}</b>.
              Textos longos são divididos automaticamente em trechos de até 200 caracteres.
            </span>
            <span className="shrink-0 font-mono">{groqVoices.length} vozes</span>
          </div>

          {/* Groq Voice Personas Selection */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] font-mono text-slate-300 uppercase tracking-widest flex items-center justify-between">
              <span>Vozes Groq Disponíveis:</span>
              <span className="text-slate-500 text-[10px]">Voz Selecionada: <b className="text-amber-400 capitalize">{groqVoice}</b></span>
            </label>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.25rem),1fr))] gap-2">
              {groqVoices.map((v) => {
                const isSelected = groqVoice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setGroqVoice(v.id)}
                    aria-pressed={isSelected}
                    className={`flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-500 text-white ring-1 ring-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.2)]'
                        : 'bg-[#0A0A0B] border-white/5 text-slate-400 hover:border-white/20 hover:text-slate-200'
                    }`}
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                      <span className="font-bold text-xs text-slate-100">{v.name}</span>
                      <span className={`text-[9px] font-mono px-1 py-0.5 rounded ${v.gender === 'female' ? 'bg-pink-500/20 text-pink-300' : 'bg-blue-500/20 text-blue-300'}`}>
                        {v.gender === 'female' ? 'Fem' : 'Masc'}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 leading-tight">
                      {v.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Groq Vocal Direction / Emotional Injections Bar */}
          {groqModelConfig?.supportsVocalDirections && (
            <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[10px] font-mono text-amber-400 uppercase tracking-widest flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" />
                Direções de entonação para o Orpheus em inglês:
              </span>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {GROQ_EMOTION_TAGS.map((emo) => (
                  <button
                    key={emo.tag}
                    type="button"
                    onClick={() => handleInsertEmotion(emo.tag)}
                    aria-pressed={activeDirection === emo.tag}
                    className="min-h-10 flex-wrap px-2.5 py-1 rounded-lg bg-white/5 hover:bg-amber-500/20 hover:text-amber-300 border border-white/10 hover:border-amber-500/30 text-slate-300 text-xs transition-all cursor-pointer flex items-center gap-1 aria-pressed:border-amber-400 aria-pressed:bg-amber-500/20"
                    title={emo.desc}
                  >
                    <span>{emo.label}</span>
                    <span className="font-mono text-[10px] text-slate-500">{emo.tag}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. AZURE SPEECH — VOZ NEURAL NATIVA PT-BR */}
      {ttsEngine === 'azure' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-sky-400/20 bg-sky-400/10 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
              <div>
                <p className="text-sm font-semibold text-sky-100">Azure Speech Neural — português brasileiro nativo</p>
                <p className="mt-1 text-xs leading-5 text-sky-100/70">O plano F0 inclui 500 mil caracteres de síntese por mês. A disponibilidade da cota depende da sua assinatura e região.</p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-xs">
              <a href="https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-300 hover:text-white">
                Criar recurso F0 <ExternalLink className="h-3 w-3" />
              </a>
              <a href="https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-400 hover:text-white">
                Documentação <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
              <label htmlFor="azure-api-key" className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-medium"><Key className="h-3.5 w-3.5 text-sky-300" /> Chave do Azure Speech</span>
                <span className={azureApiKey || ttsServerStatus?.azure ? 'text-emerald-300' : 'text-amber-300'}>
                  {azureApiKey ? 'Configurada nesta sessão' : ttsServerStatus?.azure ? 'Configurada no servidor local' : 'Necessária para usar a nuvem'}
                </span>
              </label>
              <div className="relative">
                <input
                  id="azure-api-key"
                  ref={keyFieldRef}
                  type={showAzureKey ? 'text' : 'password'}
                  value={azureApiKey}
                  onChange={(event) => setAzureApiKey(event.target.value)}
                  placeholder={ttsServerStatus?.azure ? 'Usando a chave segura do servidor' : 'Cole a chave do recurso Speech'}
                  autoComplete="new-password"
                  className="rv-control w-full pr-11 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowAzureKey((current) => !current)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded text-slate-500 hover:text-white"
                  aria-label={showAzureKey ? 'Ocultar chave do Azure Speech' : 'Mostrar chave do Azure Speech'}
                  aria-controls="azure-api-key"
                  aria-pressed={showAzureKey}
                >
                  {showAzureKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-xs leading-5 text-slate-500">A chave digitada permanece somente nesta sessão. Para maior segurança, use <code className="text-sky-300">AZURE_SPEECH_KEY</code> no arquivo .env.local.</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="azure-region" className="text-xs font-medium text-slate-300">Região do recurso</label>
              <input
                id="azure-region"
                value={azureRegion}
                onChange={(event) => setAzureRegion(event.target.value.toLowerCase().trim())}
                placeholder={AZURE_DEFAULT_REGION}
                autoComplete="off"
                spellCheck={false}
                className="rv-control font-mono text-xs"
              />
              <span className="text-xs text-slate-500">Use exatamente a região mostrada no portal, por exemplo: brazilsouth.</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="azure-voice" className="text-xs font-medium text-slate-300">Voz brasileira</label>
              <select id="azure-voice" aria-describedby="azure-voice-details" value={azureVoice} onChange={(event) => setAzureVoice(event.target.value)} className="rv-control w-full min-w-0 text-xs">
                {AZURE_PT_BR_VOICES.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.name} · {voice.gender === 'female' ? 'feminina' : 'masculina'}
                  </option>
                ))}
              </select>
              <span id="azure-voice-details" className="text-xs text-slate-400">
                {AZURE_PT_BR_VOICES.find((voice) => voice.id === azureVoice)?.description}
              </span>
              <span className="text-xs text-slate-500">Padrão recomendado: {AZURE_DEFAULT_VOICE.replace(/^pt-BR-|Neural$/gu, '')}.</span>
            </div>
          </div>
        </div>
      )}

      {/* 3. OPENAI TTS */}
      {ttsEngine === 'openai' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs text-emerald-200">
                <b>OpenAI TTS:</b> síntese multilíngue de baixa latência. É um serviço pago e não faz parte da cota gratuita do Groq.
              </span>
            </div>
            <a
              href="https://platform.openai.com/api-keys"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-emerald-400 hover:underline flex items-center gap-1 font-mono shrink-0"
            >
              Chaves OpenAI <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="openai-api-key" className="text-[11px] font-mono text-slate-300 uppercase tracking-widest flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-emerald-400" />
                  Chave da API da OpenAI (somente nesta sessão)
                </span>
                {openaiApiKey || ttsServerStatus?.openai ? (
                  <span className="text-emerald-400 text-[10px] flex items-center gap-1 font-sans">
                    <Check className="w-3 h-3" /> {openaiApiKey ? 'Configurada nesta sessão' : 'Configurada no servidor'}
                  </span>
                ) : (
                  <span className="text-amber-400 text-[10px] font-sans">Requerida</span>
                )}
              </label>
              <div className="relative">
                <input
                  id="openai-api-key"
                  type={showOpenaiKey ? 'text' : 'password'}
                  value={openaiApiKey}
                  onChange={(e) => setOpenaiApiKey(e.target.value)}
                  placeholder={ttsServerStatus?.openai ? 'Usando a chave segura do servidor' : 'sk-proj-...'}
                  autoComplete="new-password"
                  className="w-full bg-[#0A0A0B] border border-white/10 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-white outline-hidden font-mono pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowOpenaiKey(!showOpenaiKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                  aria-label={showOpenaiKey ? 'Ocultar chave da API da OpenAI' : 'Mostrar chave da API da OpenAI'}
                  aria-controls="openai-api-key"
                  aria-pressed={showOpenaiKey}
                  title={showOpenaiKey ? 'Ocultar chave da API da OpenAI' : 'Mostrar chave da API da OpenAI'}
                >
                  {showOpenaiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-mono text-slate-300 uppercase tracking-widest">
                Qualidade do Modelo OpenAI
              </label>
              <select
                value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)}
                className="w-full bg-[#0A0A0B] border border-white/10 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-xs text-white outline-hidden cursor-pointer"
              >
                <option value="tts-1">tts-1 (Baixa latência, super rápido)</option>
                <option value="tts-1-hd">tts-1-hd (Alta Fidelidade Studio HD)</option>
              </select>
            </div>
          </div>

          {/* OpenAI Voice Selection */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] font-mono text-slate-300 uppercase tracking-widest">
              Vozes em Português Brasileiro (OpenAI):
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
              {OPENAI_VOICES.map((v) => {
                const isSelected = openaiVoice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setOpenaiVoice(v.id)}
                    aria-pressed={isSelected}
                    className={`flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-500/20 border-emerald-500 text-white ring-1 ring-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
                        : 'bg-[#0A0A0B] border-white/5 text-slate-400 hover:border-white/20 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-xs text-slate-100">{v.name}</span>
                      <span className={`text-[9px] font-mono px-1 py-0.5 rounded ${v.gender === 'female' ? 'bg-pink-500/20 text-pink-300' : 'bg-blue-500/20 text-blue-300'}`}>
                        {v.gender === 'female' ? 'Fem' : 'Masc'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 line-clamp-2 leading-tight">
                      {v.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 4. ELEVENLABS ENGINE CONFIGURATION */}
      {ttsEngine === 'elevenlabs' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 bg-purple-500/10 border border-purple-500/20 rounded-xl p-3">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="text-xs text-purple-200">
                <b>ElevenLabs:</b> modelos multilíngues com 10 mil créditos mensais no plano gratuito. O plano gratuito não inclui licença comercial.
              </span>
            </div>
            <a
              href="https://elevenlabs.io/app/settings/api-keys"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-purple-400 hover:underline flex items-center gap-1 font-mono shrink-0"
            >
              Criar chave <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="elevenlabs-api-key" className="text-[11px] font-mono text-slate-300 uppercase tracking-widest flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-purple-400" />
                  Chave da API da ElevenLabs (somente nesta sessão)
                </span>
                {elevenlabsApiKey || ttsServerStatus?.elevenlabs ? (
                  <span className="text-emerald-400 text-[10px] flex items-center gap-1 font-sans">
                    <Check className="w-3 h-3" /> {elevenlabsApiKey ? 'Configurada nesta sessão' : 'Configurada no servidor'}
                  </span>
                ) : (
                  <span className="text-amber-400 text-[10px] font-sans">Requerida</span>
                )}
              </label>
              <div className="relative">
                <input
                  id="elevenlabs-api-key"
                  ref={keyFieldRef}
                  type={showElevenKey ? 'text' : 'password'}
                  value={elevenlabsApiKey}
                  onChange={(e) => setElevenlabsApiKey(e.target.value)}
                  placeholder={ttsServerStatus?.elevenlabs ? 'Usando a chave segura do servidor' : 'Cole sua chave da ElevenLabs'}
                  autoComplete="new-password"
                  className="w-full bg-[#0A0A0B] border border-white/10 focus:border-purple-500 rounded-xl px-3.5 py-2.5 text-xs text-white outline-hidden font-mono pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowElevenKey(!showElevenKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-400"
                  aria-label={showElevenKey ? 'Ocultar chave da API da ElevenLabs' : 'Mostrar chave da API da ElevenLabs'}
                  aria-controls="elevenlabs-api-key"
                  aria-pressed={showElevenKey}
                  title={showElevenKey ? 'Ocultar chave da API da ElevenLabs' : 'Mostrar chave da API da ElevenLabs'}
                >
                  {showElevenKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="elevenlabs-model" className="text-xs font-medium text-slate-300">Modelo ElevenLabs</label>
              <select
                id="elevenlabs-model"
                value={elevenlabsModelId}
                onChange={(event) => setElevenlabsModelId(event.target.value)}
                className="rv-control text-xs"
              >
                {ELEVENLABS_MODELS.map((model) => (
                  <option key={model.id} value={model.id}>{model.name} — {model.recommendedFor}</option>
                ))}
              </select>
              <span className="text-xs text-slate-500">{ELEVENLABS_MODELS.find((model) => model.id === elevenlabsModelId)?.description}</span>
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="elevenlabs-voice" className="text-xs font-medium text-slate-300">Voz ElevenLabs</label>
                <button
                  type="button"
                  onClick={() => void handleLoadElevenLabsVoices()}
                  disabled={elevenVoiceCatalogState === 'loading' || (!elevenlabsApiKey && !ttsServerStatus?.elevenlabs)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/25 px-2.5 py-1.5 text-xs text-purple-200 hover:bg-purple-400/10 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${elevenVoiceCatalogState === 'loading' ? 'animate-spin' : ''}`} />
                  {elevenVoiceCatalogState === 'loading' ? 'Consultando...' : 'Carregar vozes da conta'}
                </button>
              </div>
              <select
                id="elevenlabs-voice"
                value={elevenlabsVoiceId}
                onChange={(e) => setElevenlabsVoiceId(e.target.value)}
                className="w-full bg-[#0A0A0B] border border-white/10 focus:border-purple-500 rounded-xl px-3.5 py-2.5 text-xs text-white outline-hidden cursor-pointer"
              >
                {selectableElevenVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}{v.gender ? ` · ${v.gender}` : ''}{v.accent ? ` · ${v.accent}` : ''}
                  </option>
                ))}
              </select>
              <span className={`text-xs ${elevenVoiceCatalogState === 'error' ? 'text-rose-300' : elevenVoiceCatalogState === 'ok' ? 'text-emerald-300' : 'text-slate-500'}`}>
                {elevenVoiceCatalogMessage || 'A consulta dinâmica evita depender de vozes padrão que podem ser alteradas pelo provedor.'}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
