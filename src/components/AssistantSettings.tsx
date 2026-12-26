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

const KNOWLEDGE_FILE_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'csv', 'json']);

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
    <fieldset aria-label={title} disabled={disabled} className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-3 disabled:opacity-60">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> {title}
          </div>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">{provider === 'brave' ? freeTier : 'As chaves ficam somente nesta sessão do navegador.'}</p>
        </div>
        <a href={keyUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-cyan-300 hover:text-white">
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
                <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-200">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{credential.label}</span>
                  {active && <span className="rounded bg-cyan-400/15 px-1.5 py-0.5 text-xs uppercase text-cyan-300">ativa</span>}
                  {invalid && <span className="rounded bg-rose-400/15 px-1.5 py-0.5 text-xs uppercase text-rose-300">inválida</span>}
                </span>
                <span className="mt-0.5 block truncate font-mono text-xs text-slate-400">{maskProviderApiKey(credential.apiKey)}</span>
              </button>
              <button type="button" onClick={() => { actions.remove(credential.id); setMessage(''); }} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-rose-500/10 hover:text-rose-300" aria-label={`Remover ${credential.label}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
        {actions.vault.credentials.length === 0 && (
          <p className="rounded-lg border border-dashed border-white/10 p-2 text-xs text-slate-400">
            {serverConfigured ? `Há uma chave da ${PROVIDER_LABELS[provider]} configurada no servidor.` : 'Nenhuma chave nesta sessão.'}
          </p>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)_auto]">
        <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={40} placeholder="Nome da chave" aria-label={`Nome da chave ${PROVIDER_LABELS[provider]}`} className="min-h-11 min-w-0 rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-2 text-sm text-white outline-hidden focus:border-cyan-500" />
        <div className="relative min-w-0">
          <input type={showKey ? 'text' : 'password'} value={apiKey} onChange={(event) => { setApiKey(event.target.value); setMessage(''); }} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Chave da API" aria-label={`Chave da API ${PROVIDER_LABELS[provider]}`} className="min-h-11 w-full rounded-lg border border-white/10 bg-[#09090B] py-2 pl-2.5 pr-12 font-mono text-sm text-white outline-hidden focus:border-cyan-500" />
          <button type="button" onClick={() => setShowKey((current) => !current)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-slate-400 hover:text-white" aria-label={`${showKey ? 'Ocultar' : 'Mostrar'} chave ${PROVIDER_LABELS[provider]}`}>
            {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
        <button type="button" onClick={addCredential} disabled={!apiKey.trim() || actions.vault.credentials.length >= MAX_PROVIDER_CREDENTIALS} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-cyan-500 px-3 py-2 text-xs font-bold text-black hover:bg-cyan-400 disabled:opacity-40">
          <Plus className="h-3.5 w-3.5" /> Adicionar
        </button>
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-400 [overflow-wrap:anywhere]">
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
    if (selectedFiles.length > 6) {
      setKnowledgeMessage('Selecione no máximo 6 arquivos por importação. Nenhum arquivo foi adicionado.');
      return;
    }
    try {
      const sections: string[] = [];
      for (const file of selectedFiles) {
        const extension = file.name.includes('.') ? file.name.split('.').pop()?.toLocaleLowerCase('pt-BR') || '' : '';
        if (!KNOWLEDGE_FILE_EXTENSIONS.has(extension)) {
          throw new Error(`${file.name} não é TXT, MD, CSV ou JSON.`);
        }
        if (file.size > 1_000_000) throw new Error(`${file.name} ultrapassa 1 MB.`);
        const content = await file.text();
        sections.push(`FONTE: ${file.name}\n${content}`);
      }
      const combined = [preferences.knowledge, ...sections].filter(Boolean).join('\n\n');
      const combinedCharacters = Array.from(combined);
      const wasTruncated = combinedCharacters.length > AI_MAX_KNOWLEDGE_CHARS;
      const knowledge = combinedCharacters.slice(0, AI_MAX_KNOWLEDGE_CHARS).join('');
      patchPreferences({ knowledge });
      setKnowledgeMessage(wasTruncated
        ? `${selectedFiles.length} arquivo(s) importado(s) até o limite de ${AI_MAX_KNOWLEDGE_CHARS} caracteres; o excedente não foi adicionado.`
        : `${selectedFiles.length} arquivo(s) importado(s).`);
    } catch (error) {
      setKnowledgeMessage(error instanceof Error ? error.message : 'Não foi possível importar o conhecimento.');
    }
  };

  return (
    <details id="assistant-settings" aria-labelledby="assistant-settings-title" onToggle={e=>{ if (e.currentTarget.open) setSettingsLoaded(true); }} className="group overflow-hidden rounded-2xl border border-violet-500/25 bg-violet-500/[0.045] shadow-[0_18px_50px_rgba(0,0,0,0.2)]">
      <summary className="flex cursor-pointer list-none flex-col gap-3 px-4 py-4 marker:hidden sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="assistant-settings-title" className="flex items-center gap-2 text-sm font-semibold text-violet-100"><BrainCircuit className="h-4 w-4 text-violet-300" /> Central da IA</h2>
          <p className="mt-1 text-sm text-slate-400">Escolha o modelo, a personalidade e as ferramentas.</p>
        </div>
        <span className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${hasSelectedProviderCredential ? 'border-emerald-400/20 bg-emerald-400/8 text-emerald-200' : 'border-amber-400/20 bg-amber-400/8 text-amber-100'}`}>{provider.shortName} · {hasSelectedProviderCredential ? 'pronta' : 'configurar'}</span>
          <ChevronDown className="h-4 w-4 text-violet-300 transition-transform group-open:rotate-180" aria-hidden="true" />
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
                  <span className="mt-1 hidden text-xs leading-4 sm:block text-slate-400">{item.description}</span>
                  <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${selected ? 'bg-emerald-400/12 text-emerald-200' : 'bg-white/5 text-slate-400'}`}>cota gratuita</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-white/8 bg-black/20 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div>
            <label htmlFor="assistant-model" className="mb-1.5 block text-sm font-semibold text-slate-400">Modelo gratuito</label>
            <select id="assistant-model" value={model} onChange={(event) => patchPreferences({ models: { ...preferences.models, [preferences.provider]: event.target.value } })} disabled={disabled} className="min-h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#09090B] px-2 py-2 text-sm text-white outline-hidden focus:border-violet-500 disabled:opacity-50">
              {provider.models.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{provider.models.find((item) => item.id === model)?.description}</p>
          </div>
          <div className="rounded-xl border border-violet-400/10 bg-violet-400/[0.035] p-3">
            <p className="text-sm font-semibold text-violet-100">{provider.name}</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">{provider.freeTier}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm [&>a]:min-h-11">
              <a href={provider.apiKeyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-cyan-300 hover:text-white">Obter API <ExternalLink className="h-3 w-3" /></a>
              <a href={provider.pricingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-300 hover:text-white">Ver cotas <ExternalLink className="h-3 w-3" /></a>
              <a href={provider.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-400 hover:text-white">Documentação <ExternalLink className="h-3 w-3" /></a>
            </div>
          </div>
        </div>

        {preferences.provider === 'groq' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/15 bg-amber-500/5 p-3">
            <span className="flex items-center gap-2 text-sm text-amber-100"><KeyRound className="h-4 w-4 shrink-0 text-amber-300" /> {groqCredentialCount === 0 ? 'Nenhuma chave' : groqCredentialCount === 1 ? 'Uma chave' : `${groqCredentialCount} chaves`} no cofre Groq do Estúdio{selectedProviderServerConfigured ? ' · servidor configurado' : ''}</span>
            <button type="button" disabled={disabled} onClick={onOpenGroqSettings} className="min-h-11 rounded-lg border border-amber-400/20 px-2.5 py-1.5 text-sm font-semibold text-amber-300 hover:text-white disabled:opacity-50">Abrir cofre Groq</button>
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
            <span className="text-xs text-slate-400">{Array.from(preferences.systemPrompt).length}/{AI_MAX_SYSTEM_PROMPT_CHARS}</span>
          </div>
          <textarea id="assistant-system-prompt" value={preferences.systemPrompt} onChange={(event) => patchPreferences({ systemPrompt: event.target.value })} maxLength={AI_MAX_SYSTEM_PROMPT_CHARS} rows={6} disabled={disabled} className="w-full resize-y rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm leading-relaxed text-white outline-hidden focus:border-violet-500 disabled:opacity-50" />
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={() => patchPreferences({ systemPrompt: DEFAULT_ASSISTANT_SYSTEM_PROMPT })} disabled={disabled} className="inline-flex min-h-11 items-center gap-1 text-sm text-slate-300 hover:text-white disabled:opacity-40"><RotateCcw className="h-3 w-3" /> Restaurar prompt padrão</button>
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="assistant-knowledge" className="text-sm font-semibold text-slate-400">Base de conhecimento</label>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-sm text-cyan-300 focus-within:outline-2 focus-within:outline-cyan-300 hover:border-cyan-400/30 hover:text-white">
              <Upload className="h-3 w-3" /> Importar TXT, MD, CSV ou JSON
              <input type="file" accept=".txt,.md,.markdown,.csv,.json,text/plain,text/csv,application/json" multiple onChange={(event) => void importKnowledge(event)} disabled={disabled} className="sr-only" />
            </label>
          </div>
          <textarea id="assistant-knowledge" value={preferences.knowledge} onChange={(event) => { patchPreferences({ knowledge: event.target.value }); setKnowledgeMessage(''); }} maxLength={AI_MAX_KNOWLEDGE_CHARS} rows={7} disabled={disabled} placeholder="Cole aqui fatos, regras, catálogo, perguntas frequentes ou informações que a assistente deve conhecer..." className="w-full resize-y rounded-xl border border-white/10 bg-[#09090B] px-3 py-2.5 text-sm leading-relaxed text-white outline-hidden focus:border-cyan-500 disabled:opacity-50" />
          <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-slate-400 [overflow-wrap:anywhere]">
            <span>{Array.from(preferences.knowledge).length}/{AI_MAX_KNOWLEDGE_CHARS} caracteres · enviado à nuvem escolhida em cada turno</span>
            {knowledgeMessage && <span role="status" aria-live="polite" className={knowledgeMessage.includes('importado') ? 'text-emerald-300' : 'text-rose-300'}>{knowledgeMessage}</span>}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <span className="flex items-start gap-2">
              <Camera className="mt-0.5 h-5 w-5 shrink-0 text-fuchsia-300" />
              <span><b className="block text-sm text-slate-200">Tirar foto sob pedido</b><span className="text-sm leading-relaxed text-slate-400">{!cameraAvailable ? 'Câmera indisponível neste navegador.' : modelSupportsVision ? 'Confirme cada foto e decida separadamente se deseja enviá-la para análise.' : 'Confirme cada foto. Este modelo não recebe a imagem.'} A opção fica desligada ao reabrir a página.</span></span>
            </span>
            <input type="checkbox" checked={preferences.enableCamera} onChange={(event) => patchPreferences({ enableCamera: event.target.checked, ...(!event.target.checked ? { autoSavePhotos: false } : {}) })} disabled={disabled || !cameraAvailable} className="mt-0.5 h-5 w-5 shrink-0 accent-fuchsia-500 disabled:opacity-40" />
          </label>
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <span className="flex items-start gap-2">
              <Search className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" />
              <span><b className="block text-sm text-slate-200">Pesquisa na Web</b><span className="text-sm leading-relaxed text-slate-400">Usa resultados atuais do Brave Search com links de fonte.</span></span>
            </span>
            <input type="checkbox" checked={preferences.enableWebSearch} onChange={(event) => patchPreferences({ enableWebSearch: event.target.checked })} disabled={disabled} className="mt-0.5 h-5 w-5 shrink-0 accent-sky-500 disabled:opacity-40" />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.035] p-3">
            <span className="flex items-start gap-2">
              <Download className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <span><b className="block text-sm text-slate-200">Salvar fotos automaticamente</b><span className="text-sm leading-relaxed text-slate-400">{preferences.enableCamera ? 'Baixa cada captura em JPG no dispositivo assim que a câmera terminar.' : 'Ative “Tirar foto sob pedido” para habilitar esta opção.'}</span></span>
            </span>
            <input type="checkbox" checked={preferences.autoSavePhotos} onChange={(event) => patchPreferences({ autoSavePhotos: event.target.checked })} disabled={disabled || !cameraAvailable || !preferences.enableCamera} className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-500 disabled:opacity-40" />
          </label>
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.035] p-3">
            <span className="flex items-start gap-2">
              <MessageCircle className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <span><b className="block text-sm text-slate-200">Salvar conversa automaticamente</b><span className="text-sm leading-relaxed text-slate-400">Restaura as mensagens neste navegador. Fotos e chaves não entram nesse histórico.</span></span>
            </span>
            <input type="checkbox" checked={preferences.autoSaveConversation} onChange={(event) => patchPreferences({ autoSaveConversation: event.target.checked })} disabled={disabled} className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-500 disabled:opacity-40" />
          </label>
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
