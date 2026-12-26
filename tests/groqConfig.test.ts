import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GROQ_ARABIC_MODEL,
  GROQ_ENGLISH_MODEL,
  GROQ_MAX_INPUT_CHARS,
  GROQ_MAX_TOTAL_CHARS,
  GROQ_MODELS,
  countCharacters,
  getGroqModelTermsUrl,
  getGroqVoicesForModel,
  isGroqVoiceCompatible,
  splitGroqText,
  splitGroqSpeechText,
} from '../src/utils/groqConfig';

test('expõe as vozes corretas para cada modelo do Groq', () => {
  const englishVoices = getGroqVoicesForModel(GROQ_ENGLISH_MODEL);
  const arabicVoices = getGroqVoicesForModel(GROQ_ARABIC_MODEL);

  assert.equal(englishVoices.length, 6);
  assert.equal(arabicVoices.length, 6);
  assert.equal(isGroqVoiceCompatible(GROQ_ENGLISH_MODEL, 'autumn'), true);
  assert.equal(isGroqVoiceCompatible(GROQ_ENGLISH_MODEL, 'abdullah'), false);
  assert.equal(isGroqVoiceCompatible(GROQ_ARABIC_MODEL, 'abdullah'), true);
  assert.equal(isGroqVoiceCompatible(GROQ_ARABIC_MODEL, 'autumn'), false);
  assert.equal(GROQ_MODELS.length, 2);
  assert.equal(
    getGroqModelTermsUrl(GROQ_ENGLISH_MODEL),
    'https://console.groq.com/playground?model=canopylabs%2Forpheus-v1-english',
  );
});

test('divide textos longos sem ultrapassar o limite do Orpheus', () => {
  const sentences = Array.from({ length: 12 }, (_, index) => `Sentence ${index + 1} has enough words to exercise natural splitting.`);
  const input = sentences.join(' ');
  const chunks = splitGroqText(input);

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => countCharacters(chunk) <= GROQ_MAX_INPUT_CHARS));
  assert.deepEqual(chunks.join(' ').split(/\s+/), input.split(/\s+/));
});

test('não corta caracteres Unicode compostos por pares substitutos', () => {
  const input = `${'😀'.repeat(205)} fim`;
  const chunks = splitGroqText(input);

  assert.equal(chunks.length, 2);
  assert.ok(chunks.every((chunk) => countCharacters(chunk) <= GROQ_MAX_INPUT_CHARS));
  assert.equal(chunks.join(''), input);
});

test('mantém uma síntese do plano gratuito em até dez solicitações', () => {
  const input = 'voice '.repeat(Math.ceil(GROQ_MAX_TOTAL_CHARS / 6)).slice(0, GROQ_MAX_TOTAL_CHARS).trim();
  const chunks = splitGroqText(input);

  assert.ok(chunks.length <= 10);
  assert.ok(chunks.every((chunk) => countCharacters(chunk) <= GROQ_MAX_INPUT_CHARS));
});

test('repete a direção vocal em todos os trechos longos do Orpheus inglês', () => {
  const chunks = splitGroqSpeechText(`[calm] ${'A natural conversation should keep the same calm tone. '.repeat(12)}`, true);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.startsWith('[calm] ')));
  assert.ok(chunks.every((chunk) => countCharacters(chunk) <= GROQ_MAX_INPUT_CHARS));
});
