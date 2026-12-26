import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONVERSATION_APPEARANCE_STORAGE_KEY,
  createDefaultConversationAppearance,
  isDefaultConversationAppearance,
  loadConversationAppearance,
  restoreFaceParts,
  sanitizeConversationAppearance,
  saveConversationAppearance,
} from '../src/utils/conversationAppearance';

test('restaurar uma peça preserva a paleta, a versão do rosto e outras peças', () => {
  const appearance = createDefaultConversationAppearance();
  appearance.faceMode = 'legacy';
  appearance.background = 'matrix';
  appearance.faceParts.mouth = { x: 10, y: -6, scale: 1.2, visible: false };
  appearance.faceParts.nose.x = 20;
  const restored = restoreFaceParts(appearance, ['mouth']);
  assert.deepEqual(restored.faceParts.mouth, { x: 0, y: 0, scale: 1, visible: true });
  assert.equal(restored.faceParts.nose.x, 20);
  assert.equal(restored.faceMode, 'legacy');
  assert.equal(restored.background, 'matrix');
  assert.equal(appearance.faceParts.mouth.visible, false);
});

test('identifica o padrão completo, inclusive quando só uma peça mudou', () => {
  const appearance = createDefaultConversationAppearance();
  assert.equal(isDefaultConversationAppearance(appearance), true);
  appearance.faceParts.leftEye.visible = false;
  assert.equal(isDefaultConversationAppearance(appearance), false);
  assert.equal(isDefaultConversationAppearance(restoreFaceParts(appearance, ['leftEye'])), true);
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test('restaura valores seguros quando a personalização está corrompida', () => {
  const result = sanitizeConversationAppearance({
    background: 'desconhecido',
    eyeScale: Number.NaN,
    mouthScale: 99,
    glowIntensity: -5,
    primaryColor: 'javascript:alert(1)',
    showGrid: 'sim',
    faceMode: 'removido',
    gesture: '<script>',
  });

  assert.equal(result.background, 'aurora');
  assert.equal(result.eyeScale, 1);
  assert.equal(result.mouthScale, 1.35);
  assert.equal(result.glowIntensity, 0);
  assert.equal(result.primaryColor, '#22d3ee');
  assert.equal(result.showGrid, true);
  assert.equal(result.faceMode, 'evolved');
  assert.equal(result.gestureMode, 'contextual');
  assert.equal(result.gestureStyle, 'organic');
  assert.equal(result.shellStyle, 'glass');
});

test('o modo leve mantém a edição ao alternar e carrega preferências antigas', () => {
  const storage = memoryStorage();
  const updated = sanitizeConversationAppearance({ eyeStyle: 'digital', lightweight: 'sim' });
  assert.equal(updated.lightweight, true);
  updated.faceParts.nose.x = 15;
  saveConversationAppearance(storage, { ...updated, lightweight: false });
  const restored = loadConversationAppearance(storage);
  assert.equal(restored.lightweight, false);
  assert.equal(restored.eyeStyle, 'digital');
  assert.equal(restored.faceParts.nose.x, 15);
});

test('salva e carrega uma aparência validada', () => {
  const storage = memoryStorage();
  const appearance = {
    ...createDefaultConversationAppearance(),
    background: 'sunset' as const,
    faceShape: 'round' as const,
    eyeStyle: 'digital' as const,
    shellStyle: 'hologram' as const,
    motionStyle: 'expressive' as const,
    gestureMode: 'off' as const,
    gestureStyle: 'hologram' as const,
    useProfileColors: false,
    primaryColor: '#FF5500',
  };

  saveConversationAppearance(storage, appearance);
  assert.ok(storage.getItem(CONVERSATION_APPEARANCE_STORAGE_KEY));
  assert.deepEqual(loadConversationAppearance(storage), {
    ...appearance,
    primaryColor: '#ff5500',
  });
});

test('migra o acabamento de mão das versões anteriores sem manter um gesto permanente', () => {
  const migrated = sanitizeConversationAppearance({
    handStyle: 'robotic',
    gesture: 'thumbs-up',
    reactiveGestures: true,
  });

  assert.equal(migrated.gestureStyle, 'robotic');
  assert.equal(migrated.gestureMode, 'contextual');
  assert.equal('gesture' in migrated, false);
});

test('ignora JSON inválido sem impedir o carregamento da conversa', () => {
  const storage = memoryStorage();
  storage.setItem(CONVERSATION_APPEARANCE_STORAGE_KEY, '{inválido');
  assert.deepEqual(loadConversationAppearance(storage), createDefaultConversationAppearance());
});

test('valida posição, tamanho e visibilidade das partes editáveis da face', () => {
  const appearance = sanitizeConversationAppearance({
    faceParts: {
      leftEye: { x: 999, y: -999, scale: 9, visible: false },
      mouth: { x: 24, y: 18, scale: 1.4, visible: true },
    },
  });

  assert.deepEqual(appearance.faceParts.leftEye, { x: 160, y: -160, scale: 2.5, visible: false });
  assert.deepEqual(appearance.faceParts.mouth, { x: 24, y: 18, scale: 1.4, visible: true });
  assert.deepEqual(appearance.faceParts.nose, { x: 0, y: 0, scale: 1, visible: true });
});
