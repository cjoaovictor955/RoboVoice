// Disposable Chrome profile. Uses synthetic history and a simulated voice, with no microphone.
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const assert = require('node:assert/strict');
(async () => {
  const b = await chromium.launch({
    channel: 'chrome',
    args: ['--js-flags=--max-old-space-size=28 --max-semi-space-size=1', '--enable-precise-memory-info'],
  });
  try {
    const p = await b.newPage({ viewport: { width: 800, height: 480 }, hasTouch: true, serviceWorkers: 'block' });
    p.setDefaultTimeout(22000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const dev = await p.context().newCDPSession(p);
    await dev.send('Emulation.setCPUThrottlingRate', { rate: 20 });
    await dev.send('Performance.enable');
    const metrics = async () =>
      Object.fromEntries((await dev.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    await p.addInitScript(() => {
      localStorage.robovoice_history = JSON.stringify(
        Array.from({ length: 50 }, (_, i) => ({
          id: 'sample-' + i,
          text: 'Mensagem ' + i + ' na feira do CEP. ' + 'Informação pública. '.repeat(12),
          profileId: 'test',
          profileName: 'Aura',
          timestamp: Date.now() - 1000 * i,
          durationSec: 10,
          pitch: 1,
          rate: 1,
          voiceName: 'Português',
          lang: 'pt-BR',
          audioFilter: 'natural',
        })),
      );
      window.speechSynthesis.speak = (u) => {
        u.onstart?.();
        setTimeout(() => u.onend?.(), 350);
      };
      window.speechSynthesis.cancel = () => {};
    });
    const tap = async (name) => p.getByRole('button', { name, exact: true }).first().click();
    // A porta da prévia web também era usada pelo antigo painel do Windows.
    const retired = [];
    p.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (/^\/(?:pc-ping|pc-metrics|tester)(?:\/|$)/.test(path)) retired.push(path);
    });
    await p.goto('http://127.0.0.1:48763/');
    await p.locator('.rv-tablet').waitFor();
    assert.equal(await p.locator('a[href="/tester/"]').count(), 0);
    assert.equal(await p.getByRole('link', { name: 'Baixar para PC' }).count(), 1);

    assert.ok(
      await p.evaluate(
        () =>
          performance.memory.jsHeapSizeLimit <= 32 * 1048576 &&
          document.documentElement.hasAttribute('data-rv-economy'),
      ),
    );
    console.log(
      'V8',
      await p.evaluate(() => performance.memory.jsHeapSizeLimit / 1048576),
      'econ',
      await p.locator('html').getAttribute('data-rv-economy'),
    );
    await p.waitForTimeout(1100);
    for (let i = 0; i < 2; i++) {
      const start = await metrics();
      await p.locator('[data-workspace=history]').click();
      const input = p.getByLabel('Pesquisar no histórico de falas');
      await input.waitFor();
      await p.waitForTimeout(500);
      const end = await metrics();
      console.log(
        'history',
        i,
        'task ms',
        Math.round((end.TaskDuration - start.TaskDuration) * 1000),
        'nodes',
        await p.locator('*').count(),
        'heap',
        Math.round(end.JSHeapUsedSize / 1048576),
      );
      await input.fill('Mensagem 49 na feira');
      await p
        .getByText(/Mensagem 49 na feira/)
        .first()
        .waitFor();
      assert.equal(await p.locator('[data-rv-card=history]').count(), 1);
      await input.fill('');
      const more = p.getByRole('button', { name: /Mostrar mais/ });
      await more.click();
      assert.equal(await p.locator('[data-rv-card=history]').count(), 16);
      await p.locator('[data-workspace=profiles]').click();
      await p.locator('[title="Editar Perfil"]').first().waitFor();
      await p.locator('[data-workspace=lab]').click();
      await p.locator('main button').filter({ hasText: /^AA/ }).first().click();
      await tap('Estúdio');
      await p.locator('#speech-input').fill('Teste do robô.');
      await tap('Conversa');
      await p.locator('#assistant-settings summary').click();
      await p.getByText('Nuvem que responde').waitFor();
      await p.locator('#assistant-settings summary').click();
      await p.locator('summary').filter({ hasText: 'Ajustes de voz' }).click();
      await p.locator('#voice-chat-transcription-model').waitFor();
      await p.getByLabel('Mensagem de texto para a assistente').fill('Quem é você?');
      await tap('Enviar mensagem');
      await p
        .getByText(/Sou a Aura, a voz/)
        .first()
        .waitFor();
      await p.waitForTimeout(850);
      await tap('Personalizar aparência do rosto');
      await tap('Avançado');
      await tap('Íris');
      await p.locator('#tune-iris').press('ArrowLeft');
      await tap('Aplicar');
      await tap('Apresentar');
      await p.getByRole('button', { name: 'Ouvir', exact: true }).waitFor();
      assert.equal(
        await p
          .locator('.rv-tablet')
          .last()
          .evaluate((el) => getComputedStyle(el).getPropertyValue('--rv-lens')),
        String((99 - i) / 100),
      );
      await tap('Sair da tela cheia');
      await dev.send('HeapProfiler.collectGarbage');
      console.log('post GC MiB', ((await metrics()).JSHeapUsedSize / 1048576).toFixed(1));
    }
    assert.deepEqual(retired, []);
    assert.deepEqual(errors, []);
    console.log('OK');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
