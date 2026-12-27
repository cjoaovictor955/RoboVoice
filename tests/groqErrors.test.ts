import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyGroqError, fetchGroqSpeechChunk } from '../server/groqTts';
import { GROQ_ENGLISH_MODEL } from '../src/utils/groqConfig';

const speech = { apiKey: 'fixture', model: GROQ_ENGLISH_MODEL, voice: 'autumn', input: 'Oi', speed: 1 };

test('encerra após três respostas 429 curtas e preserva Retry-After', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({}, { status: 429, headers: { 'Retry-After': '0.001' } }));
  await assert.rejects(fetchGroqSpeechChunk(speech), { code: 'groq_rate_limit', retryAfter: '0.001' });
  assert.equal(fetch.mock.callCount(), 3);
});

test('interrompe a espera do Groq sem nova tentativa ao cancelar a síntese', async (t) => {
  const controller = new AbortController();
  const failure = new Error('síntese cancelada');
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    setImmediate(() => controller.abort(failure));
    return Response.json({}, { status: 429, headers: { 'Retry-After': '8' } });
  });
  await assert.rejects(fetchGroqSpeechChunk({ ...speech, signal: controller.signal }), (error) => error === failure);
  assert.equal(fetch.mock.callCount(), 1);
});

test('transforma o bloqueio de termos do Groq em orientação acionável', () => {
  const result = classifyGroqError(
    400,
    'The model `canopylabs/orpheus-v1-english` requires terms acceptance. Please have the org admin accept the terms.',
    GROQ_ENGLISH_MODEL,
  );

  assert.equal(result.code, 'groq_terms_required');
  assert.match(result.message, /administrador da organização aceite os termos/);
  assert.equal(
    result.actionUrl,
    'https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english',
  );
});

test('orienta sobre bloqueios de modelo nas permissões da organização', () => {
  const result = classifyGroqError(
    403,
    'The model is blocked at the organization level. Please have the org admin enable this model.',
  );

  assert.equal(result.code, 'groq_model_blocked_org');
  assert.equal(result.actionUrl, 'https://console.groq.com/settings/limits');
});
