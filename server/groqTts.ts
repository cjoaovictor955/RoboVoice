import { setTimeout as delay } from 'node:timers/promises';
import { planProvider } from './speechRequest';
import { GROQ_API_BASE_URL, requestWithTimeout, assertSuccessfulResponse, GroqUpstreamError } from './groqRequests';

export { classifyGroqError, GroqUpstreamError, validateGroqAccess, type FriendlyGroqError } from './groqRequests';
export { mergeWavBuffers } from './wav';

export async function fetchGroqSpeechChunk(params: {
  apiKey: string;
  model: string;
  voice: string;
  input: string;
  speed: number;
  signal?: AbortSignal;
}): Promise<Buffer> {
  const requestChunk = async () => await requestWithTimeout(`${GROQ_API_BASE_URL}/audio/speech`, {
    method: 'POST',
    signal: params.signal,
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: params.model,
      voice: params.voice,
      input: params.input,
      response_format: 'wav',
      speed: params.speed,
    }),
  }, async (response) => {
    await assertSuccessfulResponse(response, params.model);
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length === 0) {
      throw new GroqUpstreamError('O Groq respondeu sem gerar áudio.', 502, 'groq_empty_audio');
    }
    return audio;
  });

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestChunk();
    } catch (error) {
      if (!(error instanceof GroqUpstreamError)) throw error;
      const ms = planProvider('retry', {
        status: error.status, seconds: Number(error.retryAfter), attempt, random: Math.random(),
      });
      if (ms === null) throw error;
      try {
        await delay(ms, undefined, { signal: params.signal });
      } catch (cancelled) {
        throw params.signal?.reason ?? cancelled;
      }
    }
  }
}
