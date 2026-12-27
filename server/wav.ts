import type { AudioCore } from '../src/utils/audioCore';
import { getNodeAudioCore } from './nodeAudioCore';

// Wire layout of Wave in audio-core/src/wav.rs.
const enum Field {
  FileLength, Cursor, FormatStart, FormatLength, DataStart, ChunkLength,
  AudioLength, DataCount, Channels, Rate, Align, Leading, Trailing, Written,
  Start, End, Overlap, Window, OutputLength, DataOffset, Count,
}
const enum Op { Format = 2, Plan, Header, Scan = 6, Gather }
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

function step(core: AudioCore, state: Uint32Array, op: Op, bytes: Uint8Array = empty, output?: Buffer) {
  const status = core.wavStep(state, bytes, op, output);
  if (status) throw new Error(errors[status] ?? 'Falha interna ao processar o WAV.');
}

function readWave(core: AudioCore, file: Buffer) {
  if (file.length > 0xffff_ffff) throw new RangeError(errors[7]);
  // A regular WAV takes one small probe. Only fragmented audio needs a
  // second pass, with 64 KiB windows instead of one call per RIFF chunk.
  function scan(destination?: Buffer) {
    const state = new Uint32Array(Field.Count);
    state[Field.FileLength] = file.length;
    let written = 0;
    do {
      const offset = state[Field.Cursor];
      const size = !destination && !offset ? 64 : 65_536;
      step(core, state, destination ? Op.Gather : Op.Scan, file.subarray(offset, offset + size), destination?.subarray(written));
      written += state[Field.End];
    } while (state[Field.Cursor] + 8 <= file.length || (destination && state[Field.ChunkLength]));
    return state;
  }
  const state = scan();
  const first = state[Field.Start];
  const start = state[Field.FormatStart];
  const format = file.subarray(start, start + state[Field.FormatLength]);
  step(core, state, Op.Format, format.subarray(0, 16));
  if (state[Field.DataCount] === 1) {
    return { state, format, audio: file.subarray(first, first + state[Field.AudioLength]) };
  }
  const audio = Buffer.alloc(state[Field.AudioLength]);
  scan(audio);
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
  for (const [index, wave] of waves.entries()) {
    const { state, audio } = wave;
    const channels = state[Field.Channels];
    if (channels && index > 0) state[Field.Leading] = engine.silenceEdge(audio, channels, false);
    if (channels && index < waves.length - 1) state[Field.Trailing] = engine.silenceEdge(audio, channels, true);
    state[Field.Written] = written;
    step(engine, state, Op.Plan);
    wave.audio = audio.subarray(state[Field.Start], state[Field.End]);
    written = state[Field.Written];
  }

  const last = waves[waves.length - 1].state;
  const header = Buffer.alloc(28);
  step(engine, last, Op.Header, header);
  const output = Buffer.alloc(last[Field.OutputLength]);
  const offset = last[Field.DataOffset];
  header.copy(output, 0, 0, 20);
  format.copy(output, 20);
  header.copy(output, offset - 8, 20);
  let previous = 0;
  for (const { state, audio } of waves) {
    const end = offset + state[Field.Written];
    const start = end - audio.length;
    const overlap = state[Field.Overlap];
    const window = waves.length > 1 ? state[Field.Window] : 0;
    const head = window && previous ? window : overlap;
    const gain = head ? engine.crossfade(output.subarray(start, start + overlap),
      audio.subarray(0, head), state[Field.Channels], window ? previous : 0) : 1;
    const destination = output.subarray(start + overlap, end);
    if (gain === 1) {
      audio.copy(destination, 0, overlap);
      previous = window ? engine.rms(destination.subarray(-window)) : 0;
    } else {
      previous = engine.gainInto(audio.subarray(overlap), destination, gain, window);
    }
  }
  return output;
}
