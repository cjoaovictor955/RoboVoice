import assert from 'node:assert/strict';
import test from 'node:test';
import { facePartTranslate, fitFaceScale } from '../src/utils/faceLayout';

test('mantém a âncora da boca, das sobrancelhas e do halo ao aplicar a edição', () => {
  const part = { x: 24, y: -12, scale: 1.2, visible: true };
  assert.equal(facePartTranslate('mouth', part), 'calc(24px - 50%) -12px');
  assert.equal(facePartTranslate('rightBrow', part), 'calc(24px - 50%) -12px');
  assert.equal(facePartTranslate('halo', part), 'calc(24px - 50%) calc(-12px - 50%)');
  assert.equal(facePartTranslate('rightEye', part), '24px -12px');
});

test('encaixa a face pela largura no celular em pé e pela altura em paisagem', () => {
  assert.equal(fitFaceScale(390, 780, 390, 292, 2), 358 / 390);
  assert.equal(fitFaceScale(780, 360, 344, 350, 2), 328 / 350);
  assert.equal(fitFaceScale(1280, 920, 344, 350, 2), 2);
});
