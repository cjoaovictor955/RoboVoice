import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateSpeechDurationMs,
  listPortugueseVoices,
  prepareTextForSpeech,
  segmentSpeechText,
  selectReplayVoice,
} from '../src/utils/browserSpeech';

test('prioriza voz natural em português brasileiro', () => {
  const voices = listPortugueseVoices([
    { voiceURI: 'pt-pt', name: 'Voz portuguesa', lang: 'pt-PT', default: true },
    { voiceURI: 'pt-br-local', name: 'Voz brasileira local', lang: 'pt-BR', localService: true },
    { voiceURI: 'pt-br-natural', name: 'Voz brasileira Online (Natural)', lang: 'pt_BR' },
    { voiceURI: 'en', name: 'English', lang: 'en-US' },
  ]);

  assert.deepEqual(voices.map((voice) => voice.voiceURI), [
    'pt-br-natural',
    'pt-br-local',
    'pt-pt',
  ]);
});

test('a repetição usa uma voz instalada em português e respeita a seleção local', () => {
  const voices = listPortugueseVoices([
    { voiceURI: 'en', name: 'Local', lang: 'en-US', localService: true },
    { voiceURI: 'online', name: 'Natural', lang: 'pt-BR', localService: false },
    { voiceURI: 'primeira', name: 'Primeira', lang: 'pt-BR', localService: true },
    { voiceURI: 'outra', name: 'Segunda', lang: 'pt-BR', localService: true },
  ]);
  assert.equal(selectReplayVoice(voices, 'online')?.voiceURI, 'primeira');
  assert.equal(selectReplayVoice(voices, 'outra')?.voiceURI, 'outra');
  assert.equal(selectReplayVoice(voices.slice(0, 1), 'online'), null);
  assert.equal(selectReplayVoice([], ''), null);
});

test('mantém respostas normais em uma única fala para preservar a entonação', () => {
  const text = 'Olá! Posso ajudar você com isso agora, de um jeito simples e direto.';
  assert.deepEqual(segmentSpeechText(text), [{ text, start: 0 }]);
});

test('divide somente textos longos e respeita pausas naturais', () => {
  const first = 'Esta é a primeira frase, criada para testar uma pausa natural.';
  const second = 'Esta é a segunda frase, que deve ficar em outro trecho sem cortar palavras.';
  const segments = segmentSpeechText(`${first} ${second}`, 75);

  assert.equal(segments.length, 2);
  assert.equal(segments[0].text, first);
  assert.equal(segments[1].text, second);
  assert.ok(segments.every((segment) => segment.text.length <= 75));
});

test('limpa marcação visual antes de falar', () => {
  assert.equal(
    prepareTextForSpeech('Veja **isto** em https://example.com/test agora.'),
    'Veja isto em link enviado agora.',
  );
});

test('preserva pausas, acentos e o título dos links ao preparar uma resposta', () => {
  const input = '## Próximos passos\n- Abra **Configurações** 😊\n- Leia [o guia](https://exemplo.com/guia).\n\nA nota foi 3,5 em C#. Veja https://exemplo.com/nota!';
  assert.equal(prepareTextForSpeech(input), 'Próximos passos. Abra Configurações. Leia o guia. A nota foi 3,5 em C#. Veja link enviado!');
});

test('usa uma referência falada para blocos de código', () => {
  const clean = prepareTextForSpeech('Veja o exemplo:\n\n```js\nalert(123)\n```\n\nFuncionou?');
  assert.equal(clean, 'Veja o exemplo: O trecho de código está na conversa. Funcionou?');
  assert.equal(prepareTextForSpeech(clean), clean);
});

test('estima uma duração estável para o fallback de sincronização labial', () => {
  const normal = estimateSpeechDurationMs('um dois três quatro cinco', 1);
  const fast = estimateSpeechDurationMs('um dois três quatro cinco', 1.25);
  assert.ok(normal >= 600);
  assert.ok(fast < normal);
});
