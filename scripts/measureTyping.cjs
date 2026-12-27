// node scripts/measureTyping.cjs <pasta-anterior> <pasta-atual>
// 160 eventos + microtarefas. Não inclui pintura, teclado físico ou latência de rede.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const express = require('express');
const { once } = require('node:events');
const { accessSync } = require('node:fs');
const { join } = require('node:path');

(async () => {
  const [before = 'docs', after = 'dist/client'] = process.argv.slice(2);
  for (const dir of [before, after]) accessSync(join(dir, 'index.html'));
  const app = express();
  app.use('/before', express.static(before));
  app.use('/after', express.static(after));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    console.log({ chrome: browser.version(), before, after });
    const pages = [];
    for (const dir of ['before', 'after']) {
      const page = await browser.newPage({
        viewport: { width: 800, height: 480 }, hasTouch: true, serviceWorkers: 'block',
      });
      page.setDefaultTimeout(10000);
      await page.goto('http://127.0.0.1:' + server.address().port + '/' + dir + '/');
      await page.getByRole('button', { name: 'Estúdio', exact: true }).first().click();
      await page.locator('#speech-input').waitFor();
      pages.push(page);
    }
    for (const mode of ['Voz do sistema', 'Groq Orpheus']) {
      const timings = [[], []];
      const groq = mode.startsWith('Groq');
      for (const page of pages) {
        await page.getByRole('button', { name: mode, exact: true }).first().click();
        if (groq) await page.locator('.rv-cloud-direction').first().waitFor();
      }
      for (let i = 0; i < 12; i++) {
        for (const ix of i % 2 ? [1, 0] : [0, 1]) {
          const ms = await pages[ix].locator('#speech-input').evaluate(async (field, groq) => {
            const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
            const source = 'A voz do CEP '.repeat(30);
            const begin = performance.now();
            for (let n = 0; n < 160; n++) {
              set.call(field, source + 'ç'.repeat(n + 1));
              field.dispatchEvent(new InputEvent('input', { bubbles: true }));
              await Promise.resolve();
            }
            const total = performance.now() - begin;
            const label = document.querySelector('#studio-limit');
            if (field.value !== source + 'ç'.repeat(160)) throw Error('Texto final divergente');
            if (groq ? label?.textContent !== '550/1200' : !!label) throw Error('Contador divergente');
            return total;
          }, groq);
          if (i > 1) timings[ix].push(ms);
        }
      }
      for (let i = 0; i < 2; i++) {
        const t = timings[i].sort((a, b) => a - b);
        console.log(JSON.stringify({
          mode, dir: i ? after : before, medianMs: (t[4] + t[5]) / 2, minMs: t[0], maxMs: t[9],
        }));
      }
    }
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
