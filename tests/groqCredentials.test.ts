import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGroqCredential,
  GroqProxyError,
  loadGroqCredentialVault,
  maskGroqApiKey,
  orderGroqCredentials,
  runWithGroqCredentialFailover,
  saveGroqCredentialVault,
} from '../src/utils/groqCredentials';

const keyA = `gsk_${'a'.repeat(40)}`;
const keyB = `gsk_${'b'.repeat(40)}`;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test('mascara a chave sem revelar seu conteúdo', () => {
  const masked = maskGroqApiKey(keyA);
  assert.equal(masked, 'gsk_••••••••aaaa');
  assert.equal(masked.includes(keyA.slice(4, -4)), false);
});

test('salva múltiplas chaves somente no cofre informado e restaura a ativa', () => {
  const storage = memoryStorage();
  const first = createGroqCredential(keyA, 'Principal', 0, () => 'credential-a');
  const second = createGroqCredential(keyB, 'Reserva', 1, () => 'credential-b');
  saveGroqCredentialVault(storage, [first, second], second.id);

  assert.deepEqual(loadGroqCredentialVault(storage), {
    credentials: [first, second],
    activeId: second.id,
  });
  assert.deepEqual(orderGroqCredentials([first, second], second.id), [second, first]);
});

test('troca automaticamente somente quando a credencial é inválida', async () => {
  const first = createGroqCredential(keyA, 'Principal', 0, () => 'credential-a');
  const second = createGroqCredential(keyB, 'Reserva', 1, () => 'credential-b');
  const attempts: string[] = [];
  const states: Array<{ activeId?: string; rejectedIds: string[] }> = [];

  const result = await runWithGroqCredentialFailover(
    [first, second],
    async (credential) => {
      attempts.push(credential?.id || 'server');
      if (credential?.id === first.id) throw new GroqProxyError('inválida', 401, 'groq_invalid_api_key');
      return 'ok';
    },
    (state) => states.push(state),
  );

  assert.equal(result, 'ok');
  assert.deepEqual(attempts, ['credential-a', 'credential-b']);
  assert.deepEqual(states.at(-1), { activeId: 'credential-b', rejectedIds: ['credential-a'] });
});

test('não troca de chave para contornar limite 429', async () => {
  const first = createGroqCredential(keyA, 'Principal', 0, () => 'credential-a');
  const second = createGroqCredential(keyB, 'Reserva', 1, () => 'credential-b');
  const attempts: string[] = [];

  await assert.rejects(
    runWithGroqCredentialFailover([first, second], async (credential) => {
      attempts.push(credential?.id || 'server');
      throw new GroqProxyError('limite', 429, 'groq_rate_limit', '30');
    }),
    (error: unknown) => error instanceof GroqProxyError && error.status === 429,
  );
  assert.deepEqual(attempts, ['credential-a']);
});
