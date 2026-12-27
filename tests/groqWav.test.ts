import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeWavBuffers } from '../server/groqTts';

function createPcmWav(samples: number[], sampleRate = 24_000): Buffer {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  samples.forEach((sample, index) => buffer.writeInt16LE(sample, 44 + index * 2));
  return buffer;
}

test('reúne trechos WAV em um único arquivo RIFF válido', () => {
  const merged = mergeWavBuffers([
    createPcmWav([100, 200, 300]),
    createPcmWav([-100, -200]),
  ]);

  assert.equal(merged.toString('ascii', 0, 4), 'RIFF');
  assert.equal(merged.toString('ascii', 8, 12), 'WAVE');
  assert.equal(merged.readUInt32LE(4), merged.length - 8);
  assert.equal(merged.readUInt32LE(40), 10);
  assert.deepEqual(
    Array.from({ length: 5 }, (_, index) => merged.readInt16LE(44 + index * 2)),
    [100, 200, 300, -100, -200],
  );
});

test('normaliza WAV de fluxo cujo bloco de dados usa tamanho provisório', () => {
  const streamed = createPcmWav([120, -240, 360]);
  streamed.writeUInt32LE(0xFFFFFFFF, 4);
  streamed.writeUInt32LE(0xFFFFFFFF, 40);

  const normalized = mergeWavBuffers([streamed]);

  assert.equal(normalized.readUInt32LE(4), normalized.length - 8);
  assert.equal(normalized.readUInt32LE(40), 6);
  assert.deepEqual(
    Array.from({ length: 3 }, (_, index) => normalized.readInt16LE(44 + index * 2)),
    [120, -240, 360],
  );
});

test('continua rejeitando um bloco estrutural WAV realmente truncado', () => {
  const truncated = createPcmWav([100]);
  truncated.writeUInt32LE(100, 16);

  assert.throws(() => mergeWavBuffers([truncated]), /WAV do Groq está incompleta/);
});

test('rejeita um bloco de áudio truncado que não usa marcador de fluxo', () => {
  const truncated = createPcmWav([100]);
  truncated.writeUInt32LE(100, 40);

  assert.throws(() => mergeWavBuffers([truncated]), /WAV do Groq está incompleta/);
});

test('rejeita WAV vazio e formato PCM inconsistente', () => {
  assert.throws(() => mergeWavBuffers([createPcmWav([])]), /sem amostras de áudio/);

  const malformedFormat = createPcmWav([100]);
  malformedFormat.writeUInt16LE(4, 32);
  malformedFormat.writeUInt32LE(24_000 * 4, 28);
  assert.throws(() => mergeWavBuffers([malformedFormat]), /formato do áudio WAV.*inválido/);
});

test('suaviza a emenda entre trechos PCM longos sem corte seco', () => {
  const first = createPcmWav(Array.from({ length: 400 }, () => 10_000), 8_000);
  const second = createPcmWav(Array.from({ length: 400 }, () => -10_000), 8_000);
  const merged = mergeWavBuffers([first, second]);
  const sampleCount = merged.readUInt32LE(40) / 2;
  const samples = Array.from({ length: sampleCount }, (_, index) => merged.readInt16LE(44 + index * 2));
  const largestJump = samples.slice(1).reduce(
    (largest, sample, index) => Math.max(largest, Math.abs(sample - samples[index])),
    0,
  );

  assert.equal(sampleCount, 720);
  assert.ok(largestJump < 1_000, `salto inesperado de ${largestJump} amostras`);
});

test('rejeita trechos WAV com formatos incompatíveis', () => {
  assert.throws(
    () => mergeWavBuffers([createPcmWav([1], 24_000), createPcmWav([2], 48_000)]),
    /formatos incompatíveis/,
  );
});

test('rejeita respostas que não sejam WAV', () => {
  assert.throws(() => mergeWavBuffers([Buffer.from('not audio')]), /WAV válido/);
});

function riffChunk(id: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(8 + data.length + data.length % 2);
  chunk.write(id);
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

function riff(...chunks: Buffer[]): Buffer {
  const file = Buffer.concat([Buffer.from('RIFF____WAVE'), ...chunks]);
  file.writeUInt32LE(file.length - 8, 4);
  return file;
}

test('lê blocos extras ímpares, amostras repartidas e o marcador de fluxo de 31 bits', () => {
  const expected = createPcmWav([1, -2, 3, -4]);
  const file = riff(
    riffChunk('data', expected.subarray(44, 47)),
    riffChunk('JUNK', Buffer.from([1, 2, 3])),
    riffChunk('fmt ', expected.subarray(20, 36)),
    riffChunk('data', expected.subarray(47)),
  );
  // O último bloco de fluxo não contém o byte de preenchimento.
  file.writeUInt32LE(0xffff_ffff, 4);
  file.writeUInt32LE(0x7fff_ffff, file.length - 10);
  assert.deepEqual(mergeWavBuffers([file.subarray(0, -1)]), expected);
});

test('preserva a extensão de formato e preenche os dois blocos ímpares de PCM de 8 bits', () => {
  const fmt = Buffer.concat([createPcmWav([1]).subarray(20, 36), Buffer.from([42])]);
  fmt.writeUInt32LE(24_000, 8);
  fmt.writeUInt16LE(1, 12);
  fmt.writeUInt16LE(8, 14);
  const wav = (samples: number[]) => riff(riffChunk('fmt ', fmt), riffChunk('data', Buffer.from(samples)));
  const left = wav([1, 2]);
  const right = wav([3]);
  assert.deepEqual(mergeWavBuffers([left, right]), wav([1, 2, 3]));
  right[36] = 43;
  assert.throws(() => mergeWavBuffers([left, right]), /formatos incompatíveis/);
});

test('corta apenas pausas internas, preserva 55 ms, sobrepõe 10 ms e limita o ganho', () => {
  const pause = Array(500).fill(0);
  const first = createPcmWav([...pause, ...Array(1200).fill(10_000), ...pause], 8000);
  const second = createPcmWav([...pause, ...Array(1200).fill(20_000), ...pause], 8000);
  const original = Buffer.from(second);
  const merged = mergeWavBuffers([first, second], null);
  const sample = (index: number) => merged.readInt16LE(44 + 2 * index);
  assert.equal(merged.readUInt32LE(40), (2 * (500 + 1200 + 440) - 80) * 2);
  assert.equal(sample(499), 0);
  assert.equal(sample(500), 10_000);
  assert.equal(sample(2499), 0);
  assert.equal(sample(2500), 17_600);
  assert.equal(sample(3700), 0);
  assert.deepEqual(second, original);
});

test('recusa respostas sem dados, amostras partidas e tamanhos que extrapolam o RIFF', () => {
  assert.throws(() => mergeWavBuffers([]), /Nenhum trecho/);
  const fmt = riffChunk('fmt ', createPcmWav([1]).subarray(20, 36));
  assert.throws(() => mergeWavBuffers([riff(fmt, riffChunk('JUNK', Buffer.alloc(0)))]), /dados de áudio esperados/);
  assert.throws(() => mergeWavBuffers([riff(fmt, riffChunk('data', Buffer.alloc(3)))]), /desalinhados/);
  const malformed = createPcmWav([1]);
  malformed.writeUInt32LE(0xffff_fffe, 4);
  assert.throws(() => mergeWavBuffers([malformed]), /incompleta/);
  malformed.writeUInt32LE(0xffff_ffff, 4);
  malformed.writeUInt32LE(0xffff_ffff, 16);
  assert.throws(() => mergeWavBuffers([malformed]), /incompleta/);
});

test('valida os extremos de frequência e de canais sem truncar o produto da taxa de bytes', () => {
  for (const rate of [8000, 192_000]) {
    const eightChannels = createPcmWav([1, 2, 3, 4, 5, 6, 7, 8], rate);
    eightChannels.writeUInt16LE(8, 22);
    eightChannels.writeUInt16LE(16, 32);
    eightChannels.writeUInt32LE(rate * 16, 28);
    assert.deepEqual(mergeWavBuffers([eightChannels]), eightChannels);
    eightChannels.writeUInt16LE(9, 22);
    assert.throws(() => mergeWavBuffers([eightChannels]), /inválido/);
  }
  for (const rate of [7999, 192_001]) {
    assert.throws(() => mergeWavBuffers([createPcmWav([1], rate)]), /inválido/);
  }
  const overflow = createPcmWav([1], 192_000);
  overflow.writeUInt16LE(3, 20);
  overflow.writeUInt16LE(65_535, 32);
  overflow.writeUInt32LE((192_000 * 65_535) >>> 0, 28);
  assert.throws(() => mergeWavBuffers([overflow]), /inválido/);
});

test('reúne dados que atravessam janelas de 64 KiB sem incluir o preenchimento RIFF', () => {
  const wave = createPcmWav(Array.from({ length: 110_007 }, (_, i) => (i % 65536) - 32768));
  const data = wave.subarray(44);
  const fragmented = riff(
    riffChunk('fmt ', wave.subarray(20, 36)),
    riffChunk('data', data.subarray(0, 65_487)),
    riffChunk('JUNK', Buffer.alloc(11)),
    riffChunk('data', data.subarray(65_487, -3)),
    riffChunk('data', data.subarray(-3)),
  );
  const original = Buffer.from(fragmented);
  assert.deepEqual(mergeWavBuffers([fragmented]), wave);
  assert.deepEqual(fragmented, original);
  fragmented.writeUInt32LE(42, fragmented.length - 8);
  assert.throws(() => mergeWavBuffers([fragmented]), /incompleta/);
});

test('a emenda aplica o ganho também à sobreposição antes de misturar', () => {
  const first = createPcmWav(Array(1200).fill(10_000), 8000);
  const second = createPcmWav(Array(1200).fill(-20_000), 8000);
  const merged = mergeWavBuffers([first, second]);
  for (let i = 0; i < 80; i++) {
    const mix = (i + 1) / 81;
    assert.equal(merged.readInt16LE(44 + 2 * (1120 + i)), Math.round(10_000 * (1 - mix) - 17_600 * mix));
  }
  assert.equal(merged.readInt16LE(44 + 2 * 1200), -17_600);
});
