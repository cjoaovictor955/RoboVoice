import test from 'node:test';
import assert from 'node:assert/strict';
import { tabletLips, tabletPose, touchGaze } from '../src/utils/tabletExpression';

test('a conversa tem prioridade sobre o humor do perfil e volta ao repouso', () => {
  assert.deepEqual((['acquiring', 'listening', 'ready', 'transcribing', 'thinking', 'speaking', 'idle'] as const)
    .map((stage) => tabletPose(stage, 'happy', 'caring')),
    ['attentive', 'attentive', 'ready', 'thinking', 'thinking', 'gentle', 'welcome']);
  assert.equal(tabletPose('speaking', 'talking', 'curious'), 'curious');
  assert.equal(tabletPose('speaking', 'talking', 'happy'), 'delighted');
  assert.equal(tabletPose('idle', 'surprised', null), 'surprised');
});

test('o olhar segue o toque com o mesmo limite em retrato e em paisagem', () => {
  assert.deepEqual(touchGaze(80, 360, 320, 480), { x: -0.5, y: 0.5, wink: 'left' });
  assert.deepEqual(touchGaze(160, 180, 640, 240), touchGaze(80, 360, 320, 480));
  assert.deepEqual(touchGaze(900, -10, 800, 480), { x: 1, y: -1, wink: 'right' });
  assert.equal(touchGaze(0, 0, 0, 0).x, 0);
});

test('lábios fechados independem do volume e o O é menor que o sorriso', () => {
  const base = { openY: 0, scaleX: 1, curve: 0.4, roundness: 0, teeth: 0.2, glowBoost: 1 };
  assert.equal(tabletLips(base, 1).opening, 0);
  const o = tabletLips({ ...base, scaleX: 0.5, openY: 0.8, roundness: 1 }, 0.7);
  assert.ok(o.opening > 25 && o.halfWidth < tabletLips(base, 0).halfWidth);
  assert.ok(tabletLips({ ...base, openY: 2, scaleX: 2 }, 1.5).opening <= 42);
});
