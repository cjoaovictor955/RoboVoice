// Compara o manipulador anterior do Estúdio com as duas rotas atuais no mesmo Chrome.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const rate = Number(process.argv[2] || 32);

async function run() {
  const bundle = buildSync({
    stdin: {
      contents: [
        "export {loadBrowserAudioCore} from './src/utils/browserAudioCore'",
        "export {wordToVisemes} from './src/utils/phonemeEngine'",
        "export {createSpeechPlan} from './src/utils/speechPlan'",
      ].join('\n'),
      resolveDir: process.cwd(),
    },
    loader: { '.wasm': 'dataurl' }, platform: 'browser', format: 'iife', globalName: 'RV', minify: true, bundle: true, write: false,
  });
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const rows = await page.evaluate(async () => {
      const core = await RV.loadBrowserAudioCore();
      if (!core) throw new Error('WASM indisponível');
      const rows = [];
      for (const repetitions of [8, 32, 128]) {
        const text = 'Olá, aqui é o robô do Bairro da Juventude. '.repeat(repetitions).trim();
        const events = Array.from(text.matchAll(/\S+/gu), m => m.index);
        function original() {
          const words = text.split(/\s+/).filter(Boolean);
          let sum = 0;
          for (const offset of events) {
            let from = 0, index = 0;
            for (let i = 0; i < words.length; i++) {
              const start = text.indexOf(words[i], from);
              if (start > offset) break;
              index = i;
              from = start + words[i].length;
            }
            const word = words[index];
            const duration = Math.max(160, Math.min(800, word.length * 70));
            const frames = RV.wordToVisemes(word, duration, core);
            sum += index + frames.length + frames[0].durationMs;
          }
          return sum;
        }
        function plan(engine) {
          const speech = RV.createSpeechPlan(text, 1, 'studio', engine);
          if (speech.native !== Boolean(engine)) throw new Error('Caminho inesperado');
          let sum = 0;
          for (const offset of events) {
            const index = speech.indexAt(offset);
            const frames = speech.visemes(index);
            sum += index + frames.length + frames[0].durationMs;
          }
          return sum;
        }
        const cases = [original, () => plan(null), () => plan(core)];
        const samples = cases.map(() => []);
        const reference = original();
        for (let round = 0; round < 24; round++) {
          for (let j = 0; j < cases.length; j++) {
            const i = (round + j) % cases.length;
            const start = performance.now();
            const sum = cases[i]();
            const elapsed = performance.now() - start;
            if (sum !== reference) throw new Error('Movimentos divergentes');
            if (round >= 4) samples[i].push(elapsed);
          }
        }
        for (const [i, times] of samples.entries()) {
          times.sort((a,b) => a-b);
          rows.push({ words: events.length, route: ['5.0.1', 'TS', 'Rust/WASM'][i],
            p50ms: +times[9].toFixed(2), p95ms: +times[18].toFixed(2) });
        }
      }
      return rows;
    });
    assert.equal(rows.length, 9);
    console.log(JSON.stringify({ chrome: browser.version(), rate, rows }));
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
