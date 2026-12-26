import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLocalDemoReply,
  describeBrowserRecognitionError,
  getBrowserSpeechRecognitionConstructor,
  readBrowserSpeechTranscript,
} from '../src/utils/tabletVoice';

test('detecta o reconhecimento de fala padrão ou prefixado do navegador', () => {
  class Recognition {}
  const standard = { SpeechRecognition: Recognition } as unknown as Window & typeof globalThis;
  const prefixed = { webkitSpeechRecognition: Recognition } as unknown as Window & typeof globalThis;
  assert.equal(getBrowserSpeechRecognitionConstructor(standard), Recognition);
  assert.equal(getBrowserSpeechRecognitionConstructor(prefixed), Recognition);
  assert.equal(getBrowserSpeechRecognitionConstructor({} as Window & typeof globalThis), null);
});

test('mantém os trechos finalizados e inclui as palavras mais recentes sem repeti-los', () => {
  const result = (transcript: string, isFinal: boolean) => ({ 0: { transcript }, length: 1, isFinal });
  const earlier = result('Olá, Aura.', true);
  assert.equal(readBrowserSpeechTranscript([earlier, result(' Me conte', false)]), 'Olá, Aura. Me conte');
  assert.equal(readBrowserSpeechTranscript([earlier, result('Me conte uma história.', true)]), 'Olá, Aura. Me conte uma história.');
});

test('explica erros comuns do microfone em linguagem acionável', () => {
  assert.match(describeBrowserRecognitionError('not-allowed'), /permissões/iu);
  assert.match(describeBrowserRecognitionError('no-speech'), /tente novamente/iu);
  assert.equal(describeBrowserRecognitionError('aborted'), '');
});

test('o modo demonstração local é claro e não finge usar uma nuvem', () => {
  assert.match(createLocalDemoReply('Oi, quem é você?'), /Aura/iu);
  assert.match(createLocalDemoReply('Pesquise o clima na web'), /disponível quando/iu);
  assert.match(createLocalDemoReply('Conte uma história longa'), /modo demonstração local/iu);
});

test('a demonstração do CEP orienta visitantes sem inventar vagas, horários ou cursos', () => {
  assert.match(createLocalDemoReply('Qual é o projeto?'), /CEP Bairro da Juventude/u);
  assert.match(createLocalDemoReply('Como conversar com tanto barulho?'), /Ouvir.*Enviar/u);
  assert.match(createLocalDemoReply('Oi, quando abre a matrícula no CEP?'), /equipe do CEP/u);
  assert.match(createLocalDemoReply('Existem vagas?'), /Ainda não tenho esses dados/u);
  assert.match(createLocalDemoReply('Obrigado, tchau!'), /Até mais/u);
});
