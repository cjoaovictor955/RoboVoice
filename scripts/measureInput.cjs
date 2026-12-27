// Compara duas compilações em perfis limpos do Chrome. Sem credenciais ou serviços externos.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const [previous = 'docs', current = 'dist/client', cpu = '32', pairs = '3'] = process.argv.slice(2);
const rate = Number(cpu);
const repetitions = Number(pairs);
assert.ok(Number.isFinite(rate) && rate >= 1 && Number.isInteger(repetitions) && repetitions > 0);

// Compara builds que já oferecem o atalho. O primeiro campo pode ser o
// rascunho inicial ou o editor completo. Verifique também a transferência.
async function directEntry(page, url) {
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('#speech-input, #rv-early-script')) return;
      observer.disconnect();
      const type = () => {
        const editor = document.querySelector('#rv-early-script, #speech-input');
        if (!editor) return requestAnimationFrame(type);
        editor.focus();
        editor.setSelectionRange(0, editor.value.length);
        editor.setRangeText('Olá!');
        editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.entry = {
            early: editor.id === 'rv-early-script', ready: Math.round(performance.now()),
            text: editor.value, heapLimitMiB: performance.memory.jsHeapSizeLimit / 1048576,
          };
        }));
      };
      requestAnimationFrame(() => requestAnimationFrame(type));
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await page.goto(url + '?estudio=1');
  await page.waitForFunction(() => window.entry, null, { polling: 300 });
  const result = await page.evaluate(() => window.entry);
  assert.equal(result.text, 'Olá!');
  if (result.early) await page.locator('#rv-continue').click();
  assert.equal(await page.locator('#speech-input').inputValue(), result.text);
  assert.ok(result.heapLimitMiB <= 48);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
    .some(item => item.name.includes('/VoiceChat-'))), false);
  return result;
}

async function sample(browser, url) {
  const page = await browser.newPage({
    viewport: { width: 800, height: 480 }, hasTouch: true, serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (process.argv.includes('--direto')) {
    const result = await directEntry(page, url);
    assert.deepEqual(errors, []);
    await page.close();
    return result;
  }
  // Os marcadores internos não esperam o Playwright consultar o DOM.
  await page.addInitScript(() => {
    const ready = window.ready = {};
    const pending = new Map([['face', '.rv-tablet'], ['chat', '.rv-message-input'], ['editor', '#speech-input']]);
    const observer = new MutationObserver(() => {
      for (const [key, selector] of pending) {
        if (!document.querySelector(selector)) continue;
        pending.delete(key);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          ready[key] = Math.round(performance.now());
        }));
      }
      if (!pending.size) observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true });
    document.addEventListener('click', e => {
      if (e.target.closest('button[data-workspace=studio]')) ready.click = Math.round(performance.now());
    }, true);
  });
  await page.goto(url);
  await page.waitForFunction(() => window.ready.chat, null, { polling: 200 });
  await page.locator('button[data-workspace=studio]').click();
  await page.waitForFunction(() => window.ready.editor, null, { polling: 100 });
  const input = page.locator('#speech-input');
  const prefix = 'A voz do CEP '.repeat(30);
  await input.fill(prefix);
  await input.press('End');
  await page.waitForTimeout(450);
  // A cada entrada observamos o próximo RAF. Ele mede o tempo até a
  // oportunidade de pintura, sem incluir o tempo físico do painel.
  await input.evaluate(field => {
    const samples = window.framesTest = { intervals: [], waits: [], keys: 0 };
    let last;
    const draw = () => {
      const now = performance.now();
      if (last !== undefined) samples.intervals.push(now - last);
      last = now;
      samples.id = requestAnimationFrame(draw);
    };
    field.addEventListener('input', () => {
      if (samples.keys++ === 0) draw();
      const t = performance.now();
      requestAnimationFrame(() => samples.waits.push(performance.now() - t));
    });
  });
  const text = 'Ola, RoboVoice! Vamos testar o teclado do tablet agora.';
  const start = performance.now();
  // O relógio externo mantém a cadência, sem acrescentar o custo de cada tecla ao intervalo.
  for (let i = 0; i < text.length; i++) {
    const delay = start + i * 100 - performance.now();
    if (delay > 0) await page.waitForTimeout(delay);
    await page.keyboard.type(text[i]);
  }
  const elapsed = performance.now() - start;
  const result = await input.evaluate(async field => {
    const samples = window.framesTest;
    await new Promise(resolve => requestAnimationFrame(resolve));
    cancelAnimationFrame(samples.id);
    const percentile = s => Math.round(s.sort((a, b) => a - b)[Math.ceil(s.length * 0.95) - 1]);
    const times = samples.intervals;
    const seconds = times.reduce((a, b) => a + b, 0) / 1000;
    const ready = window.ready;
    // Janela móvel de um segundo, antes de ordenar os intervalos para o P95.
    let slowestSecond = Infinity, first = 0, elapsed = 0;
    for (let i = 0; i < times.length; i++) {
      elapsed += times[i];
      if (elapsed < 1000) continue;
      while (elapsed - times[first] >= 1000) elapsed -= times[first++];
      slowestSecond = Math.min(slowestSecond, i - first);
    }
    return {
      face: ready.face, chat: ready.chat, studio: ready.editor - ready.click, keys: samples.keys,
      fps: Math.round(10 * times.length / seconds) / 10, frames: times.length, slowestSecond,
      p95ms: percentile(times), p95InputToRafMs: percentile(samples.waits),
      heapLimitMiB: performance.memory.jsHeapSizeLimit / 1048576,
      value: field.value, hidden: document.hidden,
    };
  });
  assert.equal(result.hidden, false);
  assert.equal(result.keys, text.length);
  assert.equal(result.value, prefix + text);
  assert.ok(result.heapLimitMiB <= 48 && result.studio > 0 && result.face > 0);
  assert.deepEqual(errors, []);
  delete result.value;
  await page.close();
  return { ...result, elapsedMs: Math.round(elapsed) };
}

(async () => {
  const app = express();
  app.use('/antes', express.static(previous));
  app.use('/depois', express.static(current));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', args: [
      '--js-flags=--max-old-space-size=40 --max-semi-space-size=2', '--enable-precise-memory-info',
    ] });
    for (let n = 0; n < repetitions; n++) {
      for (const version of n % 2 ? ['depois', 'antes'] : ['antes', 'depois']) {
        const result = await sample(browser, 'http://127.0.0.1:' + server.address().port + '/' + version + '/');
        console.log(JSON.stringify({ version, rate, chrome: browser.version(), ...result }));
      }
    }
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
