// Compara duas compilações em perfis limpos do Chrome. Sem credenciais ou serviços externos.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const [previous = 'docs', current = 'dist/client', cpu = '32', pairs = '3'] = process.argv.slice(2);
const traceMemory = process.argv.includes('--memoria');

// Não force uma coleta durante a digitação. Eventos da thread do editor e
// marcas da página usam o mesmo relógio do Chrome, em microssegundos.
async function observeMemory(cdp) {
  const events = [];
  cdp.on('Tracing.dataCollected', ({ value }) => {
    for (const event of value) {
      if (['rv-start-keys', 'rv-end-keys', 'MinorGC', 'MajorGC', 'V8.GCScavenger',
        'V8.GCCompactor', 'V8.GCFinalizeMC'].includes(event.name)) events.push(event);
    }
  });
  await cdp.send('Tracing.start', {
    categories: 'v8,devtools.timeline,blink.user_timing', transferMode: 'ReportEvents',
  });
  return async (worstEndMs) => {
    const done = once(cdp, 'Tracing.tracingComplete');
    await cdp.send('Tracing.end');
    const [summary] = await done;
    const start = events.find(e => e.name === 'rv-start-keys');
    const end = events.find(e => e.name === 'rv-end-keys');
    assert.ok(start && end && end.ts > start.ts && !summary.dataLossOccurred, 'Trace de memória incompleto');
    const stop = start.ts + Math.round(worstEndMs * 1000);
    const spans = events.filter(e => e.pid === start.pid && e.tid === start.tid && e.dur > 0 &&
      e.ts < end.ts && e.ts + e.dur > start.ts && !e.name.startsWith('rv-')).sort((a,b) => a.ts - b.ts);
    // Um evento do V8 pode estar aninhado em MinorGC. Una os intervalos.
    const overlap = (from, to) => {
      let total = 0;
      for (const e of spans) {
        const finish = Math.min(to, e.ts + e.dur);
        total += Math.max(0, finish - Math.max(from, e.ts));
        from = Math.max(from, finish);
      }
      return Math.round(total / 10) / 100;
    };
    return { gcTypes: [...new Set(spans.map(e => e.name))],
      gcMs: overlap(start.ts, end.ts), gcWorstSecondMs: overlap(stop - 1e6, stop) };
  };
}

// --estudio compara a tarefa comum a partir da 3.4.5, que já iniciava
// no Estúdio e não tinha a tela de entrada para tablet.
const studioFirst = process.argv.includes('--estudio');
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
  // Uma transição completa na 3.4.5 com CPU 32× pode exceder 30 segundos.
  if (studioFirst) page.setDefaultTimeout(90_000);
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
  await page.addInitScript(studio => {
    const ready = window.ready = {};
    const pending = new Map(studio
      ? [['writing', '#rv-early-script, #speech-input'], ['editor', '#speech-input']]
      : [['face', '.rv-tablet'], ['chat', '.rv-message-input'], ['editor', '#speech-input']]);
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
  }, studioFirst);
  await page.goto(studioFirst ? url + '?estudio=1' : url);
  if (!studioFirst) {
    await page.waitForFunction(() => window.ready.chat, null, { polling: 200 });
    await page.locator('button[data-workspace=studio]').click();
  }
  await page.waitForFunction(() => window.ready.editor, null, { polling: 100 });
  const input = page.locator('#speech-input');
  const prefix = 'A voz do CEP '.repeat(30);
  await input.fill(prefix);
  await input.press('End');
  await page.waitForTimeout(450);
  // A cada entrada observamos o próximo RAF. Ele mede o tempo até a
  // oportunidade de pintura, sem incluir o tempo físico do painel.
  const finishTrace = traceMemory ? await observeMemory(cdp) : null;
  await input.evaluate((field, trace) => {
    const samples = window.framesTest = { intervals: [], waits: [], keys: 0 };
    let last;
    const draw = () => {
      const now = performance.now();
      if (last !== undefined) samples.intervals.push(now - last);
      last = now;
      samples.id = requestAnimationFrame(draw);
    };
    field.addEventListener('input', () => {
      if (samples.keys++ === 0) {
        if (trace) {
          samples.heapBefore = performance.memory.usedJSHeapSize;
          performance.mark('rv-start-keys');
        }
        draw();
      }
      const t = performance.now();
      requestAnimationFrame(() => samples.waits.push(performance.now() - t));
    });
  }, traceMemory);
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
    if (samples.heapBefore !== undefined) performance.mark('rv-end-keys');
    const percentile = s => Math.round(s.sort((a, b) => a - b)[Math.ceil(s.length * 0.95) - 1]);
    const times = samples.intervals;
    const seconds = times.reduce((a, b) => a + b, 0) / 1000;
    const ready = window.ready;
    // Janela móvel de um segundo, antes de ordenar os intervalos para o P95.
    let slowestSecond = Infinity, first = 0, elapsed = 0, clock = 0, worstEndMs = 0;
    for (let i = 0; i < times.length; i++) {
      elapsed += times[i];
      clock += times[i];
      if (elapsed < 1000) continue;
      while (elapsed - times[first] >= 1000) elapsed -= times[first++];
      if (i - first < slowestSecond) {
        slowestSecond = i - first;
        worstEndMs = clock;
      }
    }
    return {
      ...(ready.click === undefined
        ? { writingMs: ready.writing, coldStudioMs: ready.editor }
        : { face: ready.face, chat: ready.chat, studio: ready.editor - ready.click }),
      ...(samples.heapBefore === undefined ? {} : { heapBefore: samples.heapBefore,
        heapAfter: performance.memory.usedJSHeapSize, worstEndMs }),
      keys: samples.keys,
      fps: Math.round(10 * times.length / seconds) / 10, frames: times.length, slowestSecond,
      p95ms: percentile(times), p95InputToRafMs: percentile(samples.waits),
      heapLimitMiB: performance.memory.jsHeapSizeLimit / 1048576,
      value: field.value, hidden: document.hidden,
    };
  });
  if (finishTrace) Object.assign(result, await finishTrace(result.worstEndMs));
  assert.equal(result.hidden, false);
  assert.equal(result.keys, text.length);
  assert.equal(result.value, prefix + text);
  assert.ok(result.heapLimitMiB <= 48);
  if (studioFirst) {
    assert.ok(result.writingMs > 0 && result.coldStudioMs >= result.writingMs);
    // Os dois navegadores já exibiram o Estúdio. A partir daqui, compare
    // a primeira entrada em Conversa e o retorno com o roteiro preservado.
    const navigate = async (tab, selector) => {
      await page.evaluate(({ tab, selector }) => {
        window.swapMs = null;
        const target = document.querySelector('button[data-workspace=' + tab + ']');
        target.addEventListener('click', () => {
          const at = performance.now();
          const watch = new MutationObserver(() => {
            if (!document.querySelector(selector)) return;
            watch.disconnect();
            requestAnimationFrame(() => requestAnimationFrame(() => {
              window.swapMs = Math.round(performance.now() - at);
            }));
          });
          watch.observe(document, { childList: true, subtree: true });
        }, { once: true, capture: true });
      }, { tab, selector });
      await page.locator('button[data-workspace=' + tab + ']').click();
      await page.waitForFunction(() => window.swapMs !== null, null, { polling: 100 });
      return page.evaluate(() => window.swapMs);
    };
    result.openChatMs = await navigate('chat', 'input[aria-label="Mensagem de texto para a assistente"]');
    result.returnStudioMs = await navigate('studio', '#speech-input');
    assert.equal(await input.inputValue(), prefix + text);
  } else {
    assert.ok(result.studio > 0 && result.face > 0);
  }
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
