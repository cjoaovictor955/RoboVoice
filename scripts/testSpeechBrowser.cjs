// Eventos sintéticos da voz do navegador, codificação e decodificação reais.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { pathToFileURL } = require('node:url');
const { readFile } = require('node:fs/promises');
const assert = require('node:assert/strict');

async function verify(browser, url, fallback) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(disable => {
    if (disable) Object.defineProperty(window, 'WebAssembly', { value: undefined });
    // Observe mensagens reais. Não substitua o worker nem o sintetizador Rust.
    window.synthModules = 0;
    window.synthCopies = 0;
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      const result = send.call(this, message, ...args);
      if (message?.settings?.frames) {
        if (typeof message.binary === 'string') window.synthCopies++;
        if (!disable && message.module instanceof WebAssembly.Module) window.synthModules++;
      }
      return result;
    };
    // Sem microfone, conta, provedor ou voz instalada.
    window.speechSynthesis.speak = utterance => {
      window.utterance = utterance;
      utterance.onstart();
    };
  }, fallback);
  await page.goto(url);
  const button = name => page.getByRole('button', { name, exact: true }).first();
  await page.locator('#speech-input').fill('Olá robô, olá Criciúma! Tudo bem?');
  const loadedCodec = () => page.evaluate(() =>
    performance.getEntriesByType('resource').some(entry => entry.name.includes('/mp3Worker-')));
  assert.equal(await loadedCodec(), false);
  await button('Sintetizar e falar').click();
  await page.waitForFunction(() => window.utterance);
  for (const [word, index] of [['Criciúma', 4], ['robô', 2], ['bem?', 6]]) {
    await page.evaluate(word => {
      const u = window.utterance;
      u.onboundary({ name: 'word', charIndex: u.text.indexOf(word) });
    }, word);
    await page.getByText('Sincronia · ' + index + '/6').waitFor();
  }
  await button('Pausar').click();
  await button('Continuar Fala').click();
  await button('Parar').click();
  await page.evaluate(() => window.utterance.onboundary({ name: 'word', charIndex: 0 }));
  await button('Sintetizar e falar').waitFor();
  assert.equal(await page.getByText(/Sincronia ·/).count(), 0);
  await page.locator('#speech-input').fill('Teste da voz local com uma frase longa para ativar o cálculo de pulsos no módulo Rust do navegador.');
  await button('Exportar Áudio (.MP3 / .WAV)').click();
  const [download] = await Promise.all([page.waitForEvent('download'), button('Baixar MP3').click()]);
  const bytes = await readFile(await download.path());
  const audio = await page.evaluate(async encoded => {
    const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(raw.buffer);
    return { duration: decoded.duration, signal: decoded.getChannelData(0).some(x => Math.abs(x) > 0.001) };
  }, bytes.toString('base64'));
  const format = fallback ? 'wav' : 'mp3';
  assert.ok(download.suggestedFilename().endsWith('.' + format));
  assert.ok(audio.duration > 0 && audio.signal);
  if (url.startsWith('http')) {
    assert.equal(await loadedCodec(), !fallback);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(e => e.name.includes('/synthWorker-'))), !fallback);
  }
  assert.deepEqual(await page.evaluate(() => [window.synthModules, window.synthCopies]),
    [fallback ? 0 : 1, 0], 'O worker deve reutilizar a compilação do módulo');
  assert.deepEqual(errors, []);
  console.log(url.startsWith('file') ? 'portátil' : 'web', format, bytes.length, audio);
  await page.close();
  return audio.duration;
}

async function run() {
  const { preview } = await import('vite');
  const server = await preview({ build: { outDir: 'dist/client' },
    preview: { port: 4163, host: '127.0.0.1', strictPort: true } });
  try {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const web = 'http://127.0.0.1:4163/';
      const portable = pathToFileURL('dist/portable/ABRIR_ROBOVOICE.html').href;
      const mp3 = await verify(browser, web, false);
      const wav = await verify(browser, web, true);
      const offline = await verify(browser, portable, false);
      assert.ok(Math.abs(mp3 - wav) < 0.05 && Math.abs(mp3 - offline) < 0.05);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
