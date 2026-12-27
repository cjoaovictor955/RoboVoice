import React, { useState } from 'react';
import { BrainCircuit, ChevronDown } from 'lucide-react';
import type { AssistantPreferences } from '../utils/aiProviders';
import type { ProviderCredentialVault } from '../utils/providerCredentials';

// Uma falha ao carregar um painel offline não deve interromper o microfone.
function PanelUnavailable() {
  return <p className="p-3 text-sm" role="alert">Não foi possível carregar os ajustes. Verifique a conexão e recarregue a página após terminar a conversa.</p>;
}

export const settingsUnavailable = () => ({ default: PanelUnavailable });
const AssistantForm = React.lazy(() => import('./AssistantForm').catch(settingsUnavailable));

export interface CredentialVaultActions {
  vault: ProviderCredentialVault;
  invalidIds: string[];
  add: (label: string, apiKey: string) => string | null;
  remove: (credentialId: string) => void;
  select: (credentialId: string) => void;
}

export interface AssistantSettingsProps {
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

export const AssistantSettings = React.memo(function AssistantSettings({
  providerName, configured, ...props
}: AssistantSettingsProps & { providerName: string; configured: boolean }) {
  // Uma vez aberto, preserve os rascunhos ao recolher o painel.
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  return (
    <details
      id="assistant-settings"
      aria-labelledby="assistant-settings-title"
      onToggle={event => { if (event.currentTarget.open) setSettingsLoaded(true); }}
      className="group rv-assistant-panel overflow-hidden rounded-2xl border border-violet-500/25 bg-violet-500/[0.045] shadow-[0_18px_50px_rgba(0,0,0,0.2)]"
    >
      <summary className="rv-assistant-summary flex cursor-pointer list-none flex-col gap-3 px-4 py-4 marker:hidden sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="assistant-settings-title" className="rv-assistant-title flex items-center gap-2 text-sm font-semibold text-violet-100"><BrainCircuit className="h-4 w-4 text-violet-300" /> Central da IA</h2>
          <p className="mt-1 text-sm text-slate-400">Escolha o modelo, a personalidade e as ferramentas.</p>
        </div>
        <span className="rv-assistant-current flex shrink-0 items-center gap-2 self-start sm:self-auto">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${configured ? 'border-emerald-400/20 bg-emerald-400/8 text-emerald-200' : 'border-amber-400/20 bg-amber-400/8 text-amber-100'}`}>{providerName} · {configured ? 'pronta' : 'configurar'}</span>
          <ChevronDown className="rv-assistant-arrow h-4 w-4 text-violet-300 transition-transform group-open:rotate-180" aria-hidden="true" />
        </span>
      </summary>
      {settingsLoaded && (
        <React.Suspense fallback={<p className="p-4 text-sm" role="status">Carregando ajustes da IA…</p>}>
          <AssistantForm {...props} />
        </React.Suspense>
      )}
    </details>
  );
});
