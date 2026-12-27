import './AssistantSettings.css';
import { importKnowledgeFiles } from '../utils/knowledge';
import { countCharacters } from '../utils/groqConfig';
import React, { ChangeEvent, useState } from 'react';
import {
  BrainCircuit,
  Camera,
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  MessageCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AI_MAX_KNOWLEDGE_CHARS,
  AI_MAX_SYSTEM_PROMPT_CHARS,
  AI_PROVIDERS,
  AssistantPreferences,
  DEFAULT_ASSISTANT_SYSTEM_PROMPT,
  getAIProvider,
} from '../utils/aiProviders';
import {
  ExternalCredentialProviderId,
  MAX_PROVIDER_CREDENTIALS,
  ProviderCredentialVault,
  maskProviderApiKey,
} from '../utils/providerCredentials';

export interface CredentialVaultActions {
  vault: ProviderCredentialVault;
  invalidIds: string[];
  add: (label: string, apiKey: string) => string | null;
  remove: (credentialId: string) => void;
  select: (credentialId: string) => void;
}

interface AssistantSettingsProps {
  preferences: AssistantPreferences;
  onChange: React.Dispatch<React.SetStateAction<AssistantPreferences>>;
  selectedProviderVault?: CredentialVaultActions;
  selectedProviderServerConfigured: boolean;
  groqCredentialCount: number;
  onOpenGroqSettings: () => void;
  braveVault: CredentialVaultActions;
  braveServerConfigured: boolean;
  cameraAvailable: boolean;
  disabled?: boolean;
}

interface CredentialPanelProps {
  provider: ExternalCredentialProviderId;
  title: string;
  keyUrl: string;
  freeTier: string;
  actions: CredentialVaultActions;
  serverConfigured: boolean;
  disabled: boolean;
}

const PROVIDER_LABELS: Record<ExternalCredentialProviderId, string> = {
  cerebras: 'Cerebras',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
  brave: 'Brave Search',
};



const CredentialPanel: React.FC<CredentialPanelProps> = ({
  provider,
  title,
  keyUrl,
  freeTier,
  actions,
  serverConfigured,
  disabled,
}) => {
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [message, setMessage] = useState('');

  const addCredential = () => {
    const error = actions.add(label, apiKey);
    if (error) {
      setMessage(error);
      return;
    }
    setLabel('');
    setApiKey('');
    setShowKey(false);
    setMessage('Chave adicionada apenas a esta sessão.');
  };

  return (
    <fieldset aria-label={title} disabled={disabled} className="rv-assistant-vault">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="rv-assistant-vault-heading">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> {title}
          </div>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">{provider === 'brave' ? freeTier : 'As chaves ficam somente nesta sessão do navegador.'}</p>
        </div>
        <a href={keyUrl} target="_blank" rel="noreferrer" className="rv-assistant-create">
          Criar chave <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <div className="mt-3 space-y-2">
        {actions.vault.credentials.map((credential) => {
          const active = credential.id === actions.vault.activeId;
          const invalid = actions.invalidIds.includes(credential.id);
          return (
            <div key={credential.id} className={`flex items-center gap-2 rounded-lg border p-2 ${active ? 'border-cyan-400/35 bg-cyan-500/8' : 'border-white/8 bg-white/[0.02]'}`}>
              <button type="button" onClick={() => actions.select(credential.id)} aria-pressed={active} className="min-h-11 min-w-0 flex-1 text-left">
                <span className="rv-assistant-key-label">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{credential.label}</span>
                  {active && <span className="rv-assistant-active">ativa</span>}
                  {invalid && <span className="rv-assistant-invalid">inválida</span>}
                </span>
                <span className="rv-assistant-mask">{maskProviderApiKey(credential.apiKey)}</span>
              </button>
              <button type="button" onClick={() => { actions.remove(credential.id); setMessage(''); }} className="rv-assistant-remove" aria-label={`Remover ${credential.label}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
        {actions.vault.credentials.length === 0 && (
          <p className="rv-assistant-empty">
            {serverConfigured ? `Há uma chave da ${PROVIDER_LABELS[provider]} configurada no servidor.` : 'Nenhuma chave nesta sessão.'}
          </p>
        )}
      </div>

      <div className="rv-assistant-form">
        <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={40} placeholder="Nome da chave" aria-label={`Nome da chave ${PROVIDER_LABELS[provider]}`} className="rv-assistant-name" />
        <div className="relative min-w-0">
          <input type={showKey ? 'text' : 'password'} value={apiKey} onChange={(event) => { setApiKey(event.target.value); setMessage(''); }} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Chave da API" aria-label={`Chave da API ${PROVIDER_LABELS[provider]}`} className="rv-assistant-secret" />
          <button type="button" onClick={() => setShowKey((current) => !current)} className="rv-assistant-reveal" aria-label={`${showKey ? 'Ocultar' : 'Mostrar'} chave ${PROVIDER_LABELS[provider]}`}>
            {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
        <button type="button" onClick={addCredential} disabled={!apiKey.trim() || actions.vault.credentials.length >= MAX_PROVIDER_CREDENTIALS} className="rv-assistant-add">
          <Plus className="h-3.5 w-3.5" /> Adicionar
        </button>
      </div>
      <div className="rv-assistant-note">
        <span>{actions.vault.credentials.length}/{MAX_PROVIDER_CREDENTIALS} chaves · troca automática somente se uma chave for inválida</span>
        {message && <span role="status" className={message.includes('adicionada') ? 'text-emerald-300' : 'text-rose-300'}>{message}</span>}
      </div>
    </fieldset>
  );
};

export const AssistantSettings: React.FC<AssistantSettingsProps> = ({
  preferences,
  onChange,
  selectedProviderVault,
  selectedProviderServerConfigured,
  groqCredentialCount,
  onOpenGroqSettings,
  braveVault,
  braveServerConfigured,
  cameraAvailable,
  disabled = false,
}) => {
  const [knowledgeMessage, setKnowledgeMessage] = useState('');
  const provider = getAIProvider(preferences.provider);
  const model = preferences.models[preferences.provider];
  const modelSupportsVision = Boolean(provider.models.find((item) => item.id === model)?.supportsVision);
  const hasSelectedProviderCredential = preferences.provider === 'groq'
    ? groqCredentialCount > 0 || selectedProviderServerConfigured
    : Boolean(selectedProviderVault?.vault.credentials.length || selectedProviderServerConfigured);
  // Mount the form on first use. Keep any unsaved edits when it is folded.
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const patchPreferences = (patch: Partial<AssistantPreferences>) => onChange((current) => ({ ...current, ...patch }));
  const importKnowledge = async (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (selectedFiles.length === 0) return;
    try {
      const { knowledge, truncated: wasTruncated } = await importKnowledgeFiles(preferences.knowledge, selectedFiles);
      patchPreferences({ knowledge });
      setKnowledgeMessage(wasTruncated
        ? `${selectedFiles.length} arquivo(s) importado(s) até o limite de ${AI_MAX_KNOWLEDGE_CHARS} caracteres; o excedente não foi adicionado.`
        : `${selectedFiles.length} arquivo(s) importado(s).`);
    } catch (error) {
      setKnowledgeMessage(error instanceof Error ? error.message : 'Não foi possível importar o conhecimento.');
    }
  };

  return (
    <details id="assistant-settings" aria-labelledby="assistant-settings-title" onToggle={e=>{ if (e.currentTarget.open) setSettingsLoaded(true); }} className="group rv-assistant-panel">
      <summary className="rv-assistant-summary">
        <div>
          <h2 id="assistant-settings-title" className="rv-assistant-title"><BrainCircuit className="h-4 w-4 text-violet-300" /> Central da IA</h2>
          <p className="mt-1 text-sm text-slate-400">Escolha o modelo, a personalidade e as ferramentas.</p>
        </div>
        <span className="rv-assistant-current">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${hasSelectedProviderCredential ? 'border-emerald-400/20 bg-emerald-400/8 text-emerald-200' : 'border-amber-400/20 bg-amber-400/8 text-amber-100'}`}>{provider.shortName} · {hasSelectedProviderCredential ? 'pronta' : 'configurar'}</span>
          <ChevronDown className="rv-assistant-arrow" aria-hidden="true" />
        </span>
      </summary>
      {settingsLoaded && <div className="space-y-4 border-t border-white/8 p-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-slate-400">Nuvem que responde</legend>
          <div className="grid grid-cols-2 gap-2">
            {AI_PROVIDERS.map((item) => {
              const selected = preferences.provider === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => patchPreferences({ provider: item.id })}
                  aria-pressed={selected}
                  disabled={disabled}
                  className={`min-h-20 min-w-0 rounded-xl border p-2.5 sm:p-3 text-left transition disabled:opacity-50 ${selected ? 'border-violet-300/60 bg-violet-400/12 ring-1 ring-violet-300/20' : 'border-white/10 bg-black/20 hover:border-white/20 hover:bg-white/[0.04]'}`}
                >
                  <span className={`block text-sm font-semibold ${selected ? 'text-violet-100' : 'text-slate-200'}`}>{item.shortName}</span>
                  <span className="rv-assistant-description">{item.description}</span>
                  <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${selected ? 'bg-emerald-400/12 text-emerald-200' : 'bg-white/5 text-slate-400'}`}>cota gratuita</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="rv-assistant-choices">
          <div>
            <label htmlFor="assistant-model" className="mb-1.5 block text-sm font-semibold text-slate-400">Modelo gratuito</label>
            <select id="assistant-model" value={model} onChange={(event) => patchPreferences({ models: { ...preferences.models, [preferences.provider]: event.target.value } })} disabled={disabled} className="rv-assistant-model">
              {provider.models.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{provider.models.find((item) => item.id === model)?.description}</p>
          </div>
          <div className="rv-assistant-plan">
            <p className="text-sm font-semibold text-violet-100">{provider.name}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">{provider.freeTier}</p>
            <div className="rv-assistant-links">
              <a href={provider.apiKeyUrl} target="_blank" rel="noreferrer" className="rv-assistant-signup">Obter API <ExternalLink className="h-3 w-3" /></a>
              <a href={provider.pricingUrl} target="_blank" rel="noreferrer" className="rv-assistant-quota">Ver cotas <ExternalLink className="h-3 w-3" /></a>
              <a href={provider.docsUrl} target="_blank" rel="noreferrer" className="rv-assistant-docs">Documentação <ExternalLink className="h-3 w-3" /></a>
            </div>
          </div>
        </div>

        {preferences.provider === 'groq' ? (
          <div className="rv-assistant-groq">
            <span className="flex items-center gap-2 text-sm text-amber-100"><KeyRound className="h-4 w-4 shrink-0 text-amber-300" /> {groqCredentialCount === 0 ? 'Nenhuma chave' : groqCredentialCount === 1 ? 'Uma chave' : `${groqCredentialCount} chaves`} no cofre Groq do Estúdio{selectedProviderServerConfigured ? ' · servidor configurado' : ''}</span>
            <button type="button" disabled={disabled} onClick={onOpenGroqSettings} className="rv-assistant-open-groq">Abrir cofre Groq</button>
          </div>
        ) : selectedProviderVault ? (
          <CredentialPanel
            key={preferences.provider}
            provider={preferences.provider}
            title={`Cofre ${provider.shortName}`}
            keyUrl={provider.apiKeyUrl}
            freeTier={provider.freeTier}
            actions={selectedProviderVault}
            disabled={disabled}
            serverConfigured={selectedProviderServerConfigured}
          />
        ) : null}

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="assistant-system-prompt" className="text-sm font-semibold text-slate-400">Prompt do sistema</label>
            <span className="text-xs text-slate-400">{countCharacters(preferences.systemPrompt)}/{AI_MAX_SYSTEM_PROMPT_CHARS}</span>
          </div>
          <textarea id="assistant-system-prompt" value={preferences.systemPrompt} onChange={(event) => patchPreferences({ systemPrompt: event.target.value })} maxLength={AI_MAX_SYSTEM_PROMPT_CHARS} rows={6} disabled={disabled} className="rv-assistant-prompt" />
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={() => patchPreferences({ systemPrompt: DEFAULT_ASSISTANT_SYSTEM_PROMPT })} disabled={disabled} className="rv-assistant-reset"><RotateCcw className="h-3 w-3" /> Restaurar prompt padrão</button>
          </div>
        </div>

        <div>
          <div className="rv-assistant-knowledge-label">
            <label htmlFor="assistant-knowledge" className="text-sm font-semibold text-slate-400">Base de conhecimento</label>
            <label className="rv-assistant-import">
              <Upload className="h-3 w-3" /> Importar TXT, MD, CSV ou JSON
              <input type="file" accept=".txt,.md,.markdown,.csv,.json,text/plain,text/csv,application/json" multiple onChange={(event) => void importKnowledge(event)} disabled={disabled} className="sr-only" />
            </label>
          </div>
          <textarea id="assistant-knowledge" value={preferences.knowledge} onChange={(event) => { patchPreferences({ knowledge: event.target.value }); setKnowledgeMessage(''); }} maxLength={AI_MAX_KNOWLEDGE_CHARS} rows={7} disabled={disabled} placeholder="Cole aqui fatos, regras, catálogo, perguntas frequentes ou informações que a assistente deve conhecer..." className="rv-assistant-knowledge" />
          <div className="rv-assistant-counter">
            <span>{countCharacters(preferences.knowledge)}/{AI_MAX_KNOWLEDGE_CHARS} caracteres · enviado à nuvem escolhida em cada turno</span>
            {knowledgeMessage && <span role="status" aria-live="polite" className={knowledgeMessage.includes('importado') ? 'text-emerald-300' : 'text-rose-300'}>{knowledgeMessage}</span>}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
        {([
          ['enableCamera', Camera, 'camera', 'text-fuchsia-300', 'Tirar foto sob pedido',
            (!cameraAvailable ? 'Câmera indisponível neste navegador.' : modelSupportsVision
              ? 'Confirme cada foto e decida separadamente se deseja enviá-la para análise.'
              : 'Confirme cada foto. Este modelo não recebe a imagem.') + ' A opção fica desligada ao reabrir a página.', !cameraAvailable],
          ['enableWebSearch', Search, 'search', 'text-sky-300', 'Pesquisa na Web',
            'Usa resultados atuais do Brave Search com links de fonte.', false],
          ['autoSavePhotos', Download, 'save', 'text-emerald-300', 'Salvar fotos automaticamente',
            preferences.enableCamera ? 'Baixa cada captura em JPG no dispositivo assim que a câmera terminar.'
              : 'Ative “Tirar foto sob pedido” para habilitar esta opção.', !cameraAvailable || !preferences.enableCamera],
          ['autoSaveConversation', MessageCircle, 'save', 'text-emerald-300', 'Salvar conversa automaticamente',
            'Restaura as mensagens neste navegador. Fotos e chaves não entram nesse histórico.', false],
        ] as const).map(([key, Icon, variant, color, title, detail, unavailable]) => (
          <label key={key} className={variant === 'save' ? 'rv-assistant-autosave' : 'rv-assistant-option'}>
            <span className="flex items-start gap-2">
              <Icon className={'mt-0.5 h-5 w-5 shrink-0 ' + color} />
              <span><b className="block text-sm text-slate-200">{title}</b>
                <span className="text-sm leading-relaxed text-slate-400">{detail}</span></span>
            </span>
            <input type="checkbox" checked={preferences[key]} disabled={disabled || unavailable}
              className={'rv-assistant-' + variant + '-check'} onChange={e => {
                const checked = e.currentTarget.checked;
                patchPreferences(key === 'enableCamera' && !checked
                  ? { enableCamera: false, autoSavePhotos: false } : { [key]: checked });
              }} />
          </label>
        ))}
        </div>

        {preferences.enableWebSearch && (
          <CredentialPanel
            key="brave-search"
            provider="brave"
            title="Cofre da pesquisa Web"
            keyUrl="https://api-dashboard.search.brave.com/"
            freeTier="O plano Search inclui créditos mensais gratuitos; pode exigir cartão para verificação."
            actions={braveVault}
            disabled={disabled}
            serverConfigured={braveServerConfigured}
          />
        )}
      </div>}
    </details>
  );
};
