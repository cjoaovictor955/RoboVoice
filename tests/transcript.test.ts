import test from 'node:test';
import assert from 'node:assert/strict';
import { getNodeAudioCore } from '../server/nodeAudioCore';
import { timedTranscript } from '../src/utils/audioExporter';

test('transcrição por páginas preserva índices, aspas, caracteres inválidos e tempos do Estúdio', async () => {
  const core = getNodeAudioCore();
  assert.ok(core);
  const page = core.transcriptPage('um dois', 0, 1, false);
  assert.equal(page?.consumed, 3);
  assert.equal(page.next, 1);
  assert.equal(JSON.parse(await page.blob.text()).word, 'um');
  for (const text of ['', '   ', 'a '.repeat(12000), 'algo ' + '📷'.repeat(6000) + ' fim',
    ('"\\\x03\ud800 e\t💬\nSão\u00a0Paulo\ufeff').repeat(1000)]) {
    for (const rate of [0.5, 1.17, 1.6, 2]) {
      const data = { text, profile: { name: 'Oi', rate } };
      const words = text.trim().split(/\s+/).filter(Boolean).map((word, index) => ({
        index, word, estimatedStartSec: Number((index * 0.38 / rate).toFixed(3)),
      }));
      for (const engine of [core, null]) {
        const blob: Blob = timedTranscript(data, engine);
        assert.equal(blob.type, 'application/json');
        assert.deepEqual(JSON.parse(await blob.text()), { ...data, words });
      }
    }
  }
});
