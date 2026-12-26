import assert from 'node:assert/strict';
import test from 'node:test';
import { FACE_LIMITS, readFaceDetails, type DetailKey } from '../src/utils/faceDetails';
import { economyEnabled } from '../src/utils/economy';
import {
  createDefaultConversationAppearance,
  loadConversationAppearance,
  saveConversationAppearance,
  isDefaultConversationAppearance,
  sanitizeConversationAppearance,
} from '../src/utils/conversationAppearance';

test('aparências anteriores recebem parâmetros neutros sem perder cores ou posição', () => {
  const legacy = sanitizeConversationAppearance({ primaryColor: '#328fed', faceParts: { leftEye: { x: -8 } } });
  assert.equal(legacy.primaryColor, '#328fed');
  assert.equal(legacy.faceParts.leftEye.x, -8);
  assert.equal(legacy.details.iris, 100);
  assert.equal(legacy.details.smile, 11);
  const copy = createDefaultConversationAppearance();
  copy.details.colors.leftEye = '#112233';
  assert.equal(isDefaultConversationAppearance(copy), false);
  assert.equal(isDefaultConversationAppearance(createDefaultConversationAppearance()), true);
});

test('todos os controles validam limites e rejeitam dados corrompidos', () => {
  for (const key of Object.keys(FACE_LIMITS) as DetailKey[]) {
    const [min, max, initial] = FACE_LIMITS[key];
    assert.equal(readFaceDetails({ [key]: min - 1 })[key], min);
    assert.equal(readFaceDetails({ [key]: max + 1 })[key], max);
    for (const bad of [NaN, Infinity, '42', null]) assert.equal(readFaceDetails({ [key]: bad })[key], initial);
  }
  const d = readFaceDetails({ sectors: 0, colors: { iris: '#3AD8AB', leftEye: 'url(x)', unknown: '#112233' } });
  assert.deepEqual(d.colors, { iris: '#3ad8ab' });
  assert.equal(d.sectors, 0);
});

test('detalhes, cores e assimetria voltam após salvar e recarregar', () => {
  const look = createDefaultConversationAppearance();
  look.details.pulse = 0;
  look.details.colors.mouth = '#23ae87';
  look.details.eyeTilt = -11;
  look.faceParts.leftEye.y = 17;
  let saved = '';
  saveConversationAppearance(
    {
      getItem: () => saved,
      setItem: (_, data) => {
        saved = data;
      },
    },
    look,
  );
  const copy = loadConversationAppearance({ getItem: () => saved, setItem: () => {} });
  assert.deepEqual(copy, look);
  assert.equal(isDefaultConversationAppearance(copy), false);
});

test('economia automática considera CPU, memória e tela de toque e respeita escolha manual', () => {
  assert.equal(economyEnabled('auto', { deviceMemory: 2 }, 1280), true);
  assert.equal(economyEnabled('auto', { hardwareConcurrency: 4 }, 1920), true);
  assert.equal(economyEnabled('auto', { maxTouchPoints: 1 }, 800), true);
  assert.equal(economyEnabled('auto', {}, 1920), false);
  assert.equal(economyEnabled('off', { deviceMemory: 1 }, 800), false);
  assert.equal(economyEnabled('on', {}, 1920), true);
});
