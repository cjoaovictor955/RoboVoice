// Run against a local production preview. PLAYWRIGHT_CORE may point to an external installation.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const rate = Number(process.argv[2] || 6);
const advanced = process.argv.includes('--advanced');

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 }, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const dev = await page.context().newCDPSession(page);
  await dev.send('Emulation.setCPUThrottlingRate', { rate });
  await dev.send('Performance.enable');
  await page.goto('http://127.0.0.1:48763/?robo=1');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.locator('.rv-tablet').first().waitFor();
  await page.waitForTimeout(1100);
  const limit = await page.evaluate(() => performance.memory.jsHeapSizeLimit / 1048576);
  assert.ok(limit <= 160, 'Limite do heap não aplicado');
  const metrics = async () =>
    Object.fromEntries((await dev.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  async function measure(selector, frames) {
    const start = await metrics();
    const stats = await page.evaluate(
      async ({ selector, frames }) => {
        const input = selector && document.querySelector(selector);
        if (selector && !input) throw Error(selector);
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
        const samples = [];
        let previous = await frame();
        for (let i = 0; i < frames; i++) {
          if (input) {
            const step = i % 20 < 10 ? i % 10 : 10 - (i % 10);
            set.call(input, Number(input.min) + (step * (input.max - input.min)) / 10);
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          const now = await frame();
          samples.push(now - previous);
          previous = now;
        }
        const mean = samples.reduce((a, b) => a + b) / samples.length;
        samples.sort((a, b) => a - b);
        return {
          fps: Math.round(1000 / mean),
          p95ms: Math.round(samples[Math.ceil(0.95 * frames) - 1]),
          over50: samples.filter((t) => t > 50).length,
        };
      },
      { selector, frames },
    );
    const end = await metrics();
    return {
      ...stats,
      taskMs: Math.round((end.TaskDuration - start.TaskDuration) * 1000),
      scriptMs: Math.round((end.ScriptDuration - start.ScriptDuration) * 1000),
      layoutMs: Math.round((end.LayoutDuration - start.LayoutDuration) * 1000),
      heapMiB: +(end.JSHeapUsedSize / 1048576).toFixed(1),
    };
  }
  const idle = await measure(null, 120);
  await click('Sair da tela cheia');
  await click('Personalizar aparência do rosto');
  await click(advanced ? 'Avançado' : 'Ajustes');
  if (advanced) await click('Íris');
  const slider = advanced ? '#tune-iris' : '#appearance-eye-scale';
  await page.locator(slider).waitFor();
  await page.waitForTimeout(500);
  await measure(slider, 10);
  const editing = await measure(slider, 80);
  await page.waitForTimeout(350);
  const value = await page.locator(slider).evaluate((el) => el.valueAsNumber);
  if (advanced) await click('Aplicar');
  await page.waitForFunction(
    ({ advanced, value }) => {
      const data = JSON.parse(localStorage.getItem('robovoice_conversation_appearance_v1'));
      return (advanced ? data?.details?.iris : data?.eyeScale) === value;
    },
    { advanced, value },
    { timeout: 4000 },
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ chrome: browser.version(), rate, limit, slider, idle, editing }));
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--js-flags=--max-old-space-size=64 --max-semi-space-size=4', '--enable-precise-memory-info'],
  });
  try {
    for (let i = 0; i < 3; i++) await run(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
