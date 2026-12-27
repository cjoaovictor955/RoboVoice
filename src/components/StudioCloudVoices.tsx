import './StudioCloudVoices.css';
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

function CloudKey({ provider, name, inputRef, value, onChange, configured, placeholder }: {
  provider: 'azure' | 'elevenlabs' | 'openai';
  name: string;
  inputRef: StudioCloudProps['keyFieldRef'];
  value: string;
  onChange: (key: string) => void;
  configured?: boolean;
  placeholder: string;
}) {
  const [visible, setVisible] = useState(false);
  const id = provider + '-api-key';
  const azure = provider === 'azure';
  const label = azure ? 'chave do ' + name : 'chave da API da ' + name;
  const toggle = (visible ? 'Ocultar ' : 'Mostrar ') + label;
  return <>
    <label htmlFor={id} className="rv-cloud-key-row">
      <span className="inline-flex items-center gap-1.5 font-medium">
        <Key className="h-3.5 w-3.5" /> {label[0].toUpperCase() + label.slice(1)}{!azure && ' (somente nesta sessão)'}
      </span>
      {value || configured ? (
        <span className="flex items-center gap-1 text-emerald-300">
          <Check className="size-3" /> {value ? 'Configurada nesta sessão' : 'Configurada no servidor local'}
        </span>
      ) : <span className="text-amber-300">{azure ? 'Necessária para usar a nuvem' : 'Requerida'}</span>}
    </label>
    <div className="relative">
      <input id={id} ref={inputRef} type={visible ? 'text' : 'password'} value={value}
        onChange={event => onChange(event.target.value)} autoComplete="new-password"
        className="rv-control w-full pr-11 font-mono text-xs"
        placeholder={configured ? 'Usando a chave segura do servidor' : placeholder} />
      <button type="button" onClick={() => setVisible(current => !current)} title={toggle}
        aria-controls={id} aria-label={toggle} aria-pressed={visible}
        className="rv-cloud-show-key">
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  </>;
}

function VoiceChoices({ voices, value, onChange, groq }: {
  voices: typeof OPENAI_VOICES;
  value: string;
  onChange: (voice: string) => void;
  groq?: boolean;
}) {
  const active = groq
    ? 'bg-amber-500/20 border-amber-500 ring-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.2)]'
    : 'bg-emerald-500/20 border-emerald-500 ring-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.2)]';
  return voices.map(({ id, name, gender, desc }) => (
    <button key={id} type="button" onClick={() => onChange(id)} aria-pressed={value === id}
      className={`flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
        value === id ? 'text-white ring-1 ' + active
          : 'bg-[#0A0A0B] border-white/5 text-slate-400 hover:border-white/20 hover:text-slate-200'
      }`}>
      <div className="rv-cloud-choice-heading">
        <span className="font-bold text-xs text-slate-100">{name}</span>
        <span className={`text-[9px] font-mono px-1 py-0.5 rounded ${gender === 'female' ? 'bg-pink-500/20 text-pink-300' : 'bg-blue-500/20 text-blue-300'}`}>
          {gender === 'female' ? 'Fem' : 'Masc'}
        </span>
      </div>
      <span className="text-[11px] text-slate-400 leading-tight">{desc}</span>
    </button>
  ));
}

const providerHeaders = {
  groq: { Icon: Zap, icon: 'text-amber-400', color: 'text-amber-200', name: 'Groq Orpheus',
    url: 'https://console.groq.com/keys', action: 'Criar chave no Groq' },
  openai: { Icon: Flame, icon: 'text-emerald-400', color: 'text-emerald-200', name: 'OpenAI TTS',
    url: 'https://platform.openai.com/api-keys', action: 'Chaves OpenAI' },
  eleven: { Icon: Bot, icon: 'text-purple-400', color: 'text-purple-200', name: 'ElevenLabs',
    url: 'https://elevenlabs.io/app/settings/api-keys', action: 'Criar chave' },
};

function ProviderHeader({ provider, children }: { provider: keyof typeof providerHeaders; children: string }) {
  const { Icon, icon, color, name, url, action } = providerHeaders[provider];
  return (
    <div className={`rv-cloud-${provider}-head`}>
      <div className="flex items-center gap-2">
        <Icon className={`w-4 h-4 ${icon} shrink-0`} />
        <span className={`text-xs ${color}`}><b>{name}:</b> {children}</span>
      </div>
      <a href={url} target="_blank" rel="noreferrer" className={`rv-cloud-${provider}-link`}>
        {action} <ExternalLink className="w-3 h-3" />
      </a>
    </div>
  );
}

const defaultElevenVoices = ELEVENLABS_VOICES.map(({ id, name, gender }) => ({
  id, name, gender: gender === 'female' ? 'feminina' : 'masculina', accent: '',
}));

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
  const [groqConnection, setGroqConnection] = useState<{ error: boolean; message: string } | 'testing' | null>(null);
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
    setGroqConnection(null);
    if (!nextVoices.some((voice) => voice.id === groqVoice)) {
      setGroqVoice(nextVoices[0]?.id || '');
    }
  };

  const handleTestGroqConnection = async () => {
    setGroqConnection('testing');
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
      const validatedCredential = groqCredentials.find((credential) => credential.id === validatedCredentialId);
      setGroqConnection({ error: false, message: pages
        ? 'O Groq reconheceu a chave. A síntese em nuvem exige o app para Windows.'
        : `${validatedCredential?.label || 'Chave ativa'} validada. No primeiro uso, aceite os termos do modelo antes de sintetizar.` });
    } catch (error) {
      setGroqConnection({ error: true, message: error instanceof Error ? error.message : 'Não foi possível validar a conexão com o Groq.' });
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
    setGroqConnection(null);
  };

  const selectableElevenVoices = elevenAccountVoices.length ? elevenAccountVoices : defaultElevenVoices;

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
        <div className="rv-cloud-notice">
          <p className="rv-cloud-notice-body">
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
            className="rv-studio-play rv-cloud-local"
          >
            Usar voz do sistema
          </button>
        </div>
      )}
      {/* 1. GROQ ORPHEUS ENGINE CONFIGURATION */}
      {ttsEngine === 'groq' && (
        <div className="flex flex-col gap-4">
          <ProviderHeader provider="groq">
            vozes de inteligência artificial em inglês e árabe. O plano gratuito possui limites de uso.
          </ProviderHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Cofre de chaves da sessão */}
            <div className="rv-cloud-vault">
              <div className="rv-cloud-vault-head">
                <div>
                  <div className="rv-cloud-vault-title">
                    <ShieldCheck className="h-4 w-4 text-amber-400" /> Cofre de chaves Groq
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">Somente nesta sessão; as chaves não entram no código nem no ZIP.</p>
                </div>
                <span className="rv-cloud-count">
                  {groqCredentials.length}/{GROQ_MAX_SAVED_CREDENTIALS} salvas
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {groqCredentials.length === 0 ? (
                  <div className="rv-cloud-empty">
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
                          setGroqConnection(null);
                        }}
                        className="rv-cloud-choose"
                        aria-pressed={isActive}
                      >
                        <span className="flex items-center gap-2">
                          <Key className={`h-3.5 w-3.5 shrink-0 ${isInvalid ? 'text-rose-400' : isActive ? 'text-amber-300' : 'text-slate-500'}`} />
                          <span className="truncate text-xs font-semibold text-slate-200">{credential.label}</span>
                        </span>
                        <span className="rv-cloud-mask">{maskGroqApiKey(credential.apiKey)}</span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {isActive && <span className="rv-cloud-active">ATIVA</span>}
                        {isInvalid && <span className="rv-cloud-invalid">INVÁLIDA</span>}
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveGroqCredential(credential.id);
                            setGroqVaultMessage('');
                            setGroqConnection(null);
                          }}
                          className="rv-cloud-remove"
                          aria-label={`Remover ${credential.label}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="rv-cloud-key-form">
                <input
                  value={newGroqKeyLabel}
                  onChange={(event) => setNewGroqKeyLabel(event.target.value)}
                  maxLength={40}
                  placeholder="Nome: Principal"
                  aria-label="Nome da nova chave Groq"
                  className="rv-cloud-label"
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
                    className="rv-cloud-secret"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGroqKey(!showGroqKey)}
                    className="rv-cloud-reveal"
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
                  className="rv-cloud-add"
                >
                  <Plus className="h-4 w-4" /> Salvar chave
                </button>
              </div>

              <div className="rv-cloud-vault-head">
                <div className="min-w-0 text-xs [overflow-wrap:anywhere]" role="status">
                  <p className={groqVaultMessage.includes('adicionada') ? 'text-emerald-300' : groqVaultMessage ? 'text-rose-300' : 'text-slate-500'}>
                    {groqVaultMessage || 'Se a chave ativa for inválida ou revogada, a próxima chave válida assume automaticamente.'}
                  </p>
                  <p className="mt-1 text-slate-600">Limite 429 não troca de chave: o aplicativo respeita o tempo de espera informado pelo Groq.</p>
                  {groqConnection !== 'testing' && groqConnection?.message && (
                    <p className={`mt-1 ${groqConnection.error ? 'text-rose-300' : 'text-emerald-300'}`}>{groqConnection.message}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleTestGroqConnection}
                  disabled={groqConnection === 'testing' || (groqCredentials.length === 0 && !groqServerConfigured)}
                  className="rv-cloud-check"
                >
                  {groqConnection === 'testing' ? 'Testando...' : activeGroqCredential ? `Testar ${activeGroqCredential.label}` : 'Testar servidor'}
                </button>
              </div>
            </div>

            {/* Model selection */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="groq-model" className="rv-cloud-model-label">
                Modelo Orpheus (Canopy Labs)
              </label>
              <select
                id="groq-model"
                value={groqModel}
                onChange={(e) => handleGroqModelChange(e.target.value)}
                className="rv-cloud-model"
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
                className="rv-cloud-model-link"
              >
                Aceitar termos deste modelo no Groq <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="rv-cloud-languages">
            <span>
              Idioma aceito pelo modelo: <b className="text-amber-300">{groqModelConfig?.lang || 'não identificado'}</b>.
              Textos longos são divididos automaticamente em trechos de até 200 caracteres.
            </span>
            <span className="shrink-0 font-mono">{groqVoices.length} vozes</span>
          </div>

          {/* Groq Voice Personas Selection */}
          <div className="flex flex-col gap-2">
            <label className="rv-cloud-voice-label">
              <span>Vozes Groq Disponíveis:</span>
              <span className="text-slate-500 text-[10px]">Voz Selecionada: <b className="text-amber-400 capitalize">{groqVoice}</b></span>
            </label>
            <div className="rv-cloud-voices">
              <VoiceChoices voices={groqVoices} value={groqVoice} onChange={setGroqVoice} groq />
            </div>
          </div>

          {/* Groq Vocal Direction / Emotional Injections Bar */}
          {groqModelConfig?.supportsVocalDirections && (
            <div className="rv-cloud-directions">
              <span className="rv-cloud-direction-label">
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
                    className="rv-cloud-direction"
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
          <div className="rv-cloud-azure-head">
            <div className="flex items-start gap-2.5">
              <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
              <div>
                <p className="text-sm font-semibold text-sky-100">Azure Speech Neural — português brasileiro nativo</p>
                <p className="mt-1 text-xs leading-5 text-sky-100/70">O plano F0 inclui 500 mil caracteres de síntese por mês. A disponibilidade da cota depende da sua assinatura e região.</p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3 text-xs">
              <a href="https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices" target="_blank" rel="noreferrer" className="rv-cloud-create">
                Criar recurso F0 <ExternalLink className="h-3 w-3" />
              </a>
              <a href="https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech" target="_blank" rel="noreferrer" className="rv-cloud-docs">
                Documentação <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
              <CloudKey key="azure" provider="azure" value={azureApiKey} name="Azure Speech"
                onChange={setAzureApiKey} inputRef={keyFieldRef} placeholder="Cole a chave do recurso Speech"
                configured={ttsServerStatus?.azure} />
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
          <ProviderHeader provider="openai">
            síntese multilíngue de baixa latência. É um serviço pago e não faz parte da cota gratuita do Groq.
          </ProviderHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <CloudKey key="openai" provider="openai" value={openaiApiKey} name="OpenAI"
                onChange={setOpenaiApiKey} inputRef={keyFieldRef} placeholder="sk-proj-..."
                configured={ttsServerStatus?.openai} />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="rv-cloud-model-label">
                Qualidade do Modelo OpenAI
              </label>
              <select
                value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)}
                className="rv-cloud-engine"
              >
                <option value="tts-1">tts-1 (Baixa latência, super rápido)</option>
                <option value="tts-1-hd">tts-1-hd (Alta Fidelidade Studio HD)</option>
              </select>
            </div>
          </div>

          {/* OpenAI Voice Selection */}
          <div className="flex flex-col gap-2">
            <label className="rv-cloud-model-label">
              Vozes em Português Brasileiro (OpenAI):
            </label>
            <div className="rv-cloud-grid">
              <VoiceChoices voices={OPENAI_VOICES} value={openaiVoice} onChange={setOpenaiVoice} />
            </div>
          </div>
        </div>
      )}

      {/* 4. ELEVENLABS ENGINE CONFIGURATION */}
      {ttsEngine === 'elevenlabs' && (
        <div className="flex flex-col gap-4">
          <ProviderHeader provider="eleven">
            modelos multilíngues com 10 mil créditos mensais no plano gratuito. O plano gratuito não inclui licença comercial.
          </ProviderHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <CloudKey key="elevenlabs" provider="elevenlabs" value={elevenlabsApiKey} name="ElevenLabs"
                onChange={setElevenlabsApiKey} inputRef={keyFieldRef} placeholder="Cole sua chave da ElevenLabs"
                configured={ttsServerStatus?.elevenlabs} />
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
                  className="rv-cloud-refresh"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${elevenVoiceCatalogState === 'loading' ? 'animate-spin' : ''}`} />
                  {elevenVoiceCatalogState === 'loading' ? 'Consultando...' : 'Carregar vozes da conta'}
                </button>
              </div>
              <select
                id="elevenlabs-voice"
                value={elevenlabsVoiceId}
                onChange={(e) => setElevenlabsVoiceId(e.target.value)}
                className="rv-cloud-voice"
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
