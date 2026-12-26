import assert from 'node:assert/strict';
import test from 'node:test';
import { readServerCapabilities } from '../server/providerStatus';
import { getServerCapabilities } from '../src/utils/serverCapabilities';

test('consulta IA e voz uma vez para consumidores simultâneos e permite nova tentativa', async (context) => {
  const available = readServerCapabilities({ GROQ_API_KEY: '  chave-ficticia  ', AZURE_SPEECH_KEY: '   ' });
  let attempts = 0;
  const fetchMock = context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    assert.equal(input, '/api/capabilities');
    attempts += 1;
    return attempts === 1 ? new Response(null, { status: 503 }) : Response.json(available);
  });
  const first = getServerCapabilities();
  assert.equal(first, getServerCapabilities());
  await assert.rejects(first);
  assert.equal(fetchMock.mock.callCount(), 1);

  const { ai, tts } = await getServerCapabilities();
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.deepEqual(ai, { groq: true, cerebras: false, openrouter: false, gemini: false, brave: false });
  assert.deepEqual(tts, { groq: true, azure: false, openai: false, elevenlabs: false });
});
