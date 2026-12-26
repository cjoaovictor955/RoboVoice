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

  const wait = async (delayMs: number) => await new Promise<void>((resolve, reject) => {
    if (params.signal?.aborted) {
      reject(params.signal.reason || new DOMException('Operação cancelada.', 'AbortError'));
      return;
    }
    const finish = () => {
      params.signal?.removeEventListener('abort', abort);
      resolve();
    };
    const timer = setTimeout(finish, delayMs);
    const abort = () => {
      clearTimeout(timer);
      reject(params.signal?.reason || new DOMException('Operação cancelada.', 'AbortError'));
    };
    params.signal?.addEventListener('abort', abort, { once: true });
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await requestChunk();
    } catch (error) {
      if (!(error instanceof GroqUpstreamError) || attempt === 2) throw error;
      const retryAfterSeconds = Number(error.retryAfter);
      const shortRateLimitWait = error.status === 429
        && Number.isFinite(retryAfterSeconds)
        && retryAfterSeconds > 0
        && retryAfterSeconds <= 8;
      const transientFailure = error.status === 498 || error.status >= 500;
      if (!shortRateLimitWait && !transientFailure) throw error;
      const delayMs = shortRateLimitWait
        ? Math.ceil(retryAfterSeconds * 1_000)
        : 450 * (2 ** attempt) + Math.round(Math.random() * 120);
      await wait(delayMs);
    }
  }

  throw new GroqUpstreamError('O Groq não conseguiu gerar este trecho de áudio.', 502, 'groq_audio_retry_exhausted');
}
