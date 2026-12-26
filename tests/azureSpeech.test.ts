import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AZURE_DEFAULT_VOICE,
  azureSpeechRate,
  buildAzureSsml,
  escapeSsmlText,
  isAzureRegionValid,
  isAzureVoiceSupported,
} from '../src/utils/azureSpeech';

test('mantém apenas regiões Azure seguras para compor o endpoint', () => {
  assert.equal(isAzureRegionValid('brazilsouth'), true);
  assert.equal(isAzureRegionValid('EastUS2'), true);
  assert.equal(isAzureRegionValid('https://exemplo.com'), false);
  assert.equal(isAzureRegionValid('../segredo'), false);
});

test('gera SSML brasileiro escapando texto e limitando velocidade', () => {
  const ssml = buildAzureSsml('Olá & <mundo>', AZURE_DEFAULT_VOICE, 1.15);
  assert.match(ssml, /xml:lang="pt-BR"/u);
  assert.match(ssml, /rate="\+15%"/u);
  assert.match(ssml, /Olá &amp; &lt;mundo&gt;/u);
  assert.equal(escapeSsmlText('"voz"'), '&quot;voz&quot;');
  assert.equal(azureSpeechRate(99), '+100%');
});

test('rejeita vozes que não pertencem ao catálogo brasileiro', () => {
  assert.equal(isAzureVoiceSupported(AZURE_DEFAULT_VOICE), true);
  assert.equal(isAzureVoiceSupported('en-US-JennyNeural'), false);
  assert.throws(() => buildAzureSsml('Teste', 'voz-inválida'), /não é compatível/u);
});
