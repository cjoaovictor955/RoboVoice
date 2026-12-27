import assert from 'node:assert/strict';
import test from 'node:test';
import { getNodeAudioCore } from '../server/nodeAudioCore';
import { importKnowledgeFiles } from '../src/utils/knowledge';
import { prepareTextForSpeech, segmentSpeechText } from '../src/utils/browserSpeech';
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

test('Rust preserva a fala de links e pausas, inclusive divisões CRLF e Unicode', () => {
  const text = '![imagem](https://example.org) [CEP](http://example.org/a) [incompleto](x) ';
  assert.equal(core.scanText(text, 0, 'links')?.text, 'imagem CEP [incompleto](x)');
  for (const value of ['Ponto https://example.org/.!?,:', '# Título\n1. Um\n- dois\n>> texto',
    '[um](https://link) http://site/<x>', 'http://. (HTTPſ://Exemplo!)\n      ◦ 📍',
    '## Um\u2028  > Dois\r\n1234) teste', '\ufeffhttps://olá..!', 'http:// \n++++', 'http://.'.repeat(600)]) {
    assert.equal(prepareTextForSpeech(value, core), prepareTextForSpeech(value, null));
  }
  const tokens = ['um', 'três', '.', ' ', '\r', '\r\n', '\n', '\u2000', '\u00a0', '!', '😀', 'ç', '\t', '\ufeff', '\ud800'];
  let seed = 43;
  for (let i = 0; i < 50; i++) {
    let value = text.repeat(i);
    for (let n = 0; n < 800; n++) {
      seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
      value += tokens[seed % tokens.length];
    }
    assert.equal(prepareTextForSpeech(value, core), prepareTextForSpeech(value, null));
  }
  assert.equal(prepareTextForSpeech('Fim' + ' '.repeat(25_000) + '!', core), 'Fim!');
});

test('importação valida o lote e lê só o prefixo necessário para 32 mil caracteres', async () => {
  let reads = 0;
  class Source extends File {
    override slice(start?: number, end?: number) {
      assert.ok(end && end < 130_000);
      reads++;
      return super.slice(start, end);
    }
    override text(): Promise<string> { throw Error('leitura integral'); }
  }
  const large = new Source(['🎤'.repeat(250_000)], 'a.txt');
  const files = Array<File>(6).fill(large);
  await assert.rejects(importKnowledgeFiles('', [...files.slice(1), new File([], 'b.exe')], core), /b.exe/);
  assert.equal(reads, 0);
  for (const engine of [core, null]) {
    const prefix = 'Já existe\n\nFONTE: a.txt\n';
    const result = await importKnowledgeFiles('Já existe', files, engine);
    assert.equal(result.truncated, true);
    assert.equal(result.knowledge, prefix + '🎤'.repeat(32000 - prefix.length));
  }
  assert.equal(reads, 2);
});

test('fala em lote resolve ênfase, código, listas e pausas antes de devolver o texto', () => {
  for (const text of ['## Título\n**Olá**   mundo. _Texto_ e __forte__, depois ' + String.fromCharCode(96) + 'código' + String.fromCharCode(96),
    '*a*, _b_, **c**, __d__', 'O __texto__ em **[link](https://exemplo.org)**\n- voce', '***x***\n___f___', '_ a _ * * X',
    'Ação *azul escuro* e *amarela*, *x*. '.repeat(100), '***fim', '## Ultrapasse **'.repeat(100)]) {
    const parsed = core.scanText(text, 0, 'links');
    assert.equal(parsed?.count, 1);
    assert.equal(parsed?.text, prepareTextForSpeech(text, null));
  }
});

test('a fala nativa trata o Markdown uma vez antes da etapa de emoji do navegador', () => {
  const text = '**__CEP__** 🎤 ***visita*** *ótima* e 👨‍👩‍👧‍👦 1️⃣!';
  const batch = core.scanText(text, 0, 'inline');
  assert.equal(batch?.count, 2);
  assert.equal(batch?.text, '__CEP__ 🎤 visita ótima e 👨‍👩‍👧‍👦 1️⃣!');
  assert.equal(prepareTextForSpeech(text, core), prepareTextForSpeech(text, null));
});

test('símbolos, indicadores regionais, modificadores e ZWJ são tratados em lote', () => {
  const plain = 'Robô 🏫 👩🏽‍💻 🇧🇷 __CEP__ 🙋🏻! ©️ 🚀. ';
  const batch = core.scanText(plain, 0, 'inline');
  assert.equal(batch?.count, 1);
  assert.equal(batch?.text, prepareTextForSpeech(plain, null));
  const corpus = Array.from({ length: 0x600 }, (_, index) => String.fromCodePoint(0x1f100 + index));
  for (const c of [...corpus, '©', '®', '*️⃣', '🎤', '\udfff', '\ud888', '👩🏽‍🦱', '👦‍', '©‍©️']) {
    const source = 'Antes **' + c + '** depois';
    assert.equal(prepareTextForSpeech(source, core), prepareTextForSpeech(source, null));
  }
});
