import { getGroqModelTermsUrl } from '../src/utils/groqConfig';
import type { AudioCore } from '../src/utils/audioCore';

const GROQ_API_BASE_URL = 'https://api.groq.com/openai/v1';
const GROQ_REQUEST_TIMEOUT_MS = 45_000;

export class GroqUpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly retryAfter?: string,
    public readonly actionUrl?: string,
  ) {
    super(message);
    this.name = 'GroqUpstreamError';
  }
}

function readAscii(buffer: Buffer, start: number, length: number): string {
  return buffer.toString('ascii', start, start + length);
}

interface ParsedWav {
  formatChunk: Buffer;
  audioData: Buffer;
  format: {
    audioFormat: number;
    channels: number;
    sampleRate: number;
    byteRate: number;
    blockAlign: number;
    bitsPerSample: number;
  };
}

function parseWav(buffer: Buffer): ParsedWav {
  if (buffer.length < 44 || readAscii(buffer, 0, 4) !== 'RIFF' || readAscii(buffer, 8, 4) !== 'WAVE') {
    throw new Error('A resposta recebida do Groq não contém um arquivo WAV válido.');
  }

  const declaredRiffSize = buffer.readUInt32LE(4);
  if (declaredRiffSize !== 0xFFFFFFFF && declaredRiffSize + 8 > buffer.length) {
    throw new Error('A resposta WAV do Groq está incompleta.');
  }

  let offset = 12;
  let formatChunk: Buffer | null = null;
  const dataChunks: Buffer[] = [];

  while (offset + 8 <= buffer.length) {
    const chunkId = readAscii(buffer, offset, 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > buffer.length) {
      // Respostas de áudio transmitidas em fluxo podem usar um tamanho
      // provisório (por exemplo, 0xFFFFFFFF) no último bloco `data`.
      // Nesse caso, os bytes restantes são o áudio completo recebido e o
      // cabeçalho será reconstruído com o tamanho real mais adiante.
      const usesStreamingSentinel = chunkSize === 0xFFFFFFFF || chunkSize === 0x7FFFFFFF;
      if (chunkId === 'data' && usesStreamingSentinel && dataStart < buffer.length) {
        dataChunks.push(buffer.subarray(dataStart));
        offset = buffer.length;
        continue;
      }
      throw new Error('A resposta WAV do Groq está incompleta.');
    }

    if (chunkId === 'fmt ') formatChunk = buffer.subarray(dataStart, dataEnd);
    if (chunkId === 'data') dataChunks.push(buffer.subarray(dataStart, dataEnd));
    offset = dataEnd + (chunkSize % 2);
  }

  if (!formatChunk || dataChunks.length === 0) {
    throw new Error('A resposta WAV do Groq não possui os dados de áudio esperados.');
  }

  if (formatChunk.length < 16) {
    throw new Error('O formato do áudio WAV devolvido pelo Groq é inválido.');
  }
  const format = {
    audioFormat: formatChunk.readUInt16LE(0),
    channels: formatChunk.readUInt16LE(2),
    sampleRate: formatChunk.readUInt32LE(4),
    byteRate: formatChunk.readUInt32LE(8),
    blockAlign: formatChunk.readUInt16LE(12),
    bitsPerSample: formatChunk.readUInt16LE(14),
  };
  if (
    format.channels < 1
    || format.channels > 8
    || format.sampleRate < 8_000
    || format.sampleRate > 192_000
    || format.blockAlign < 1
    || format.bitsPerSample < 8
    || format.bitsPerSample > 64
    || format.byteRate !== format.sampleRate * format.blockAlign
    || (format.audioFormat === 1 && format.blockAlign !== format.channels * Math.ceil(format.bitsPerSample / 8))
  ) {
    throw new Error('O formato do áudio WAV devolvido pelo Groq é inválido.');
  }

  const audioData = dataChunks.length === 1 ? dataChunks[0] : Buffer.concat(dataChunks);
  if (audioData.length === 0) {
    throw new Error('O Groq respondeu com um arquivo WAV sem amostras de áudio.');
  }
  if (audioData.length % format.blockAlign !== 0) {
    throw new Error('Os dados do áudio WAV do Groq estão desalinhados.');
  }

  return { formatChunk, audioData, format };
}

function silenceEdge(data: Buffer, channels: number, fromEnd: boolean, core: AudioCore | null): number {
  if (core) return core.silenceEdge(data, channels, fromEnd);
  const frameBytes = channels * 2;
  const frames = data.length / frameBytes;
  for (let silent = 0; silent < frames; silent += 1) {
    const offset = (fromEnd ? frames - 1 - silent : silent) * frameBytes;
    for (let channel = 0; channel < channels; channel += 1) {
      if (Math.abs(data.readInt16LE(offset + channel * 2)) > 160) return silent;
    }
  }
  return frames;
}

function trimInternalPcmSilence(chunk: ParsedWav, trimStart: boolean, trimEnd: boolean, core: AudioCore | null): Buffer {
  const { channels, sampleRate, blockAlign } = chunk.format;
  const data = chunk.audioData;
  const totalFrames = data.length / blockAlign;
  // Preserve the pause between phrases to avoid a sense of clipped words.
  const preserve = Math.max(1, Math.round(sampleRate * 0.055));
  const start = trimStart ? Math.max(0, silenceEdge(data, channels, false, core) - preserve) : 0;
  const audibleEnd = trimEnd ? Math.max(start, totalFrames - silenceEdge(data, channels, true, core)) : totalFrames;
  const end = Math.min(totalFrames, Math.max(start + 1, audibleEnd + preserve));
  return data.subarray(start * blockAlign, end * blockAlign);
}

function crossfadePcm16(left: Buffer, right: Buffer, channels: number, core: AudioCore | null): void {
  if (core) {
    core.crossfade(left, right, channels);
    return;
  }
  const frameBytes = channels * 2;
  const frames = left.length / frameBytes;
  for (let frame = 0; frame < frames; frame += 1) {
    const mix = (frame + 1) / (frames + 1);
    for (let channel = 0; channel < channels; channel += 1) {
      const offset = frame * frameBytes + channel * 2;
      const sample = Math.round(left.readInt16LE(offset) * (1 - mix) + right.readInt16LE(offset) * mix);
      left.writeInt16LE(sample, offset);
    }
  }
}

function pcmWindowRms(data: Buffer, core: AudioCore | null): number {
  if (core) return core.rms(data);
  let squared = 0;
  for (let offset = 0; offset < data.length; offset += 2) {
    const sample = data.readInt16LE(offset);
    squared += sample * sample;
  }
  return data.length ? Math.sqrt(squared / (data.length / 2)) : 0;
}

function applyPcm16Gain(data: Buffer, gain: number): void {
  for (let offset = 0; offset < data.length; offset += 2) {
    const sample = Math.round(data.readInt16LE(offset) * gain);
    data.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), offset);
  }
}

function overlapFor(written: number, next: number, overlap: number): number {
  return written >= overlap * 2 && next >= overlap * 2 ? overlap : 0;
}

function writePcmChunks(chunks: Buffer[], output: Buffer, format: ParsedWav['format'], overlapBytes: number, core: AudioCore | null): void {
  const { blockAlign, channels, sampleRate } = format;
  const windowBytes = Math.max(1, Math.round(sampleRate * 0.09)) * blockAlign;
  const matchMinimumBytes = Math.round(sampleRate * 0.12) * blockAlign;
  // Only the current seam needs a copy while writing into the final WAV.
  const seam = Buffer.alloc(overlapBytes);
  let written = 0;
  let previousLevel = 0;
  for (const source of chunks) {
    const match = source.length >= matchMinimumBytes;
    const nextLevel = match && previousLevel > 80 ? pcmWindowRms(source.subarray(0, windowBytes), core) : 0;
    const gain = nextLevel > 80 ? Math.min(1.14, Math.max(0.88, previousLevel / nextLevel)) : 1;
    const overlap = overlapFor(written, source.length, overlapBytes);
    const start = written - overlap;
    if (overlap) output.copy(seam, 0, start, written);
    const destination = output.subarray(start, start + source.length);
    const adjustGain = Math.abs(gain - 1) >= 0.01;
    if (adjustGain && core) {
      previousLevel = core.gainInto(source, destination, gain, match ? windowBytes : 0);
    } else {
      source.copy(destination);
      if (adjustGain) applyPcm16Gain(destination, gain);
      previousLevel = match ? pcmWindowRms(destination.subarray(-windowBytes), core) : 0;
    }
    if (overlap) {
      crossfadePcm16(seam, destination.subarray(0, overlap), channels, core);
      seam.copy(destination);
    }
    written = start + source.length;
  }
}

/** Combina os trechos WAV devolvidos pelo Groq em um único RIFF válido. */
export function mergeWavBuffers(wavBuffers: Buffer[], core: AudioCore | null = null): Buffer {
  if (wavBuffers.length === 0) throw new Error('Nenhum trecho de áudio foi recebido do Groq.');

  const parsed = wavBuffers.map(parseWav);
  const referenceFormat = parsed[0].formatChunk;
  if (parsed.some(({ formatChunk }) => !formatChunk.equals(referenceFormat))) {
    throw new Error('Os trechos de áudio do Groq usam formatos incompatíveis.');
  }

  const format = parsed[0].format;
  const stitch = parsed.length > 1 && format.audioFormat === 1
    && format.bitsPerSample === 16 && format.blockAlign === format.channels * 2;
  const overlap = stitch ? Math.max(1, Math.round(format.sampleRate * 0.01)) * format.blockAlign : 0;
  const chunks = parsed.map((chunk, index) => stitch
    ? trimInternalPcmSilence(chunk, index > 0, index < parsed.length - 1, core)
    : chunk.audioData);
  const dataLength = chunks.reduce((written, chunk) => (
    written + chunk.length - overlapFor(written, chunk.length, overlap)
  ), 0);
  const paddedFormatLength = referenceFormat.length + (referenceFormat.length % 2);
  const paddedDataLength = dataLength + (dataLength % 2);
  const output = Buffer.alloc(12 + 8 + paddedFormatLength + 8 + paddedDataLength);

  output.write('RIFF', 0, 'ascii');
  output.writeUInt32LE(output.length - 8, 4);
  output.write('WAVE', 8, 'ascii');
  output.write('fmt ', 12, 'ascii');
  output.writeUInt32LE(referenceFormat.length, 16);
  referenceFormat.copy(output, 20);

  const dataHeaderOffset = 20 + paddedFormatLength;
  output.write('data', dataHeaderOffset, 'ascii');
  output.writeUInt32LE(dataLength, dataHeaderOffset + 4);
  const data = output.subarray(dataHeaderOffset + 8, dataHeaderOffset + 8 + dataLength);
  if (stitch) {
    writePcmChunks(chunks, data, format, overlap, core);
  } else {
    let offset = 0;
    for (const chunk of chunks) offset += chunk.copy(data, offset);
  }
  return output;
}

async function requestWithTimeout<T>(
  url: string,
  init: RequestInit,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const callerSignal = init.signal;
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), GROQ_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return await consume(response);
  } catch (error) {
    if (error instanceof GroqUpstreamError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new GroqUpstreamError('O Groq demorou demais para responder. Tente novamente.', 504, 'groq_timeout');
    }
    throw new GroqUpstreamError('Não foi possível conectar ao Groq. Verifique sua conexão e tente novamente.', 502, 'groq_unreachable');
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

async function extractUpstreamMessage(response: Response): Promise<string> {
  const raw = await response.text();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    return parsed?.error?.message || parsed?.message || '';
  } catch {
    return raw.slice(0, 300);
  }
}

export interface FriendlyGroqError {
  message: string;
  code: string;
  actionUrl?: string;
}

export function classifyGroqError(status: number, detail: string, modelId?: string): FriendlyGroqError {
  if (/requires terms acceptance|accept the terms|terms acceptance/i.test(detail)) {
    return {
      message: 'Este modelo exige que o administrador da organização aceite os termos no Groq. Clique em "Aceitar termos deste modelo" no painel e tente novamente.',
      code: 'groq_terms_required',
      actionUrl: modelId ? getGroqModelTermsUrl(modelId) : 'https://console.groq.com/playground',
    };
  }
  if (/blocked at the organization level/i.test(detail)) {
    return {
      message: 'Este modelo está bloqueado nas permissões da organização Groq. Peça ao proprietário da organização para liberá-lo.',
      code: 'groq_model_blocked_org',
      actionUrl: 'https://console.groq.com/settings/limits',
    };
  }
  if (/blocked at the project level/i.test(detail)) {
    return {
      message: 'Este modelo está bloqueado nas permissões do projeto Groq. Peça ao administrador do projeto para liberá-lo.',
      code: 'groq_model_blocked_project',
      actionUrl: 'https://console.groq.com/settings/project/limits',
    };
  }
  if (status === 400 || status === 422) {
    return { message: detail || 'O Groq recusou os parâmetros de voz enviados.', code: 'groq_invalid_request' };
  }
  if (status === 401) return { message: 'A chave da API do Groq é inválida ou foi revogada.', code: 'groq_invalid_api_key' };
  if (status === 403) return { message: 'Esta chave não tem acesso ao modelo de voz selecionado no Groq.', code: 'groq_model_forbidden' };
  if (status === 404) return { message: 'O modelo de voz selecionado não está disponível no Groq.', code: 'groq_model_not_found' };
  if (status === 429) return { message: 'O limite de uso do Groq foi atingido. Aguarde o período indicado e tente novamente.', code: 'groq_rate_limit' };
  if (status >= 500) return { message: 'O serviço de voz do Groq está temporariamente indisponível.', code: 'groq_upstream_unavailable' };
  return { message: detail || `O Groq recusou a solicitação com o código ${status}.`, code: 'groq_api_error' };
}

async function assertSuccessfulResponse(response: Response, modelId?: string): Promise<void> {
  if (response.ok) return;
  const detail = await extractUpstreamMessage(response);
  const friendlyError = classifyGroqError(response.status, detail, modelId);
  throw new GroqUpstreamError(
    friendlyError.message,
    response.status,
    friendlyError.code,
    response.headers.get('retry-after') || undefined,
    friendlyError.actionUrl,
  );
}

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

export async function validateGroqAccess(apiKey: string, signal?: AbortSignal): Promise<string[]> {
  const payload = await requestWithTimeout(`${GROQ_API_BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  }, async (response) => {
    await assertSuccessfulResponse(response);
    try {
      return await response.json() as { data?: Array<{ id?: string }> };
    } catch {
      throw new GroqUpstreamError('O Groq devolveu uma lista de modelos inválida.', 502, 'groq_invalid_models_response');
    }
  });
  return Array.isArray(payload.data)
    ? payload.data.map((model) => model.id).filter((id): id is string => Boolean(id))
    : [];
}
