import assert from 'node:assert/strict';
import test from 'node:test';
import { planSpeech } from '../server/speechRequest';
import { splitGroqSpeechText, GROQ_ARABIC_MODEL, GROQ_ENGLISH_MODEL } from '../src/utils/groqConfig';
import { AZURE_PT_BR_VOICES, buildAzureSsml } from '../src/utils/azureSpeech';

test('Orpheus mantém os cortes de pontuação, Unicode, idioma e direção da versão anterior', () => {
  for (const english of [false, true]) {
    const model = english ? GROQ_ENGLISH_MODEL : GROQ_ARABIC_MODEL;
    const voice = english ? 'autumn' : 'aisha';
    for (let n = 140; n <= 401; n++) {
      const input = '[Calm] ' + 'á'.repeat(n) + '؟ 日本語! Oi, 🌎. '.repeat(20);
      const result = planSpeech('groq', { model, voice, input });
      assert.ok('chunks' in result);
      assert.deepEqual(result.chunks, splitGroqSpeechText(input, english));
    }
  }
});

test('a solicitação Azure coincide com o SSML anterior e não leva o segredo da sessão', () => {
  const input = 'João & Ana <voz> "olá"';
  for (const { id: voice } of AZURE_PT_BR_VOICES) {
    for (const speed of [0.5, 0.875, 1, 1.175, 2]) {
      const req = { input, voice, speed, region: ' BrazilSouth ', apiKey: 'valor descartado' };
      assert.deepEqual(planSpeech('azure', req), { region: 'brazilsouth', ssml: buildAzureSsml(input, voice, speed) });
    }
  }
});

test('o plano é independente entre pedidos e recusa parâmetros incompatíveis', () => {
  assert.deepEqual(planSpeech('openai', { input: ' Fala ' }), {
    body: { input: 'Fala', voice: 'alloy', speed: 1, model: 'tts-1', response_format: 'mp3' },
  });
  assert.ok('error' in planSpeech('openai', { input: 'x'.repeat(4097) }));
  assert.ok('error' in planSpeech('elevenlabs', { text: 'Oi', voiceId: 'sem espaço' }));
  assert.ok('error' in planSpeech('azure', { input: 'Oi', region: 'regiao/host' }));
  assert.ok('error' in planSpeech('groq', { input: 'Oi', model: null }));
  assert.deepEqual(planSpeech('elevenlabs', { text: 'Oi', voiceId: 'teste_1' }), {
    voice: 'teste_1', body: { text: 'Oi', model_id: 'eleven_multilingual_v2',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 } },
  });
});
