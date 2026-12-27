import assert from 'node:assert/strict';
import test from 'node:test';
import { getNodeAudioCore } from '../server/nodeAudioCore';
import { countCharacters, createDraftCounter, planRecording, studioWords } from '../src/utils/studioText';

const core = getNodeAudioCore();
assert.ok(core);

test('Estúdio usa o mesmo roteiro e o mesmo tempo com e sem Rust', () => {
  const scripts = ['', 'Olá!\n', '  a b ', 'a \t ç \r\n b\u00A0🌎\uFEFFOlá \ud800'.repeat(250),
    '😀'.repeat(1200), ' x'.repeat(32767) + 'A', 'a '.repeat(32768), 'b'.repeat(131073)];
  for (const text of scripts) {
    const words = text.trim().split(/\s+/u).filter(Boolean);
    assert.equal(countCharacters(text, core), Array.from(text).length);
    assert.deepEqual(studioWords(text, core), words);
    assert.deepEqual(studioWords(text, null), words);
    if (text.length && text.length <= 65535) assert.deepEqual(core.studioWords(text), words);
    for (const rate of [0.5, 0.85, 1, 1.55, 2]) {
      const expected = planRecording(text, 1.2, rate, null);
      if (text.length <= 131072) assert.deepEqual(core.recording(text, 1.2, rate), expected);
      assert.deepEqual(planRecording(text, 1.2, rate, core), expected);
    }
  }
});

test('o contador incremental acompanha inserção, exclusão, seleção, desfazer e pares incompletos', () => {
  const left = 'Também 😊 '.repeat(104);
  const right = '\ud800\udc00';
  for (const engine of [core, null]) {
    const count = createDraftCounter();
    for (const t of [left, left + '\ud800', left + right, left + '\ud800', left, 'ç' + left,
      left, '🎤' + left, '🎤' + left, left.slice(1), 'A'.repeat(300), 'x', left, left + 'ab',
      '\udc00' + left, right + left, '\udc00' + left, '🐟'.repeat(70000), '', 'abc']) {
      assert.equal(count(t, engine), Array.from(t).length);
    }
  }
});
