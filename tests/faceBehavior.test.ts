import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auraGestureDuration,
  inferAuraGestureFromSpeech,
  inferAuraMoodFromSpeech,
  motionStyleMultiplier,
} from '../src/utils/faceBehavior';

test('escolhe gestos somente quando a fala contém uma intenção compatível', () => {
  assert.equal(inferAuraGestureFromSpeech('Olá! Que bom falar com você.'), 'greet');
  assert.equal(inferAuraGestureFromSpeech('Pronto, consegui concluir o seu pedido.'), 'confirm');
  assert.equal(inferAuraGestureFromSpeech('Tenho uma ideia que pode ajudar.'), 'idea');
  assert.equal(inferAuraGestureFromSpeech('Conte comigo, estou com você.'), 'care');
});

test('transforma o sentido da fala em microexpressões coerentes', () => {
  assert.equal(inferAuraMoodFromSpeech('Olá! Que bom ver você.'), 'happy');
  assert.equal(inferAuraMoodFromSpeech('Pronto, tudo certo com o pedido.'), 'confident');
  assert.equal(inferAuraMoodFromSpeech('Tenho uma ideia: e se mudarmos a abordagem?'), 'curious');
  assert.equal(inferAuraMoodFromSpeech('Sinto muito. Conte comigo.'), 'caring');
  assert.equal(inferAuraMoodFromSpeech('Atenção: isso pode representar um risco.'), 'focused');
  assert.equal(inferAuraMoodFromSpeech('A temperatura prevista é de 24 graus.'), null);
});

test('não inventa joinha ou outro gesto em uma resposta comum', () => {
  assert.equal(inferAuraGestureFromSpeech('A temperatura prevista para hoje é de 24 graus.'), 'none');
  assert.equal(inferAuraGestureFromSpeech(''), 'none');
});

test('gestos são breves e estilos de movimento mantêm uma ordem coerente', () => {
  assert.ok(auraGestureDuration('confirm') > 0);
  assert.ok(auraGestureDuration('confirm') < 3_000);
  assert.equal(auraGestureDuration('none'), 0);
  assert.ok(motionStyleMultiplier('calm') < motionStyleMultiplier('natural'));
  assert.ok(motionStyleMultiplier('natural') < motionStyleMultiplier('expressive'));
});
