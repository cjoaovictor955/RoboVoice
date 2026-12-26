import assert from 'node:assert/strict';
import test from 'node:test';
import { positionedParts, positionStyle } from '../src/components/positionPreview';
import { createDefaultEditableFaceParts } from '../src/utils/conversationAppearance';

test('arrasto espelhado preserva o histórico e os ajustes independentes do outro olho', () => {
  const original = createDefaultEditableFaceParts();
  original.rightEye.visible = false;
  original.rightEye.y = 12;
  const first = positionedParts(original, 'leftEye', 'rightEye', { x: 23 });
  const last = positionedParts(first, 'leftEye', 'rightEye', { x: -160 });
  assert.equal(original.leftEye.x, 0);
  assert.equal(original.rightEye.x, 0);
  assert.equal(first.rightEye.x, -23);
  assert.deepEqual(positionStyle('leftEye', last), { translate: '-160px 0px', scale: '1' });
  assert.deepEqual(last.rightEye, { x: 160, y: 12, scale: 1, visible: false });
});

test('a altura e o tamanho são iguais nos dois lados sem perder a âncora da sobrancelha', () => {
  const parts = createDefaultEditableFaceParts();
  const moved = positionedParts(parts, 'rightBrow', 'leftBrow', { x: 35, y: -45 });
  const scaled = positionedParts(moved, 'rightBrow', 'leftBrow', { scale: 2.5 });
  assert.deepEqual(positionStyle('leftBrow', scaled), { translate: 'calc(-35px - 50%) -45px', scale: '2.5' });
  assert.deepEqual(positionStyle('rightBrow', scaled), { translate: 'calc(35px - 50%) -45px', scale: '2.5' });
});

test('sem espelhar, apenas a parte selecionada muda', () => {
  const parts = createDefaultEditableFaceParts();
  const moved = positionedParts(parts, 'rightEye', undefined, { x: 52, y: 9, scale: 0.35 });
  assert.deepEqual(moved.leftEye, { x: 0, y: 0, scale: 1, visible: true });
  assert.deepEqual(positionStyle('rightEye', moved), { translate: '52px 9px', scale: '0.35' });
});
