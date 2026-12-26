// Chrome, local production worker, a fresh storage partition per run. No live credentials or audio.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const rate = Number(process.argv[2] || 12);
async function sample(browser) {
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
  const result = { rate };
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
  for (const [name, target] of screens) {
    const start = await metrics();
    let t = 0;
    if (name === 'Início') await page.goto('http://127.0.0.1:48763/');
    else
      t = await btn(name).evaluate((el) => {
        const t = performance.now();
        el.click();
        return t;
      });
    await page.locator(target).first().waitFor({ timeout: 12000 });
    const render = Math.round((await frame()) - t);
    await page.waitForTimeout(500);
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
      result.typing = await page.locator(target).evaluate(async (input) => {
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
        return Math.round(samples.sort((a, b) => a - b)[37]);
      });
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
  try {
    for (let i = 0; i < 3; i++) await sample(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
