import type { AudioCore } from '../src/utils/audioCore';
import { getNodeAudioCore } from './nodeAudioCore';

// Wire layout of Wave in audio-core/src/wav.rs. Only the fixed-size headers
// cross this boundary. The existing PCM methods stream samples separately.
const enum Field {
  FileLength, Cursor, FormatStart, FormatLength, DataStart, ChunkLength,
  AudioLength, DataCount, Channels, Rate, Align, Leading, Trailing, Written,
  Start, End, Overlap, Window, OutputLength, DataOffset, Count,
}
const enum Op { Begin, Chunk, Format, Plan, Header, Gain }
const errors = [
  '',
  'A resposta recebida do Groq não contém um arquivo WAV válido.',
  'A resposta WAV do Groq está incompleta.',
  'A resposta WAV do Groq não possui os dados de áudio esperados.',
  'O formato do áudio WAV devolvido pelo Groq é inválido.',
  'O Groq respondeu com um arquivo WAV sem amostras de áudio.',
  'Os dados do áudio WAV do Groq estão desalinhados.',
  'O áudio excede o limite de tamanho de um arquivo WAV.',
];
const empty = new Uint8Array();

function step(core: AudioCore, state: Uint32Array, op: Op, bytes: Uint8Array = empty) {
  const status = core.wavStep(state, bytes, op);
  if (status) throw new Error(errors[status] ?? 'Falha interna ao processar o WAV.');
}

function readWave(core: AudioCore, file: Buffer) {
  if (file.length > 0xffff_ffff) throw new RangeError(errors[7]);
  const state = new Uint32Array(Field.Count);
  state[Field.FileLength] = file.length;
  // A second pass is only necessary for fragmented audio. This avoids keeping
  // a Buffer object per chunk when the provider sends many tiny data blocks.
  function scan(destination?: Buffer) {
    step(core, state, Op.Begin, file.subarray(0, 12));
    let first = 0;
    while (state[Field.Cursor] + 8 <= file.length) {
      const offset = state[Field.Cursor];
      step(core, state, Op.Chunk, file.subarray(offset, offset + 8));
      const start = state[Field.DataStart];
      if (start) {
        const length = state[Field.ChunkLength];
        if (destination) file.copy(destination, state[Field.AudioLength] - length, start, start + length);
        else first = start;
      }
    }
    return first;
  }
  const first = scan();
  const start = state[Field.FormatStart];
  const format = file.subarray(start, start + state[Field.FormatLength]);
  step(core, state, Op.Format, format.subarray(0, 16));
  if (state[Field.DataCount] === 1) {
    return { state, format, audio: file.subarray(first, first + state[Field.AudioLength]) };
  }
  const audio = Buffer.alloc(state[Field.AudioLength]);
  scan(audio);
  step(core, state, Op.Format, format.subarray(0, 16));
  return { state, format, audio };
}

/** Combina os trechos WAV devolvidos pelo Groq em um único RIFF válido. */
export function mergeWavBuffers(wavBuffers: Buffer[], core: AudioCore | null = null): Buffer {
  if (!wavBuffers.length) throw new Error('Nenhum trecho de áudio foi recebido do Groq.');
  const engine = core ?? getNodeAudioCore();
  if (!engine) throw new Error('O núcleo WebAssembly de áudio não está disponível no servidor.');
  const waves = wavBuffers.map(file => readWave(engine, file));
  const format = waves[0].format;
  if (waves.some(wave => !format.equals(wave.format))) {
    throw new Error('Os trechos de áudio do Groq usam formatos incompatíveis.');
  }

  let written = 0;
  let maxOverlap = 0;
  for (const [index, wave] of waves.entries()) {
    const { state, audio } = wave;
    const channels = state[Field.Channels];
    if (channels && index > 0) state[Field.Leading] = engine.silenceEdge(audio, channels, false);
    if (channels && index < waves.length - 1) state[Field.Trailing] = engine.silenceEdge(audio, channels, true);
    state[Field.Written] = written;
    step(engine, state, Op.Plan);
    wave.audio = audio.subarray(state[Field.Start], state[Field.End]);
    written = state[Field.Written];
    maxOverlap = Math.max(maxOverlap, state[Field.Overlap]);
  }

  const last = waves[waves.length - 1].state;
  const header = Buffer.alloc(28);
  step(engine, last, Op.Header, header);
  const output = Buffer.alloc(last[Field.OutputLength]);
  const offset = last[Field.DataOffset];
  header.copy(output, 0, 0, 20);
  format.copy(output, 20);
  header.copy(output, offset - 8, 20);
  const seam = Buffer.alloc(maxOverlap);
  const levels = new Uint32Array(Field.Count);
  const rms = new Float64Array(levels.buffer);
  let previous = 0;
  for (const { state, audio } of waves) {
    const end = offset + state[Field.Written];
    const destination = output.subarray(end - audio.length, end);
    const overlap = state[Field.Overlap];
    if (overlap) destination.copy(seam, 0, 0, overlap);
    const window = waves.length > 1 ? state[Field.Window] : 0;
    let gain = 1;
    if (window && previous) {
      rms[0] = previous;
      rms[1] = engine.rms(audio.subarray(0, window));
      step(engine, levels, Op.Gain);
      gain = rms[0];
    }
    if (gain === 1) {
      audio.copy(destination);
      previous = window ? engine.rms(destination.subarray(-window)) : 0;
    } else {
      previous = engine.gainInto(audio, destination, gain, window);
    }
    if (overlap) {
      const left = seam.subarray(0, overlap);
      engine.crossfade(left, destination.subarray(0, overlap), state[Field.Channels]);
      left.copy(destination);
    }
  }
  return output;
}
