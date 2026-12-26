import assert from 'node:assert/strict';
import test from 'node:test';
import { getNodeAudioCore } from '../server/nodeAudioCore';
import { segmentSpeechText } from '../src/utils/browserSpeech';
import { createLocalDemoReply } from '../src/utils/tabletVoice';
import { inferAuraGestureFromSpeech, inferAuraMoodFromSpeech } from '../src/utils/faceBehavior';

const core = getNodeAudioCore();
assert.ok(core);

test('classificador Rust preserva a resposta, o gesto e a expressão da rota de compatibilidade', () => {
  const inputs = [
    '', 'É um robô?', 'como falar', 'hora do curso', 'olá! como conversar', 'Oi. Que bom!',
    'OLÁ! Qual o horário da matrícula?', 'OI! O que você faz?', 'saudade. Bem-vindas à 🎓 aula',
    'uma ideia', 'que tal uma alternativa?', 'Posso te ajudar?', 'sinto muito', 'vamos explorar',
    'maravilhosa', 'meus parabéns!', 'PRONTO! Tudo certo.', 'Cuidado! Atenção, é um risco.',
    'Fico feliz.', 'Como podemos resolver?', 'pesquise', 'foto', 'web', 'pesquisa123', 'apresentação',
    'olá, veja o site', 'oito', 'Olá_internet', 'microfones', 'o que podemos tentar?', 'eu sugiro',
    'Quem e\u0301 voce\u0302?', '👩🏽‍💻. Oi! Como   podemos', 'conte comigo!', 'Onde fica o CEP?',
  ];
  for (const first of inputs) for (const second of inputs) {
    const text = first + ' ' + second;
    assert.equal(createLocalDemoReply(text, core), createLocalDemoReply(text, null), text);
    assert.equal(inferAuraGestureFromSpeech(text, core), inferAuraGestureFromSpeech(text, null), text);
    assert.equal(inferAuraMoodFromSpeech(text, core), inferAuraMoodFromSpeech(text, null), text);
  }
});

test('a divisão nativa conserva as pausas e os índices UTF-16 até o texto limite', () => {
  assert.ok(core);
  for (const max of [3, 9, 40, 75, 280, 520]) {
    for (const text of ['Olá. Tudo bem? Sim! Por aqui, sim: a voz; até mais. '.repeat(34),
      'a'.repeat(32768), 'b'.repeat(32769), 'A𐐀'.repeat(500), 'abc?!, def'.repeat(35)]) {
      const pieces = segmentSpeechText(text, max, core);
      assert.deepEqual(pieces, segmentSpeechText(text, max, null));
      assert.ok(pieces.every(item => !/[\uD800-\uDBFF]$/u.test(item.text)));
    }
  }
  assert.equal(core.speechContext('a'.repeat(32769)), null);
  assert.ok(core.segments('uma frase. outra frase.', 12)?.length);
});
