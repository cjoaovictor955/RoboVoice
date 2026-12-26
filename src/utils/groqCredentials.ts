export const GROQ_CREDENTIAL_VAULT_KEY = 'robovoice_groq_credentials_v1';
export const GROQ_ACTIVE_CREDENTIAL_KEY = 'robovoice_groq_active_credential_v1';
export const GROQ_MAX_SAVED_CREDENTIALS = 8;

export interface GroqCredential {
  id: string;
  label: string;
  apiKey: string;
}

export interface GroqCredentialAttemptState {
  activeId?: string;
  rejectedIds: string[];
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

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

export function normalizeGroqApiKey(value: string): string {
  return value.trim();
}

export function validateGroqApiKey(value: string): string | null {
  const key = normalizeGroqApiKey(value);
  if (!key) return 'Digite uma chave do Groq.';
  if (!/^gsk_[A-Za-z0-9_-]{20,240}$/u.test(key)) {
    return 'A chave deve começar com gsk_ e conter somente caracteres válidos.';
  }
  return null;
}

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
  const validationError = validateGroqApiKey(apiKey);
  if (validationError) throw new Error(validationError);
  const cleanLabel = label.trim().replace(/\s+/gu, ' ').slice(0, 40);
  return {
    id: idFactory(),
    label: cleanLabel || `Chave Groq ${position + 1}`,
    apiKey: normalizeGroqApiKey(apiKey),
  };
}

function isStoredCredential(value: unknown): value is GroqCredential {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === 'string'
    && candidate.id.length >= 4
    && typeof candidate.label === 'string'
    && candidate.label.length > 0
    && candidate.label.length <= 40
    && typeof candidate.apiKey === 'string'
    && validateGroqApiKey(candidate.apiKey) === null;
}

export function loadGroqCredentialVault(storage: StorageLike): {
  credentials: GroqCredential[];
  activeId: string;
} {
  try {
    const parsed = JSON.parse(storage.getItem(GROQ_CREDENTIAL_VAULT_KEY) || '[]') as unknown;
    const credentials = Array.isArray(parsed)
      ? parsed.filter(isStoredCredential).slice(0, GROQ_MAX_SAVED_CREDENTIALS)
      : [];
    const savedActiveId = storage.getItem(GROQ_ACTIVE_CREDENTIAL_KEY) || '';
    const activeId = credentials.some((credential) => credential.id === savedActiveId)
      ? savedActiveId
      : credentials[0]?.id || '';
    return { credentials, activeId };
  } catch {
    return { credentials: [], activeId: '' };
  }
}

export function saveGroqCredentialVault(
  storage: StorageLike,
  credentials: GroqCredential[],
  activeId: string,
): void {
  const safeCredentials = credentials.filter(isStoredCredential).slice(0, GROQ_MAX_SAVED_CREDENTIALS);
  if (safeCredentials.length === 0) {
    storage.removeItem(GROQ_CREDENTIAL_VAULT_KEY);
    storage.removeItem(GROQ_ACTIVE_CREDENTIAL_KEY);
    return;
  }
  storage.setItem(GROQ_CREDENTIAL_VAULT_KEY, JSON.stringify(safeCredentials));
  const safeActiveId = safeCredentials.some((credential) => credential.id === activeId)
    ? activeId
    : safeCredentials[0].id;
  storage.setItem(GROQ_ACTIVE_CREDENTIAL_KEY, safeActiveId);
}

export function orderGroqCredentials(
  credentials: GroqCredential[],
  activeId: string,
): GroqCredential[] {
  const active = credentials.find((credential) => credential.id === activeId);
  return active
    ? [active, ...credentials.filter((credential) => credential.id !== activeId)]
    : [...credentials];
}

interface GroqErrorPayload {
  error?: string;
  code?: string;
}

function retryDescription(retryAfter: string): string {
  const seconds = Number(retryAfter);
  if (!Number.isFinite(seconds) || seconds <= 0) return retryAfter;
  if (seconds < 60) return `${Math.ceil(seconds)} segundos`;
  return `${Math.ceil(seconds / 60)} minutos`;
}

export async function readGroqProxyError(response: Response, fallback: string): Promise<GroqProxyError> {
  const payload = await response.json().catch(() => null) as GroqErrorPayload | null;
  const retryAfter = response.headers.get('retry-after') || undefined;
  let message = payload?.error || fallback;
  if (response.status === 429 && retryAfter) {
    message = `${message} Tente novamente em aproximadamente ${retryDescription(retryAfter)}.`;
  }
  return new GroqProxyError(
    message,
    response.status,
    payload?.code || 'groq_proxy_error',
    retryAfter,
  );
}

export async function runWithGroqCredentialFailover<T>(
  credentials: GroqCredential[],
  operation: (credential?: GroqCredential) => Promise<T>,
  onStateChange?: (state: GroqCredentialAttemptState) => void,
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
      const invalidCredential = error instanceof GroqProxyError
        && (error.status === 401 || error.code === 'groq_invalid_api_key');
      if (!invalidCredential) {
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
    : new Error('Nenhuma chave válida do Groq está disponível nesta sessão.');
}
