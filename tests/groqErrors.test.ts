import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyGroqError } from '../server/groqTts';
import { GROQ_ENGLISH_MODEL } from '../src/utils/groqConfig';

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
