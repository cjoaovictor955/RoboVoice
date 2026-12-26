import assert from 'node:assert/strict';
import test from 'node:test';
import { createMp3Encoder } from '../src/utils/mp3Encoder';

for (const channels of [1, 2]) {
  test(`LAME produz quadros MP3 e completa o último bloco de ${channels} canal(is)`, async () => {
    const length = 44100 + 17;
    const encoder = await createMp3Encoder({ channels, frames: length, sampleRate: 44100, bitrate: 192 });
    for (let i = 0; i < length; i += 8192) {
      encoder.push(Array.from({ length: channels }, () =>
        Float32Array.from({ length: Math.min(length - i, 8192) }, (_, n) => 0.2 * Math.sin((i + n) * 0.013))));
    }
    const mp3 = encoder.finish();
    assert.equal(mp3.type, 'audio/mpeg');
    assert.ok(mp3.size > 23000 && mp3.size < 27000);
    const data = new Uint8Array(await mp3.arrayBuffer());
    assert.equal(data[0], 255);
    assert.equal(data[1] & 0xfe, 0xfa);
    assert.equal(data[3] >>> 6 === 3, channels === 1);
    const header = new TextDecoder().decode(data.subarray(0, 128));
    assert.match(header, /Info|Xing/);
  });
}
test('recusa multicanal, blocos incompletos e encerramento precoce', async () => {
  const options = { channels: 2, frames: 8192, sampleRate: 48000, bitrate: 192 };
  await assert.rejects(createMp3Encoder({ ...options, channels: 3 }), /mono ou estéreo/);
  const encoder = await createMp3Encoder(options);
  assert.throws(() => encoder.push([new Float32Array(20)]), /inválido/);
  assert.throws(() => encoder.push([new Float32Array(20), new Float32Array(40)]), /inválido/);
  assert.throws(() => encoder.finish(), /Faltam amostras/);
});
