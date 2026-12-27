interface AudioCoreExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  scratch_base(): number;
  studio_words(base: number, len: number): number;
  studio_delta(left: number, first: number, last: number, right: number, length: number): number;
  studio_recording(base: number, len: number, pitch: number, rate: number): number;
  transcript_page(base: number, length: number, index: number, rate: number, last: number): number;
  text_scan(base: number, units: number, limit: number, operation: number): number;
  synth_block(out: number, capacity: number, frames: number, count: number, index: number, period: number, hz: number): number;
  synth_pulse(params: number, output: number, length: number): void;
  speech_context(input: number, length: number): number;
  speech_segments(input: number, length: number, limit: number, output: number, capacity: number): number;
  wav_pcm_header(output: number, frames: number, channels: number, rate: number): number;
  wav_step(state: number, bytes: number, len: number, op: number): number;
  encode_pcm16(input: number, output: number, frames: number, channels: number, clip: number): void;
  pcm_silence_edge(input: number, frames: number, channels: number, fromEnd: number): number;
  pcm_squared_sum(input: number, samples: number): number;
  pcm_gain_tail_squared_sum(input: number, samples: number, gain: number, tailSamples: number): number;
  wav_join(input: number, overlap: number, head: number, channels: number, previous: number): number;
  speech_clock(input: number, length: number, rate: number, partial: number): number;
  speech_schedule(input: number, length: number, rate: number, chunks: number, count: number): number;
  speech_plan(input: number, spans: number, motion: number, length: number, rate: number, conversation: number): number;
  mic_energy(samples: number, length: number): number;
  analyse_block(state: number, length: number, bins: number, now: number, previous: number): number;
  phoneme_timing(input: number, codes: number, durations: number, length: number, totalMs: number): number;
}

const BLOCK_BYTES = 128 * 1024;
const SILENCE_PROBE_BYTES = 8 * 1024;
const PAGE_BYTES = 65_536;

export function decodeAudioCore(base64: string): Uint8Array<ArrayBuffer> {
  // Chrome recente decodifica no motor, sem criar uma string binária adicional.
  const typed = Uint8Array as typeof Uint8Array & { fromBase64?: (data: string) => Uint8Array<ArrayBuffer> };
  if (typed.fromBase64) return typed.fromBase64(base64);
  const decoded = atob(base64);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes;
}

export class AudioCore {
  private readonly engine: AudioCoreExports;
  private readonly base: number;
  private textDecoder?: TextDecoder;
  private readonly kernelViews: Float64Array[] = [];
  private meter?: { input: Uint8Array; mic: Float64Array; frame: Float64Array };

  constructor(readonly module: WebAssembly.Module) {
    this.engine = new WebAssembly.Instance(module).exports as AudioCoreExports;
    this.base = this.engine.scratch_base();
  }

  private scratch(bytes: number): ArrayBuffer {
    const memory = this.engine.memory;
    const extra = this.base + bytes - memory.buffer.byteLength;
    if (extra > 0) memory.grow(Math.ceil(extra / PAGE_BYTES));
    return memory.buffer as ArrayBuffer;
  }

  // O bloco compartilhado só existe durante a chamada síncrona. Crescer a memória
  // invalida visões anteriores. Uma ABI antiga preserva a implementação local.
  runKernel(name: 'face' | 'avatar' | 'voice', data: Float64Array): boolean {
    const kernel = this.engine[name];
    if (typeof kernel !== 'function' || !data.length || data.length > 4096) return false;
    const memory = this.optionalMemory(data.byteLength);
    if (!memory) return false;
    // Os tamanhos são fixos por operação. Recrie a vista após memory.grow.
    let view = this.kernelViews[data.length];
    if (view?.buffer !== memory) {
      view = this.kernelViews[data.length] = new Float64Array(memory, this.base, data.length);
    }
    view.set(data);
    if (kernel(this.base, data.length) !== 1) return false;
    data.set(view);
    return true;
  }

  wavStep(state: Uint32Array, bytes: Uint8Array, op: number, output?: Uint8Array): number {
    if (state.length !== 20 || bytes.length > PAGE_BYTES) throw new RangeError('Estado de WAV inválido.');
    const memory = this.scratch(state.byteLength + bytes.length);
    const shared = new Uint32Array(memory, this.base, state.length);
    const data = new Uint8Array(memory, this.base + state.byteLength, bytes.length);
    shared.set(state);
    data.set(bytes);
    const status = this.engine.wav_step(this.base, data.byteOffset, data.length, op);
    state.set(shared);
    if (op === 4) bytes.set(data);
    // Gather puts the packed byte count in Wave.end.
    if (!status && op === 7) output?.set(data.subarray(0, state[15]));
    return status;
  }

  synthBlock(block: Float32Array, frames: number, count: number, index: number, period: number, hz: number) {
    if (!block.length || block.length > 131_072 || ![frames, count, index].every(n => n === (n >>> 0))) {
      throw new RangeError('Bloco de voz inválido.');
    }
    const memory = this.scratch(block.byteLength);
    const packed = this.engine.synth_block(this.base, block.length, frames, count, index, period, hz);
    const written = packed & 0x3ffff;
    if (!written || written > block.length) throw new RangeError('Duração de pulso inválida.');
    block.set(new Float32Array(memory, this.base, written));
    return { index: index + (packed >>> 18), written };
  }

  synthPulse(output: Float32Array, params: Float64Array): void {
    if (params.length !== 8 || !output.length || output.length > 131_072) throw new RangeError('Pulso inválido.');
    const memory = this.scratch(params.byteLength + output.byteLength);
    new Float64Array(memory, this.base, 8).set(params);
    this.engine.synth_pulse(this.base, this.base + 64, output.length);
    output.set(new Float32Array(memory, this.base + 64, output.length));
  }

  private optionalMemory(bytes: number) {
    try {
      return this.scratch(bytes);
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  }

  // Os dados emprestados ao Rust só existem durante a chamada síncrona.
  // As palavras e os parâmetros que voltam ao React não retêm a arena.
  private studioInput(text: string, extraBytes: number) {
    const memory = this.optionalMemory(Math.max(40, Math.ceil(text.length / 2) * 4 + extraBytes));
    if (!memory) return null;
    const input = new Uint16Array(memory, this.base, text.length);
    for (let i = 0; i < text.length; i++) input[i] = text.charCodeAt(i);
    return memory;
  }

  // charCodeAt devolve NaN nas bordas. A ABI inteira converte esse valor em zero.
  studioDelta(text: string, start: number, length: number) {
    return this.engine.studio_delta?.(text.charCodeAt(start - 1), text.charCodeAt(start),
      text.charCodeAt(start + length - 1), text.charCodeAt(start + length), length);
  }

  studioWords(text: string) {
    if (!text.length || text.length > 65535 || !this.engine.studio_words) return null;
    const capacity = Math.ceil(text.length / 2);
    const memory = this.studioInput(text, capacity * 4);
    if (!memory) return null;
    const count = this.engine.studio_words(this.base, text.length);
    if (count < 0 || count > capacity) return null;
    const spans = new Uint32Array(memory, this.base + capacity * 4, count);
    const words = new Array<string>(count);
    for (let i = 0; i < count; i++) words[i] = text.slice(spans[i] & 65535, spans[i] >>> 16);
    return words;
  }

  recording(text: string, pitch: number, rate: number) {
    if (text.length > 131072 || !this.engine.studio_recording) return null;
    const memory = this.studioInput(text, 0);
    if (!memory || !this.engine.studio_recording(this.base, text.length, pitch, rate)) return null;
    const [frames, syllables, duration, period, baseHz] = new Float64Array(memory, this.base, 5);
    return { frames, syllables, duration, period, baseHz };
  }

  transcriptPage(text: string, index: number, rate: number, last: boolean) {
    if (!text.length || text.length > 8192 || typeof this.engine.transcript_page !== 'function') return null;
    const memory = this.optionalMemory(8 + text.length * 2 + BLOCK_BYTES);
    if (!memory) return null;
    const data = new Uint16Array(memory, this.base + 8, text.length);
    for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i);
    const size = this.engine.transcript_page(this.base, text.length, index, rate, +last);
    if (!size || size > BLOCK_BYTES + 1) return null;
    const [consumed, next] = new Uint32Array(memory, this.base, 2);
    // Blob captura o conteúdo antes da próxima reutilização da memória linear.
    const blob = new Blob([new Uint8Array(memory, data.byteOffset + data.byteLength, size - 1)]);
    return { consumed, next, blob };
  }

  scanText(text: string, limit: number, mode: 'prefix' | 'links' | 'pauses' | 'inline' = 'prefix') {
    const size = text.length, scan = this.engine.text_scan;
    if (!size || size > 131_072 || typeof scan !== 'function') return null;
    const memory = this.optionalMemory(8 + Math.ceil(size / 2) * 4 + (mode === 'links' ? size * 4 : 0));
    if (!memory) return null;
    const data = new Uint16Array(memory, this.base + 8, size);
    for (let i = 0; i < size; i++) data[i] = text.charCodeAt(i);
    if (scan(this.base, size, limit, mode === 'links' ? 1 : mode === 'pauses' ? 2 : mode === 'inline' ? 3 : 0) !== 1) return null;
    const [end, count] = new Uint32Array(memory, this.base, 2);
    if (mode === 'prefix') return { text: text.slice(0, end), count };
    if (end > size * (mode === 'links' ? 2 : 1)) return null;
    const output = mode === 'links'
      ? new Uint16Array(memory, this.base + 8 + Math.ceil(size / 2) * 4, end)
      : data.subarray(0, end);
    if (typeof TextDecoder !== 'undefined') {
      this.textDecoder ??= new TextDecoder('utf-16le', { ignoreBOM: true });
      const decoded = this.textDecoder.decode(output);
      if (!decoded.includes('\uFFFD')) return { text: decoded, count };
    }
    // O decodificador troca substitutos isolados. Preserve a entrada literal.
    // Não passe uma fala inteira como argumentos na pilha do navegador.
    let result = '';
    for (let i = 0; i < end; i += 4096)
      result += String.fromCharCode(...output.subarray(i, Math.min(end, i + 4096)));
    return { text: result, count };
  }

  speechContext(text: string): number | null {
    if (text.length > 32_768) return null;
    const memory = this.optionalMemory(text.length);
    if (!memory) return null;
    const dest = new Uint8Array(memory, this.base, text.length);
    // Os padrões usam limites ASCII. Um marcador de separador é suficiente
    // para cada unidade restante após normalizar o português.
    for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      dest[i] = unit < 128 ? unit : 127;
    }
    return this.engine.speech_context(this.base, text.length);
  }

  segments(text: string, limit: number): Uint32Array | null {
    if (text.length > 32_768 || !Number.isInteger(limit) || limit < 2) return null;
    const capacity = Math.min(text.length, Math.ceil(text.length / limit) * 4 + 1);
    const offset = this.base + Math.ceil(text.length / 2) * 4;
    const memory = this.optionalMemory(offset - this.base + capacity * 4);
    if (!memory) return null;
    const input = new Uint16Array(memory, this.base, text.length);
    for (let i = 0; i < text.length; i++) input[i] = text.charCodeAt(i);
    const count = this.engine.speech_segments(this.base, text.length, limit, offset, capacity);
    return count ? new Uint32Array(memory, offset, count).slice() : null;
  }

  micEnergy(samples: Uint8Array): number {
    new Uint8Array(this.scratch(samples.length), this.base, samples.length).set(samples);
    return this.engine.mic_energy(this.base, samples.length) >>> 0;
  }

  // O cabeçalho ocupa 48 bytes. As visões só descrevem o layout da arena.
  // O estado pertence ao chamador e é copiado de volta antes do próximo uso.
  analyseBlock(samples: Uint8Array, bins: Uint8Array | null, state: Float64Array, now: number, previous = 0) {
    const width = bins?.length ?? 0;
    if (samples.length > 32768 || width > 32768 || (bins && !width) ||
        state.length !== (bins ? 6 : 4) || !this.engine.analyse_block) return -1;
    const size = samples.length + width;
    let meter = this.meter;
    // memory.grow desanexa as visões antigas, inclusive em uma chamada de texto.
    if (!meter || !meter.frame.length || meter.input.length < size) {
      const memory = this.optionalMemory(48 + size);
      if (!memory) return -1;
      meter = this.meter = {
        input: new Uint8Array(memory, this.base + 48),
        mic: new Float64Array(memory, this.base, 4),
        frame: new Float64Array(memory, this.base, 6),
      };
    }
    const header = bins ? meter.frame : meter.mic;
    header.set(state);
    meter.input.set(samples);
    if (bins) meter.input.set(bins, samples.length);
    const result = this.engine.analyse_block(this.base, samples.length, width, now, previous);
    if (result >= 0) state.set(header);
    return result;
  }

  speechClock(text: string, rate: number) {
    if (!text.length || !Number.isFinite(rate) || typeof this.engine.speech_clock !== 'function') return null;
    // Acima do limite do plano, um prefixo costuma bastar para confirmar o
    // teto do prazo. Não retenha índices extras de roteiros muito grandes.
    const partial = text.length > 16_384;
    const length = partial ? 2048 : text.length;
    const memory = this.optionalMemory(length * 2);
    if (!memory) return null;
    const input = new Uint16Array(memory, this.base, length);
    for (let i = 0; i < length; i++) input[i] = text.charCodeAt(i);
    const timeout = this.engine.speech_clock(this.base, length, rate, +partial);
    return { timeout: timeout || null, offsets: partial ? undefined : input.slice() };
  }

  speechPlan(text: string, rate: number, conversation: boolean,
    chunks?: readonly { start: number; text: string }[]) {
    const length = text.length;
    if (!length || length > 16_384 || !Number.isFinite(rate) || rate <= 0) return null;
    if (typeof this.engine.speech_plan !== 'function') return null;
    // O navegador pode remover URLs ou emojis antes de dividir os trechos.
    // Só associe tempos nativos quando os intervalos ainda coincidem.
    const timed = chunks && typeof this.engine.speech_clock === 'function';
    const parts = timed && conversation && typeof this.engine.speech_schedule === 'function'
      && chunks.length <= length && chunks.every(c => text.startsWith(c.text, c.start)) ? chunks : [];
    const spanBytes = Math.ceil(length / 2) * 4;
    const inputAt = this.base + parts.length * 8;
    const motion = inputAt + spanBytes;
    const spans = motion + length * 4;
    const memory = this.optionalMemory(spans + spanBytes - this.base);
    if (!memory) return null;
    const input = new Uint16Array(memory, inputAt, length);
    for (let i = 0; i < length; i++) input[i] = text.charCodeAt(i);
    const count = this.engine.speech_plan(inputAt, spans, motion, length, rate, Number(conversation));
    if (count < 0 || count > spanBytes / 4) return null;
    let timeout = 0;
    if (parts.length) {
      const durations = new Float64Array(memory, this.base, parts.length);
      for (let i = 0; i < parts.length; i++) {
        const { start, text } = parts[i];
        durations[i] = start | ((start + text.length) << 16);
      }
      timeout = this.engine.speech_schedule(inputAt, length, rate, this.base, parts.length);
      if (timeout < 0) return null;
    } else if (timed) {
      timeout = this.engine.speech_clock(inputAt, length, rate, 0);
    }
    // O plano e o índice inverso compartilham uma única cópia. O microfone e
    // o medidor podem reutilizar ou crescer a arena entre eventos de fala.
    const first = timed ? this.base : motion;
    const data = memory.slice(first, spans + count * 4);
    return {
      motion: new Uint32Array(data, motion - first, length),
      spans: new Uint32Array(data, spans - first, count),
      offsets: timed ? new Uint16Array(data, inputAt - first, length) : undefined,
      durations: parts.length ? new Float64Array(data, 0, parts.length) : undefined,
      timeout: timeout || null,
    };
  }

  phonemeTiming(word: string, totalMs: number): { codes: Uint8Array; durations: Uint32Array } {
    const codesOffset = this.base + word.length * 2;
    const durationsOffset = this.base + Math.ceil(word.length * 3 / 4) * 4;
    const memory = this.scratch(durationsOffset - this.base + word.length * 4);
    const input = new Uint16Array(memory, this.base, word.length);
    for (let index = 0; index < word.length; index += 1) input[index] = word.charCodeAt(index);
    const count = this.engine.phoneme_timing(this.base, codesOffset, durationsOffset, word.length, totalMs);
    // Both views are consumed before the next call that can reuse scratch memory.
    return {
      codes: new Uint8Array(memory, codesOffset, count),
      durations: new Uint32Array(memory, durationsOffset, count),
    };
  }

  wavBlob(channels: readonly Float32Array[], rate: number): Blob | null {
    if (!this.engine.wav_pcm_header || !channels.length || rate !== (rate >>> 0)) return null;
    const frames = channels[0].length;
    const memory = this.optionalMemory(Math.max(44, Math.min(frames * channels.length, BLOCK_BYTES / 4) * 6));
    if (!memory || frames > 0xffffffff ||
        !this.engine.wav_pcm_header(this.base, frames, channels.length, rate)) return null;
    const parts = [new Blob([new Uint8Array(memory, this.base, 44)])];
    this.encodePcm16(channels, parts, true);
    return new Blob(parts, { type: 'audio/wav' });
  }

  encodePcm16(channels: readonly Float32Array[], output: Uint8Array | Blob[], clip: boolean): void {
    const frames = channels[0]?.length;
    const framesPerBlock = Math.floor(BLOCK_BYTES / (channels.length * 4));
    if (!channels.length || !framesPerBlock || channels.some(data => data.length !== frames)
      || (!Array.isArray(output) && output.length < frames * channels.length * 2)) throw new RangeError('Bloco PCM16 inválido.');
    const capacity = Math.min(frames, framesPerBlock) * channels.length;
    const memory = this.scratch(capacity * 6);
    const input = new Float32Array(memory, this.base, capacity);
    const pcm = this.base + capacity * 4;
    const bytes = new Uint8Array(memory, pcm, capacity * 2);
    for (let start = 0; start < frames; start += framesPerBlock) {
      const count = Math.min(framesPerBlock, frames - start);
      for (let channel = 0; channel < channels.length; channel++) {
        input.set(channels[channel].subarray(start, start + count), channel * count);
      }
      this.engine.encode_pcm16(this.base, pcm, count, channels.length, Number(clip));
      // Blob captura só o bloco concluído antes da reutilização da memória.
      const part = count === framesPerBlock ? bytes : bytes.subarray(0, count * channels.length * 2);
      if (Array.isArray(output)) output.push(new Blob([part]));
      else output.set(part, start * channels.length * 2);
    }
  }

  silenceEdge(data: Uint8Array, channels: number, fromEnd: boolean): number {
    const frameBytes = channels * 2;
    const frames = data.byteLength / frameBytes;
    const framesPerBlock = Math.floor(BLOCK_BYTES / frameBytes);
    for (let visited = 0; visited < frames;) {
      const probeFrames = visited === 0 ? Math.max(1, Math.floor(SILENCE_PROBE_BYTES / frameBytes)) : framesPerBlock;
      const count = Math.min(probeFrames, frames - visited);
      const start = (fromEnd ? frames - visited - count : visited) * frameBytes;
      const memory = this.scratch(count * frameBytes);
      new Uint8Array(memory, this.base, count * frameBytes).set(data.subarray(start, start + count * frameBytes));
      const silent = this.engine.pcm_silence_edge(this.base, count, channels, Number(fromEnd));
      visited += silent;
      if (silent < count) return visited;
    }
    return frames;
  }

  rms(data: Uint8Array): number {
    if (data.byteLength === 0) return 0;
    const memory = this.scratch(data.byteLength);
    new Uint8Array(memory, this.base, data.byteLength).set(data);
    const samples = data.byteLength / 2;
    return Math.sqrt(this.engine.pcm_squared_sum(this.base, samples) / samples);
  }

  gainInto(source: Uint8Array, destination: Uint8Array, gain: number, tailBytes: number): number {
    if (!Number.isFinite(gain) || source.length % 2 || destination.length < source.length
      || !Number.isInteger(tailBytes) || tailBytes < 0 || tailBytes > source.length || tailBytes % 2) {
      throw new RangeError('Ganho ou janela PCM16 inválidos.');
    }
    const memory = this.scratch(Math.min(BLOCK_BYTES, source.byteLength));
    const tailStart = source.byteLength - tailBytes;
    let squared = 0;
    for (let start = 0; start < source.byteLength; start += BLOCK_BYTES) {
      const block = source.subarray(start, start + BLOCK_BYTES);
      const samples = new Uint8Array(memory, this.base, block.byteLength);
      samples.set(block);
      const tailLength = Math.max(0, start + block.byteLength - Math.max(start, tailStart));
      squared += this.engine.pcm_gain_tail_squared_sum(this.base, block.byteLength / 2, gain, tailLength / 2);
      destination.set(samples, start);
    }
    return tailBytes > 0 ? Math.sqrt(squared / (tailBytes / 2)) : 0;
  }

  crossfade(left: Uint8Array, right: Uint8Array, channels: number, previous = 0): number {
    const bytes = left.length + right.length;
    if ((left.length | right.length) & 1) throw new RangeError('PCM16 desalinhado.');
    const data = new Uint8Array(this.scratch(bytes), this.base, bytes);
    data.set(left);
    data.set(right, left.length);
    const gain = this.engine.wav_join(this.base, left.length / 2, right.length / 2, channels, previous);
    if (!gain) throw new RangeError('Emenda de áudio inválida.');
    left.set(data.subarray(0, left.length));
    return gain;
  }
}

export function encodePcm16Js(channels: readonly Float32Array[], output: Uint8Array, clip: boolean): void {
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const frames = channels[0].length;
  let offset = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    for (const data of channels) {
      const value = clip ? Math.max(-1, Math.min(1, data[frame])) : data[frame];
      view.setInt16(offset, value * (value < 0 ? 32768 : 32767), true);
      offset += 2;
    }
  }
}
