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
