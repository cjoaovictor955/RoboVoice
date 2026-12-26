import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeGroqChatMessages } from '../src/utils/groqChatConfig';
import { takeCodePoints, truncateUnicode } from '../src/utils/unicodeText';

test('recorta por caractere Unicode e preserva emojis na fronteira', () => {
  const text = 'a📷b✌️𐍈\ud800z';
  for (let limit = 0; limit <= text.length; limit += 1) {
    assert.equal(takeCodePoints(text, limit), Array.from(text).slice(0, limit).join(''));
  }
  assert.equal(truncateUnicode('  notícia 📷  ', 9), 'notícia 📷');
});

test('só lê as últimas 16 mensagens válidas e remove as respostas sem pergunta no início', () => {
  const input = Array.from({ length: 20_000 }, () => null as unknown);
  Object.defineProperty(input, 0, { get() { throw new Error('O contexto antigo não deve ser lido.'); } });
  input.push({ role: 'system', content: 'ignorar' }, { role: 'assistant', content: 'resposta sem pergunta' });
  for (let i = 0; i < 15; i += 1) input.push({ role: i % 2 ? 'assistant' : 'user', content: String(i) });
  const output = normalizeGroqChatMessages(input);
  assert.equal(output.length, 15);
  assert.equal(output[0]?.content, '0');
  assert.equal(output.at(-1)?.content, '14');
});
