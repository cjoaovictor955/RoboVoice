import assert from 'node:assert/strict';
import test from 'node:test';
import { charToViseme, wordToVisemes } from '../src/utils/phonemeEngine';

test('trata H isolado como silencioso', () => {
  assert.deepEqual(charToViseme('h'), {
    viseme: 'REST',
    label: 'H [Silencioso]',
  });

  const visemes = wordToVisemes('hora', 400);
  assert.equal(visemes[0]?.viseme, 'OO');
  assert.ok(visemes.every((item) => item.label !== 'H [Silencioso]'));
});

test('consome CH como um único dígrafo sem animar o H novamente', () => {
  const visemes = wordToVisemes('chave', 500);

  assert.deepEqual(
    visemes.map((item) => item.viseme),
    ['TH_SZ', 'AA', 'FV', 'EE'],
  );
  assert.equal(visemes[0]?.label, 'CH');
});

test('consome dígrafos palatais e consoantes dobradas uma única vez', () => {
  assert.deepEqual(
    wordToVisemes('nh', 240).map((item) => item.viseme),
    ['EE'],
  );
  assert.deepEqual(
    wordToVisemes('carro', 500).map((item) => item.viseme),
    ['TH_SZ', 'AA', 'TH_SZ', 'OO'],
  );
});

test('mantém repouso durante uma entrada formada apenas por H silencioso', () => {
  assert.deepEqual(wordToVisemes('h', 180), [{
    viseme: 'REST',
    durationMs: 180,
    label: 'Pausa',
  }]);
});
