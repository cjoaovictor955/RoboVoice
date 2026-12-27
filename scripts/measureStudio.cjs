// Chrome, local production worker, a fresh storage partition per run. No live credentials or audio.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const rate = Number(process.argv[2] || 12);
// --compare <pasta antiga> <pasta nova> alterna os dois builds estáticos.
// O modo padrão continua testando toda a navegação no servidor local.
const compare = process.argv[3] === '--compare';
async function sample(browser, url, version) {
  const page = await browser.newPage({
    viewport: { width: 800, height: 480 },
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const c = await page.context().newCDPSession(page);
  await c.send('Emulation.setCPUThrottlingRate', { rate });
  await c.send('Performance.enable');
  await c.send('Network.enable');
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  const metrics = async () =>
    Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  if (compare) await page.addInitScript(() => {
    // A montagem e os dois callbacks de quadro não dependem da consulta do Playwright.
    const pending = new Map([['rosto', '.rv-tablet'], ['conversa', '.rv-message-input'], ['editor', '#speech-input']]);
    window.readyAt = {};
    const observer = new MutationObserver(() => {
      for (const [key, selector] of pending) {
        if (!document.querySelector(selector)) continue;
        pending.delete(key);
        window.readyAt[key + 'DOM'] = Math.round(performance.now());
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.readyAt[key] = Math.round(performance.now());
        }));
      }
      if (!pending.size) observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true });
  });
  const result = { rate, version };
  const btn = (name) => page.getByRole('button', { name, exact: true }).first();
  const frame = () =>
    page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now())))),
    );
  const screens = [
    ['Início', '#speech-input, .rv-tablet'],
    ['Estúdio', '#speech-input'],
    ['Perfis', '[title="Editar Perfil"]'],
    ['Histórico', 'text=Nenhuma fala registrada no histórico'],
    ['Fonemas', 'text=Laboratório de fonemas'],
    ['Conversa', '[aria-label="Mensagem de texto para a assistente"]'],
    ['Personalizar aparência do rosto', '[role=dialog]'],
  ];
  for (const [name, target] of compare ? screens.slice(0, 2) : screens) {
    const start = await metrics();
    let t = 0;
    if (name === 'Início') await page.goto(url);
    else
      t = await btn(name).evaluate((el) => {
        const t = performance.now();
        el.click();
        return t;
      });
    await page.locator(target).first().waitFor({ timeout: 12000 });
    const render = Math.round((await frame()) - t);
    await page.waitForTimeout(500);
    if (compare && name === 'Início') {
      await page.locator('.rv-message-input').waitFor({ timeout: 12000 });
      await page.waitForFunction(() => window.readyAt.conversa, null, { timeout: 12000 });
      await page.waitForTimeout(250);
    }
    if (compare && name === 'Estúdio') {
      const ready = await page.evaluate(() => window.readyAt);
      for (const key of ['rosto', 'conversa', 'editor']) assert.ok(ready[key] > 0, key);
      result.ready = { ...ready, troca: Math.round(ready.editor - t) };
    }
    const end = await metrics();
    const dom = await page.evaluate(() => ({
      nodes: document.querySelectorAll('*').length,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    assert.ok(dom.overflow <= 1, name);
    result[name] = [
      render,
      Math.round((end.TaskDuration - start.TaskDuration) * 1000),
      dom.nodes,
      Math.round(end.JSHeapUsedSize / 1048576),
    ];
    if (name === 'Estúdio') {
      const m = await metrics();
      const inputTiming = await page.locator(target).evaluate(async (input) => {
        input.focus();
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        const samples = [];
        const wait = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
        let t = await wait();
        for (let i = 1; i <= 40; i++) {
          set.call(input, 'A voz do CEP '.repeat(30) + i);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          const now = await wait();
          samples.push(now - t);
          t = now;
        }
        if (!input.value.endsWith('40')) throw Error('Texto perdido');
        const fps = 1000 * samples.length / samples.reduce((total, ms) => total + ms, 0);
        return { p95: Math.round(samples.sort((a, b) => a - b)[37]), fps: +fps.toFixed(1) };
      });
      result.typing = inputTiming.p95;
      result.typingFps = inputTiming.fps;
      result.typingTask = Math.round(((await metrics()).TaskDuration - m.TaskDuration) * 1000);
    }
    if (name === 'Perfis') {
      await page.locator(target).first().click();
      await btn('Fechar editor de perfil').click();
    }
    if (name === 'Fonemas') {
      await page.locator('main button').filter({ hasText: /^AA/ }).first().click({ timeout: 4500 });
      await page.waitForTimeout(500);
    }
  }
  result.limit = await page.evaluate(() => performance.memory.jsHeapSizeLimit / 1048576);
  assert.ok(result.limit <= 64);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(result));
  await page.close();
}
(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--js-flags=--max-old-space-size=40 --max-semi-space-size=2', '--enable-precise-memory-info'],
  });
  let server;
  try {
    if (!compare) {
      for (let i = 0; i < 3; i++) await sample(browser, 'http://127.0.0.1:48763/');
      return;
    }
    const express = require('express');
    const app = express();
    app.use('/antes', express.static(process.argv[4]));
    app.use('/depois', express.static(process.argv[5] || 'dist/client'));
    server = app.listen(0, '127.0.0.1');
    await require('node:events').once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    for (const name of ['antes', 'depois', 'depois', 'antes', 'antes', 'depois', 'depois', 'antes']) {
      await sample(browser, base + '/' + name + '/', name);
    }
  } finally {
    server?.close();
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
