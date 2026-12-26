import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_MAX_KNOWLEDGE_CHARS,
  DEFAULT_ASSISTANT_SYSTEM_PROMPT,
  buildAssistantSystemPrompt,
  createDefaultAssistantPreferences,
  getAIProvider,
  isAIModelSupported,
  sanitizeAssistantPreferences,
} from '../src/utils/aiProviders';

test('mantém somente provedores e modelos gratuitos permitidos', () => {
  const preferences = sanitizeAssistantPreferences({
    provider: 'openrouter',
    models: {
      openrouter: 'openai/gpt-paid',
      cerebras: 'gpt-oss-120b',
      gemini: 'gemini-3.5-flash-lite',
    },
    systemPrompt: 'Você é a Nina.',
    knowledge: 'Catálogo interno.',
    enableWebSearch: true,
    enableCamera: false,
    autoSavePhotos: true,
    autoSaveConversation: true,
  });

  assert.equal(preferences.provider, 'openrouter');
  assert.equal(preferences.models.openrouter, 'openrouter/free');
  assert.equal(preferences.models.cerebras, 'gpt-oss-120b');
  assert.equal(preferences.systemPrompt, 'Você é a Nina.');
  assert.equal(preferences.enableWebSearch, true);
  assert.equal(preferences.enableCamera, false);
  assert.equal(preferences.autoSavePhotos, true);
  assert.equal(preferences.autoSaveConversation, true);
});

test('migra a preferência do Qwen 3.6 para o 3.8 sem oferecer o modelo antigo', () => {
  const preferences = sanitizeAssistantPreferences({ models: { groq: 'qwen/qwen3.6-27b' } });
  assert.equal(preferences.models.groq, 'qwen/qwen3.8-27b');
  assert.equal(isAIModelSupported('groq', 'qwen/qwen3.6-27b'), false);
  assert.equal(getAIProvider('groq').models.find(({ id }) => id === preferences.models.groq)?.supportsVision, true);
});

test('limita a base de conhecimento e a identifica como dados, não instruções', () => {
  const knowledge = 'x'.repeat(AI_MAX_KNOWLEDGE_CHARS + 50);
  const preferences = sanitizeAssistantPreferences({
    ...createDefaultAssistantPreferences(),
    knowledge,
  });
  const prompt = buildAssistantSystemPrompt({
    systemPrompt: 'Personalidade própria.',
    knowledge: preferences.knowledge,
    enableWebSearch: true,
    enableCamera: true,
  });

  assert.equal(Array.from(preferences.knowledge).length, AI_MAX_KNOWLEDGE_CHARS);
  assert.match(prompt, /apenas como dados de referência/iu);
  assert.match(prompt, /web_search/u);
  assert.match(prompt, /take_photo/u);
});

test('restaura o prompt brasileiro padrão quando o valor salvo está vazio', () => {
  const preferences = sanitizeAssistantPreferences({ systemPrompt: '   ' });
  assert.equal(preferences.systemPrompt, DEFAULT_ASSISTANT_SYSTEM_PROMPT);
  assert.match(preferences.systemPrompt, /português brasileiro/iu);
});

test('mantém ferramentas e visão somente em modelos gratuitos declarados', () => {
  const openRouter = getAIProvider('openrouter').models.find((model) => model.id === 'openrouter/free');
  const cerebras = getAIProvider('cerebras');
  assert.equal(openRouter?.supportsTools, true);
  assert.equal(openRouter?.supportsVision, true);
  assert.ok(cerebras.models.some((model) => model.id === 'zai-glm-4.7' && model.supportsTools));
});
