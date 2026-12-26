import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AIProxyError,
  createProviderCredential,
  loadProviderCredentialVault,
  maskProviderApiKey,
  orderProviderCredentials,
  runWithProviderCredentialFailover,
  saveProviderCredentialVault,
} from '../src/utils/providerCredentials';

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const keyA = 'sk-or-v1-aaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const keyB = 'sk-or-v1-bbbbbbbbbbbbbbbbbbbbbbbbbbbb';

test('salva até o cofre específico do provedor e restaura a chave ativa', () => {
  const storage = new MemoryStorage();
  const first = createProviderCredential('openrouter', keyA, 'Principal', 0, () => 'openrouter-a');
  const second = createProviderCredential('openrouter', keyB, 'Reserva', 1, () => 'openrouter-b');
  saveProviderCredentialVault(storage, 'openrouter', { credentials: [first, second], activeId: second.id });

  const vault = loadProviderCredentialVault(storage, 'openrouter');
  assert.equal(vault.activeId, second.id);
  assert.deepEqual(orderProviderCredentials(vault), [second, first]);
  assert.equal(loadProviderCredentialVault(storage, 'cerebras').credentials.length, 0);
  assert.equal(maskProviderApiKey(keyA).includes(keyA), false);
});

test('troca chaves de outras nuvens somente em erro de autenticação', async () => {
  const credentials = [
    createProviderCredential('openrouter', keyA, 'A', 0, () => 'a'),
    createProviderCredential('openrouter', keyB, 'B', 1, () => 'b'),
  ];
  const attempts: string[] = [];
  const value = await runWithProviderCredentialFailover(credentials, async (credential) => {
    attempts.push(credential?.id || 'server');
    if (credential?.id === 'a') throw new AIProxyError('inválida', 401, 'openrouter_invalid_api_key');
    return 'ok';
  });
  assert.equal(value, 'ok');
  assert.deepEqual(attempts, ['a', 'b']);

  const limitedAttempts: string[] = [];
  await assert.rejects(
    runWithProviderCredentialFailover(credentials, async (credential) => {
      limitedAttempts.push(credential?.id || 'server');
      throw new AIProxyError('limite', 429, 'openrouter_rate_limit');
    }),
    (error: unknown) => error instanceof AIProxyError && error.status === 429,
  );
  assert.deepEqual(limitedAttempts, ['a']);
});
