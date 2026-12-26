// Web: node scripts/measureFace.cjs 32 --advanced --tablet --url=http://127.0.0.1:4173/
// Optional --stall=160 --period=1500 or --stall=400 --period=1500 simulates scheduler stalls.
// PLAYWRIGHT_CORE may point to an external installation.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const rate = Number(process.argv[2] || 6);
const advanced = process.argv.includes('--advanced');
const tablet = process.argv.includes('--tablet');
const stallMs = Number(process.argv.find((v) => v.startsWith('--stall='))?.slice(8) || 0);
const periodMs = Number(process.argv.find((v) => v.startsWith('--period='))?.slice(9) || 1500);
assert.ok(Number.isInteger(stallMs) && stallMs >= 0 && stallMs <= 400);
assert.ok(Number.isInteger(periodMs) && periodMs >= 1000 && periodMs <= 60000);
const url = new URL(process.argv.find((v) => v.startsWith('--url='))?.slice(6) || 'http://127.0.0.1:48763/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.protocol === 'http:');
url.searchParams.set('robo', '1');
const viewport = tablet ? { width: 480, height: 320 } : { width: 1024, height: 600 };

async function run(browser) {
  const page = await browser.newPage({ viewport, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const dev = await page.context().newCDPSession(page);
  await dev.send('Emulation.setCPUThrottlingRate', { rate });
  await dev.send('Performance.enable');
  await page.goto(url.href);
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.locator('.rv-tablet').first().waitFor();
  await page.waitForTimeout(1100);
  const limit = await page.evaluate(() => performance.memory.jsHeapSizeLimit / 1048576);
  assert.ok(limit <= (tablet ? 24 : 160), 'Limite do heap não aplicado');
  const metrics = async () =>
    Object.fromEntries((await dev.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  async function measure(selector, frames, stalls = 0) {
    const start = await metrics();
    const stats = await page.evaluate(
      async ({ selector, frames, stalls, periodMs }) => {
        const input = selector && document.querySelector(selector);
        if (selector && !input) throw Error(selector);
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
        const samples = [];
        let changes = 0;
        let blocked = 0;
        const timer = stalls && setInterval(() => {
          const start = performance.now();
          while (performance.now() - start < stalls) { /* simulate scheduler contention */ }
          blocked++;
        }, periodMs);
        let previous = await frame();
        for (let i = 0; i < frames; i++) {
          if (document.hidden) throw Error('A página ficou em segundo plano.');
          if (input) {
            if (!input.isConnected) throw Error('Controle desconectado.');
            const old = input.value;
            const step = i % 20 < 10 ? i % 10 : 10 - (i % 10);
            set.call(input, Number(input.min) + (step * (input.max - input.min)) / 10);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            if (old !== input.value) changes++;
          }
          const now = await frame();
          samples.push(now - previous);
          previous = now;
        }
        if (timer) clearInterval(timer);
        if (input && changes < frames * .8) throw Error('Poucos valores mudaram na edição.');
        const mean = samples.reduce((a, b) => a + b) / samples.length;
        samples.sort((a, b) => a - b);
        return {
          fps: Math.round(10000 / mean) / 10,
          frames,
          changes,
          blocked,
          maxMs: Math.round(samples.at(-1)),
          p95ms: Math.round(samples[Math.ceil(0.95 * frames) - 1]),
          over50: samples.filter((t) => t > 50).length,
        };
      },
      { selector, frames, stalls, periodMs },
    );
    const end = await metrics();
    return {
      ...stats,
      taskMs: Math.round((end.TaskDuration - start.TaskDuration) * 1000),
      scriptMs: Math.round((end.ScriptDuration - start.ScriptDuration) * 1000),
      styleMs: Math.round((end.RecalcStyleDuration - start.RecalcStyleDuration) * 1000),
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
  const editing = await measure(slider, 80, stallMs);
  await page.waitForTimeout(350);
  const value = await page.locator(slider).evaluate((el) => el.valueAsNumber);
  if (advanced) {
    assert.equal(await page.locator('.rv-dial input[type=number]').first().inputValue(), String(value));
    await page.locator(slider).dispatchEvent('pointerup');
    await page.waitForFunction((value) => {
      const eyes = document.querySelectorAll('.rv-screen .rv-pupil');
      return eyes.length === 2 && [...eyes].every((eye) => Number(getComputedStyle(eye).scale) === value / 100);
    }, value, { timeout: 4000 });
    await click('Aplicar');
  }
  await page.waitForFunction(
    ({ advanced, value }) => {
      const data = JSON.parse(localStorage.getItem('robovoice_conversation_appearance_v1'));
      return (advanced ? data?.details?.iris : data?.eyeScale) === value;
    },
    { advanced, value },
    { timeout: 4000 },
  );
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ chrome: browser.version(), rate, limit, viewport, stallMs, periodMs, slider, idle, editing }));
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      tablet ? '--js-flags=--max-old-space-size=21 --max-semi-space-size=1'
        : '--js-flags=--max-old-space-size=64 --max-semi-space-size=4',
      '--enable-precise-memory-info',
    ],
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
