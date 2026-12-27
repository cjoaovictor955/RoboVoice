import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioCore } from '../src/utils/audioCore';
import { readFileSync } from 'node:fs';
import { wordToVisemes } from '../src/utils/phonemeEngine';
import { estimateSpeechDurationMs } from '../src/utils/browserSpeech';
import { createSpeechPlan, prepareSpeechPlan } from '../src/utils/speechPlan';

const core = new AudioCore(new WebAssembly.Module(readFileSync('audio-core/audio-core.wasm')));

test('o plano Rust e a rota compatível preservam posições UTF-16, repetições e tempos', () => {
  const spaces = '\u0009\n\r\u000b\f \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
  const samples = ['', '  ', 'ação ação\tAÇÃO!!! 👩🏽‍💻 \n olá... h HHH', 'amanhã CHUVA sh lh rr ss Kİ João mão? É!',
    'A\u0085B\u200bC', [...spaces].map(space => 'Olá' + space).join(''), 'a'.repeat(4097)];
  for (const text of samples) {
    const words = Array.from(text.matchAll(/\S+/gu));
    for (const source of ['studio', 'conversation'] as const) {
      for (const rate of [0.6, 1, 1.33, 2]) {
        for (const engine of [core, null]) {
          const plan = createSpeechPlan(text, rate, source, engine);
          assert.equal(plan.native, Boolean(engine && text.length));
          assert.deepEqual(plan.words, words.map(w => w[0]));
          for (const pos of [0, text.length, 1, Math.floor(text.length/2), -1, ...words.map(w => w.index)]) {
            assert.equal(plan.indexAt(pos), words.filter(w => w.index <= pos).length - 1);
          }
          words.forEach((word, i) => {
            const duration = source === 'studio' ? Math.max(160, Math.min(800, word[0].length * 70 / rate))
              : Math.max(180, Math.min(680, word[0].length * 66 / rate));
            assert.equal(plan.starts[i], word.index);
            assert.equal(plan.duration(i), duration);
            assert.deepEqual(plan.visemes(i), wordToVisemes(word[0], duration, null));
          });
        }
      }
    }
  }
});

test('um plano sobrevive ao reuso e crescimento da memória de áudio', () => {
  const plan = createSpeechPlan('Olá mundo!', 1, 'studio', core);
  core.rms(new Uint8Array(500_000));
  assert.deepEqual(plan.visemes(1), wordToVisemes('mundo!', 420, null));
  const limit = createSpeechPlan('a '.repeat(8192), 1, 'conversation', core);
  assert.equal(limit.indexAt(16383), 8191);
  assert.equal(limit.native, true);
  const long = createSpeechPlan('a '.repeat(8193), 1, 'studio', core);
  assert.equal(long.native, false);
  assert.equal(long.indexAt(16384), 8192);
});
test('o índice compatível continua disponível se a memória do WASM não puder crescer', () => {
  class NoMemory extends AudioCore {
    override speechPlan(): never { throw new RangeError('memória insuficiente'); }
  }
  const blocked = new NoMemory(new WebAssembly.Module(readFileSync('audio-core/audio-core.wasm')));
  assert.equal(prepareSpeechPlan(blocked, 'Oi, oi!', 1, false, []), null);
  const plan = createSpeechPlan('Oi, oi!', 1, 'studio', blocked);
  assert.equal(plan.native, false);
  assert.equal(plan.indexAt(4), 1);
  assert.deepEqual(plan.visemes(1), wordToVisemes('oi!', 210, null));
});
test('encontra o movimento na linha do tempo mesmo com retrocessos e saltos longos', () => {
  const text = 'Olá! HHH CHUVA ' + 'ao'.repeat(8150);
  for (const engine of [core, null]) {
    const plan = createSpeechPlan(text, 1.25, 'conversation', engine);
    for (let i = 0; i < plan.words.length; i++) {
      const reference = wordToVisemes(plan.words[i], plan.duration(i), null);
      for (const t of [0, 29, 48, 90, 429543, 170, 489000, 1000000, 4]) {
        let end = 0;
        const expected = reference.find(v => (end += v.durationMs) > t);
        assert.equal(plan.visemeAt(i, t), expected?.viseme ?? 'REST');
      }
    }
  }
});

test('o Estúdio consulta o próximo instante e conserva a última pose após um atraso', () => {
  for (const engine of [core, null]) {
    const plan = createSpeechPlan('chave K SS hH H ORA? ' + 'ao'.repeat(8000), 1.05, 'studio', engine);
    const clock = { next: 0 };
    for (let i = 0; i < plan.words.length; i++) {
      const items = wordToVisemes(plan.words[i], plan.duration(i), null);
      for (const t of [0, 29, 30, 31, 99999, 89, 120, 4000000, 0]) {
        let end = 0;
        const position = items.findIndex(item => (end += item.durationMs) > t);
        const expected = position < 0 ? items[items.length - 1] : items[position];
        assert.equal(plan.visemeAt(i, t, clock), expected.viseme);
        assert.equal(clock.next, position < 0 || position + 1 === items.length ? 0 : end);
      }
    }
  }
});

test('prazos e índices Rust preservam os limites de palavra mesmo após a memória crescer', () => {
  const latin = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i) + ' ').join('');
  for (const text of ['  olá-tudo 2+3! '.repeat(52), latin, 'um\ufeffdois\ntrês ', '  עברית 🏠 ação \udfff']) {
    for (const rate of [0.3, 1, 1.27, 2]) {
      const schedule = core.speechClock(text, rate);
      assert.ok(schedule?.offsets);
      if (text.includes('🏠')) assert.equal(schedule.timeout, null);
      else assert.equal(schedule.timeout, Math.min(120000, Math.max(12000, estimateSpeechDurationMs(text, rate) * 2 + 5000)));
      const actual = createSpeechPlan(text, rate, 'studio', core, schedule.offsets);
      const expected = createSpeechPlan(text, rate, 'studio', null);
      core.rms(new Uint8Array(500_000));
      for (let pos = -1; pos < text.length + 2; pos += 0.5) {
        assert.equal(actual.indexAt(pos), expected.indexAt(pos));
      }
    }
  }
  const capped = core.speechClock('a '.repeat(9000), 2);
  assert.equal(capped?.timeout, 120000);
  assert.equal(capped.offsets, undefined);
  assert.equal(core.speechClock('x'.repeat(17000), 1)?.timeout, null);
});

test('a arena reúne fonemas, índices e prazos de trechos partidos sem reter a memória WASM', () => {
  for (const text of ['A'.repeat(813) + ' olá!', 'ação 123, sim! '.repeat(370), ' 🥰 ação olá 🌍 '.repeat(56), 'a '.repeat(8192)]) {
    const chunks = [];
    for (let start = 0; start < text.length; start += 257) chunks.push({ start, text: text.slice(start, start + 257) });
    for (const rate of [0.6, 1.3, 2]) {
      const prepared = core.speechPlan(text, rate, true, chunks);
      assert.ok(prepared?.durations && prepared.offsets);
      assert.equal(prepared.offsets.buffer, prepared.motion.buffer);
      assert.equal(prepared.spans.buffer, prepared.durations.buffer);
      const reference = core.speechClock(text, rate);
      const plan = createSpeechPlan(text, rate, 'conversation', core, undefined, prepared);
      core.rms(new Uint8Array(900_000));
      assert.deepEqual(prepared.offsets, reference?.offsets);
      assert.equal(prepared.timeout, reference?.timeout);
      chunks.forEach((chunk, i) => {
        const unsupported = /[\ud800-\udfff]/u.test(chunk.text) || /🥰|🌍/u.test(chunk.text);
        assert.equal(prepared.durations![i], unsupported ? 0 : estimateSpeechDurationMs(chunk.text, rate));
        assert.equal(plan.indexAt(chunk.start), reference!.offsets![chunk.start] - 1);
      });
    }
  }
  const text = 'olá mundo';
  assert.equal(core.speechPlan(text, 1, true, [{ text: 'outro', start: 0 }])?.durations, undefined);
  assert.equal(core.speechPlan(text, 1, false, [{ text, start: 0 }])?.durations, undefined);
});
