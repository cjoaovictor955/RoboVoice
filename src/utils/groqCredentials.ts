import {
  MAX_PROVIDER_CREDENTIALS, createProviderCredential, loadProviderCredentialVault,
  normalizeProviderApiKey, orderProviderCredentials, readAIProxyError, runWithProviderCredentialFailover,
  saveProviderCredentialVault, validateProviderApiKey,
  type ProviderCredential as GroqCredential, type ProviderCredentialAttemptState as GroqCredentialAttemptState,
  type StorageLike,
} from './providerCredentials';

export type { GroqCredential, GroqCredentialAttemptState };
export const GROQ_CREDENTIAL_VAULT_KEY = 'robovoice_groq_credentials_v1';
export const GROQ_ACTIVE_CREDENTIAL_KEY = 'robovoice_groq_active_credential_v1';
export const GROQ_MAX_SAVED_CREDENTIALS = MAX_PROVIDER_CREDENTIALS;

export class GroqProxyError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'GroqProxyError';
  }
}

export const normalizeGroqApiKey = normalizeProviderApiKey;
export const validateGroqApiKey = (value: string) => validateProviderApiKey('groq', value);

export function maskGroqApiKey(value: string): string {
  const key = normalizeGroqApiKey(value);
  if (key.length < 8) return 'gsk_••••';
  return `${key.slice(0, 4)}••••••••${key.slice(-4)}`;
}

export function createGroqCredential(
  apiKey: string,
  label: string,
  position: number,
  idFactory: () => string = () => crypto.randomUUID(),
): GroqCredential {
  return createProviderCredential('groq', apiKey, label, position, idFactory);
}

export function loadGroqCredentialVault(storage: StorageLike) {
  return loadProviderCredentialVault(storage, 'groq');
}

export function saveGroqCredentialVault(storage: StorageLike, credentials: GroqCredential[], activeId: string) {
  saveProviderCredentialVault(storage, 'groq', { credentials, activeId });
}

export function orderGroqCredentials(credentials: GroqCredential[], activeId: string) {
  return orderProviderCredentials({ credentials, activeId });
}

export function readGroqProxyError(response: Response, fallback: string): Promise<GroqProxyError> {
  return readAIProxyError(response, fallback, GroqProxyError, 'groq_proxy_error');
}

export async function runWithGroqCredentialFailover<T>(
  credentials: GroqCredential[],
  operation: (credential?: GroqCredential) => Promise<T>,
  onStateChange?: (state: GroqCredentialAttemptState) => void,
): Promise<T> {
  return runWithProviderCredentialFailover(credentials, operation, onStateChange,
    error => error instanceof GroqProxyError && (error.status === 401 || error.code === 'groq_invalid_api_key'));
}
