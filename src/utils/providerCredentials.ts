import type { AIProviderId } from './aiProviders';

export type ExternalCredentialProviderId = Exclude<AIProviderId, 'groq'> | 'brave';

export const MAX_PROVIDER_CREDENTIALS = 8;

export interface ProviderCredential {
  id: string;
  label: string;
  apiKey: string;
}

export interface ProviderCredentialVault {
  credentials: ProviderCredential[];
  activeId: string;
}

export interface ProviderCredentialAttemptState {
  activeId?: string;
  rejectedIds: string[];
}

type VaultProvider = ExternalCredentialProviderId | 'groq';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PROVIDER_NAMES: Record<VaultProvider, string> = {
  groq: 'Groq',
  cerebras: 'Cerebras',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
  brave: 'Brave Search',
};

function vaultKey(provider: VaultProvider): string {
  return `robovoice_${provider}_credentials_v1`;
}

function activeKey(provider: VaultProvider): string {
  return `robovoice_${provider}_active_credential_v1`;
}

export class AIProxyError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'AIProxyError';
  }
}

export function normalizeProviderApiKey(value: string): string {
  return value.trim();
}

export function validateProviderApiKey(provider: VaultProvider, value: string): string | null {
  const key = normalizeProviderApiKey(value);
  if (provider === 'groq') {
    if (!key) return 'Digite uma chave do Groq.';
    return /^gsk_[A-Za-z0-9_-]{20,240}$/u.test(key) ? null
      : 'A chave deve começar com gsk_ e conter somente caracteres válidos.';
  }
  const providerName = PROVIDER_NAMES[provider];
  if (!key) return `Digite uma chave da ${providerName}.`;
  if (key.length < 12 || key.length > 512 || /\s/u.test(key)) {
    return `A chave da ${providerName} parece incompleta ou contém espaços.`;
  }
  if (provider === 'openrouter' && !key.startsWith('sk-or-')) {
    return 'A chave do OpenRouter normalmente começa com sk-or-. Confira a chave copiada.';
  }
  if (provider === 'gemini' && !key.startsWith('AIza')) {
    return 'A chave do Gemini normalmente começa com AIza. Confira a chave copiada.';
  }
  return null;
}

export function maskProviderApiKey(value: string): string {
  const key = normalizeProviderApiKey(value);
  if (key.length < 9) return '••••••••';
  const visibleStart = Math.min(7, Math.max(4, key.indexOf('-') + 1));
  return `${key.slice(0, visibleStart)}••••••••${key.slice(-4)}`;
}

export function createProviderCredential(
  provider: VaultProvider,
  apiKey: string,
  label: string,
  position: number,
  idFactory: () => string = () => crypto.randomUUID(),
): ProviderCredential {
  const validationError = validateProviderApiKey(provider, apiKey);
  if (validationError) throw new Error(validationError);
  const cleanLabel = label.trim().replace(/\s+/gu, ' ').slice(0, 40);
  return {
    id: idFactory(),
    label: cleanLabel || `Chave ${PROVIDER_NAMES[provider]} ${position + 1}`,
    apiKey: normalizeProviderApiKey(apiKey),
  };
}

function isStoredCredential(provider: VaultProvider, value: unknown): value is ProviderCredential {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === 'string'
    && candidate.id.length >= 4
    && typeof candidate.label === 'string'
    && candidate.label.length > 0
    && candidate.label.length <= 40
    && typeof candidate.apiKey === 'string'
    && validateProviderApiKey(provider, candidate.apiKey) === null;
}

export function loadProviderCredentialVault(
  storage: StorageLike,
  provider: VaultProvider,
): ProviderCredentialVault {
  try {
    const parsed = JSON.parse(storage.getItem(vaultKey(provider)) || '[]') as unknown;
    const credentials = Array.isArray(parsed)
      ? parsed.filter((credential) => isStoredCredential(provider, credential)).slice(0, MAX_PROVIDER_CREDENTIALS)
      : [];
    const savedActiveId = storage.getItem(activeKey(provider)) || '';
    const activeId = credentials.some((credential) => credential.id === savedActiveId)
      ? savedActiveId
      : credentials[0]?.id || '';
    return { credentials, activeId };
  } catch {
    return { credentials: [], activeId: '' };
  }
}

export function saveProviderCredentialVault(
  storage: StorageLike,
  provider: VaultProvider,
  vault: ProviderCredentialVault,
): void {
  const credentials = vault.credentials
    .filter((credential) => isStoredCredential(provider, credential))
    .slice(0, MAX_PROVIDER_CREDENTIALS);
  if (credentials.length === 0) {
    storage.removeItem(vaultKey(provider));
    storage.removeItem(activeKey(provider));
    return;
  }
  storage.setItem(vaultKey(provider), JSON.stringify(credentials));
  const safeActiveId = credentials.some((credential) => credential.id === vault.activeId)
    ? vault.activeId
    : credentials[0].id;
  storage.setItem(activeKey(provider), safeActiveId);
}

export function orderProviderCredentials(vault: ProviderCredentialVault): ProviderCredential[] {
  const active = vault.credentials.find((credential) => credential.id === vault.activeId);
  return active
    ? [active, ...vault.credentials.filter((credential) => credential.id !== vault.activeId)]
    : [...vault.credentials];
}

function retryDescription(retryAfter: string): string {
  const seconds = Number(retryAfter);
  if (!Number.isFinite(seconds) || seconds <= 0) return retryAfter;
  if (seconds < 60) return `${Math.ceil(seconds)} segundos`;
  return `${Math.ceil(seconds / 60)} minutos`;
}

export async function readAIProxyError(response: Response, fallback: string,
  ProxyError = AIProxyError, defaultCode = 'ai_proxy_error'): Promise<AIProxyError> {
  const payload = await response.json().catch(() => null) as { error?: string; code?: string } | null;
  const retryAfter = response.headers.get('retry-after') || undefined;
  let message = payload?.error || fallback;
  if (response.status === 429 && retryAfter) {
    message = `${message} Tente novamente em aproximadamente ${retryDescription(retryAfter)}.`;
  }
  return new ProxyError(message, response.status, payload?.code || defaultCode, retryAfter);
}

export async function runWithProviderCredentialFailover<T>(
  credentials: ProviderCredential[],
  operation: (credential?: ProviderCredential) => Promise<T>,
  onStateChange?: (state: ProviderCredentialAttemptState) => void,
  isInvalid = (error: unknown) => error instanceof AIProxyError && error.status === 401,
): Promise<T> {
  if (credentials.length === 0) return await operation(undefined);

  const rejectedIds: string[] = [];
  let lastInvalidError: unknown;
  for (const credential of credentials) {
    try {
      const result = await operation(credential);
      onStateChange?.({ activeId: credential.id, rejectedIds });
      return result;
    } catch (error) {
      if (!isInvalid(error)) {
        onStateChange?.({ activeId: credential.id, rejectedIds });
        throw error;
      }
      rejectedIds.push(credential.id);
      lastInvalidError = error;
      onStateChange?.({ rejectedIds: [...rejectedIds] });
    }
  }

  throw lastInvalidError instanceof Error
    ? lastInvalidError
    : new Error('Nenhuma chave válida deste provedor está disponível nesta sessão.');
}
