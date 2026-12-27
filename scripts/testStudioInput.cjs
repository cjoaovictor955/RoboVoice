// Execute após o build com PLAYWRIGHT_CORE apontando para playwright-core.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function verify(browser, url, hasTouch) {
  const page = await browser.newPage({
    hasTouch, viewport: hasTouch ? { width: 480, height: 320 } : { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const button = name => page.getByRole('button', { name, exact: true }).first();
  await page.goto(url);
  if (hasTouch) await button('Estúdio').click();
  const input = page.locator('#speech-input');
  const speak = button('Sintetizar e falar');
  const download = button('Exportar Áudio (.MP3 / .WAV)');
  await input.fill('Robô do CEP');
  await input.evaluate(field => field.setSelectionRange(5, 7));
  await page.keyboard.insertText('no');
  assert.equal(await input.inputValue(), 'Robô no CEP');
  assert.deepEqual(await input.evaluate(f => [f.selectionStart, f.selectionEnd]), [7, 7]);
  await input.press('Control+z');
  assert.equal(await input.inputValue(), 'Robô do CEP');
  await input.fill('Cricima');
  await input.evaluate(field => field.setSelectionRange(5, 5));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'u', selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.insertText', { text: 'ú' });
  assert.equal(await input.inputValue(), 'Criciúma');
  await button('Groq Orpheus').click();
  const count = page.locator('#studio-limit');
  assert.equal(await count.textContent(), '8/1200');
  const direction = page.getByRole('button', { name: /\[cheerful\]/ });
  await direction.click();
  assert.equal(await input.inputValue(), '[cheerful] Criciúma');
  assert.equal(await direction.getAttribute('aria-pressed'), 'true');
  await direction.click();
  assert.equal(await input.inputValue(), 'Criciúma');
  await input.fill(' \n\t');
  assert.equal(await count.textContent(), '0/1200');
  assert.ok(await speak.isDisabled() && await download.isDisabled());
  const script = '🎤'.repeat(1200);
  await input.fill('  ' + script + '\n');
  assert.equal(await count.textContent(), '1200/1200');
  assert.ok(await speak.isEnabled());
  // A inserção deve vir antes da quebra final para preservar o trim.
  await input.evaluate(f => f.setSelectionRange(f.value.length - 1, f.value.length - 1));
  await page.keyboard.insertText('ç');
  assert.equal(await count.textContent(), '1201/1200');
  assert.ok(await speak.isDisabled() && await download.isEnabled());
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  await input.press('Backspace');
  assert.equal(await count.textContent(), '1200/1200');
  await input.evaluate(f => f.setSelectionRange(2, 4));
  await page.keyboard.insertText('áç');
  assert.equal(await count.textContent(), '1201/1200');
  await input.press('Control+z');
  assert.equal(await count.textContent(), '1200/1200');
  await button('Voz do sistema').click();
  assert.ok(await speak.isEnabled());
  const saved = await input.inputValue();
  await button('Histórico').click();
  await input.waitFor({ state: 'detached' });
  await button('Estúdio').click();
  assert.equal(await input.inputValue(), saved);
  await button('Limpar').click();
  assert.equal(await input.inputValue(), '');
  assert.ok(await button('Copiar').isDisabled());
  await button('Frases de exemplo').click();
  await button('Saudação do Sistema').click();
  assert.ok((await input.inputValue()).startsWith('Olá, humano!'));
  assert.ok(await speak.isEnabled());
  await page.locator('.rv-studio-tuning summary').click();
  await page.getByRole('slider', { name: 'Velocidade da fala' }).waitFor();
  await button('Conversa').click();
  const message = page.locator('.rv-message-input');
  await message.fill('   ');
  assert.ok(await button('Enviar mensagem').isDisabled());
  await message.fill('Olá CEP');
  await message.press('End');
  await page.keyboard.insertText('!');
  assert.equal(await message.inputValue(), 'Olá CEP!');
  assert.ok(await button('Enviar mensagem').isEnabled());
  await message.press('Control+z');
  assert.equal(await message.inputValue(), 'Olá CEP');
  await message.fill('');
  assert.ok(await button('Enviar mensagem').isDisabled());
  await page.locator('summary').filter({ hasText: 'Central da IA' }).click();
  const knowledge = page.locator('#assistant-knowledge');
  await knowledge.fill('🎤'.repeat(300));
  assert.match(await page.locator('.rv-assistant-counter').textContent(), /300\//);
  if (hasTouch) {
    const requests = [];
    page.on('request', req => requests.push(req.url()));
    await page.goto(url + '/?estudio=1');
    await input.fill('Estúdio direto');
    assert.equal(await input.inputValue(), 'Estúdio direto');
    assert.equal(await message.count(), 0);
    const face = page.locator('.rv-studio-face .rv-tablet');
    await page.waitForFunction(() => document.querySelector('.rv-studio-face .rv-tablet[data-outside]'));
    const motions = el => el.getAnimations({ subtree: true }).filter(a => a.animationName === 'rv-blink').length;
    assert.equal(await face.evaluate(motions), 0);
    const drawing = face.locator('.rv-breathe');
    assert.ok(await drawing.isHidden());
    assert.equal(await drawing.count(), 0, 'A prévia abaixo do editor ainda não precisa de SVGs');
    await face.scrollIntoViewIfNeeded();
    await drawing.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('.rv-studio-face .rv-tablet:not([data-outside])'));
    if (await page.evaluate(() => matchMedia('(prefers-reduced-motion: no-preference)').matches)) {
      assert.equal(await face.evaluate(motions), 2);
    }
    await input.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('.rv-studio-face .rv-tablet[data-outside]'));
    assert.equal(await face.evaluate(motions), 0);
    assert.ok(!requests.some(path => path.includes('/VoiceChat-')));
    await page.goto(url + '/?estudio=1&robo=1');
    await button('Sair da tela cheia').waitFor();
    assert.equal(await input.count(), 0);
  }
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Estúdio, composição, limites, rascunho e ajustes OK', hasTouch ? 'tablet' : 'desktop');
}

// O primeiro campo aceita edição antes mesmo de o pacote JavaScript chegar.
async function verifyEarlyInput(browser, url, releaseScripts, shortcut) {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 800, height: 480 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url, { waitUntil: 'commit' });
    const field = page.locator('#rv-early-script');
    await field.waitFor({ state: 'visible' });
    await field.fill('Oi, Criciúma 🎤');
    await field.press('End');
    await page.keyboard.insertText('!');
    await field.evaluate(el => { window.startField = el; el.setSelectionRange(4, 12); });
    assert.equal(await field.inputValue(), 'Oi, Criciúma 🎤!');
    assert.equal(await field.evaluate(el => el.closest('#rv-start').dataset.writing), '1');
    releaseScripts();
    const editor = page.locator('#speech-input');
    await editor.waitFor({ state: 'attached' });
    const proceed = page.getByRole('button', { name: 'Continuar no Estúdio' });
    await proceed.waitFor();
    // Um módulo antigo indisponível não deve reiniciar uma aba com texto.
    const checkPreload = () => page.evaluate(() =>
      window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })));
    assert.equal(await checkPreload(), true);
    assert.deepEqual(await field.evaluate(el => [
      el === window.startField, document.activeElement === el, el.selectionStart, el.selectionEnd,
    ]), [true, true, 4, 12]);
    await field.press('Control+z');
    assert.equal(await field.inputValue(), 'Oi, Criciúma 🎤');
    await page.keyboard.insertText('!');
    await field.evaluate(el => el.setSelectionRange(4, 12));
    if (shortcut) await field.press('Control+Enter');
    else await proceed.click();
    await field.waitFor({ state: 'detached' });
    assert.equal(await editor.inputValue(), 'Oi, Criciúma 🎤!');
    assert.deepEqual(await editor.evaluate(el => [el.selectionStart, el.selectionEnd]), [4, 12]);
    await editor.press('End');
    await page.keyboard.insertText(' fim');
    await editor.press('Control+z');
    assert.equal(await editor.inputValue(), 'Oi, Criciúma 🎤!');
    await page.keyboard.insertText(' fim');
    const saved = await editor.inputValue();
    const tap = name => page.getByRole('button', { name, exact: true }).first().click();
    await tap('Histórico');
    await editor.waitFor({ state: 'detached' });
    assert.equal(await checkPreload(), true);
    await tap('Estúdio');
    assert.equal(await editor.inputValue(), saved);
    assert.deepEqual(errors, []);
    console.log('Digitação antes do React e transferência de campo OK', shortcut ? 'teclado' : 'botão');
  } finally {
    releaseScripts();
    await page.close();
  }
}

async function verifyBootError(browser, url) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  try {
    await page.route('**/assets/index-*.js', route => route.fulfill({
      contentType: 'text/javascript', body: "throw new Error('Falha de teste');",
    }));
    await page.goto(url);
    const retry = page.getByRole('button', { name: 'Recarregar', exact: true });
    await retry.waitFor({ timeout: 5000 });
    await page.locator('#rv-early-script').fill('Ainda posso copiar o texto');
    await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error')));
    assert.equal(await retry.count(), 1);
    assert.equal(await page.locator('#rv-early-script').inputValue(), 'Ainda posso copiar o texto');
    console.log('Recuperação de erro no módulo de entrada OK');
  } finally {
    await page.close();
  }
}

// O módulo de interface chega depois do registro inicial da PWA. Se falhar
// com o campo em uso, a recuperação precisa preservar o texto na mesma aba.
async function verifyDraftOnModuleError(browser, url) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    await page.route('**/assets/App-*.js', async route => {
      await gate;
      await route.abort();
    });
    await page.goto(url + '/?estudio=1', { waitUntil: 'commit' });
    const field = page.locator('#rv-early-script');
    await field.fill('Texto sem sincronização');
    release();
    await page.getByRole('button', { name: 'Recarregar', exact: true }).waitFor();
    assert.equal(await field.inputValue(), 'Texto sem sincronização');
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'navigate');
    console.log('Falha de rede durante a edição inicial sem perder texto OK');
  } finally {
    release();
    await page.close();
  }
}

async function verifyConversationShortcut(browser, url) {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 800, height: 480 }, serviceWorkers: 'block' });
  try {
    page.setDefaultTimeout(9000);
    await page.addInitScript(() => {
      window.micRequests = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        window.micRequests++;
        throw new Error('Microfone não solicitado');
      };
    });
    const talk = page.getByRole('button', { name: 'Conversar', exact: true });
    const field = page.getByRole('textbox', { name: 'Mensagem de texto para a assistente' });
    const focused = () => field.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el === document.activeElement && r.top >= 0 && r.bottom <= innerHeight;
    });
    await page.goto(url + '/?estudio=1');
    await talk.focus();
    await page.keyboard.press('Enter');
    await field.waitFor();
    assert.ok(await focused(), 'O teclado precisa chegar à caixa de mensagem após trocar de aba.');
    await page.goto(url);
    await field.waitFor();
    assert.ok(await page.locator('[data-face-artwork]').first().evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth;
    }), 'O rosto leve deve caber na primeira tela de 800 × 480.');
    await talk.tap();
    assert.ok(await focused(), 'O toque na aba ativa precisa levar ao campo.');
    await page.keyboard.type('Teste');
    await page.keyboard.press('Tab');
    assert.ok(await page.getByRole('button', { name: 'Enviar mensagem', exact: true })
      .evaluate(button => button === document.activeElement));
    // A Conversa e o Estúdio compartilham a mesma moldura. O desenho que
    // abriu visível não deve continuar montado sob o roteiro no tablet.
    await page.locator('button[data-workspace=studio]').click();
    const face = page.locator('.rv-studio-face .rv-tablet');
    const drawing = face.locator('.rv-breathe');
    await page.locator('#speech-input').fill('Texto no tablet');
    await page.locator('.rv-studio-face .rv-tablet[data-outside]').waitFor({ state: 'attached' });
    await drawing.waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await page.locator('#main-content[data-tablet-grid]').count(), 0);
    await face.scrollIntoViewIfNeeded();
    await drawing.waitFor({ state: 'visible' });
    await page.locator('button[data-workspace=chat]').click();
    await page.locator('.rv-chat-layout .rv-tablet .rv-breathe').waitFor({ state: 'visible' });
    assert.ok(await page.evaluate(() => {
      const face = document.querySelector('[data-face-artwork]').getBoundingClientRect();
      const actions = document.querySelector('.rv-robot-actions').getBoundingClientRect();
      return face.top >= 0 && face.bottom <= innerHeight && actions.right <= face.left;
    }), 'Ao voltar para a Conversa, a grade precisa reaparecer sem sobrepor o rosto.');
    assert.equal(await page.evaluate(() => window.micRequests), 0);
    console.log('Rosto no tablet, Conversar por toque e teclado sem acionar o microfone OK');
  } finally {
    await page.close();
  }
}

async function verifyOfflineShortcut(browser, url, deployment) {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 800, height: 480 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  try {
    const editor = page.locator('#speech-input');
    await page.goto(url + '/?estudio=1');
    await editor.waitFor();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    // Não faça uma segunda navegação online para preencher o cache.
    await context.setOffline(true);
    try {
      const first = await context.newPage();
      try {
        await first.goto(url + '/?estudio=1');
        await first.locator('#speech-input').fill('Primeira visita offline', { timeout: 6000 });
        assert.equal(await first.locator('#speech-input').inputValue(), 'Primeira visita offline');
      } finally {
        await first.close();
      }
    } finally {
      await context.setOffline(false);
    }
    console.log('Estúdio offline após uma única visita OK');
    await page.reload();
    await editor.waitFor();
    await page.waitForFunction(async () => {
      const urls = performance.getEntriesByType('resource')
        .filter(item => item.name.includes('/assets/') && /\.(js|css)$/.test(item.name));
      return urls.some(item => item.name.includes('/SpeechStudio-')) &&
        (await Promise.all(urls.map(item => caches.match(item.name)))).every(Boolean);
    });
    await editor.fill('Roteiro sem sincronização');
    await page.evaluate(async () => {
      const other = await caches.open('robovoice-runtime-outro-site');
      await other.put('/outro-projeto/', new Response('preservar'));
      // Uma dependência ausente precisa ser reposta antes da ativação.
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        const sheet = (await cache.keys()).find(item => item.url.includes('/assets/App-') && item.url.endsWith('.css'));
        if (sheet && await cache.delete(sheet)) return;
      }
      throw new Error('Folha do aplicativo ausente no cache de partida.');
    });
    // Troque o worker de verdade, inclusive o HTML da revisão. Gerar apenas
    // um evento controllerchange não exercita instalação e limpeza do cache.
    deployment.revision = 'nova';
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js?revision=nova', { scope: './' });
    });
    await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('?revision=nova'));
    assert.equal(await editor.inputValue(), 'Roteiro sem sincronização');
    assert.ok(deployment.files.some(file => /\/App-.*\.css$/.test(file)));
    assert.ok(!deployment.files.some(file => /aiProviders|VoiceChat|mp3Worker|\.apk$/i.test(file)));
    // Uma terceira publicação interrompida não pode destruir a segunda.
    deployment.revision = 'interrompida';
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js?revision=interrompida', { scope: './' });
    });
    await page.waitForFunction(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return registration && !registration.installing && !registration.waiting;
    });
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL.endsWith('?revision=nova')), true);
    assert.equal(await page.evaluate(async () => (await caches.keys()).some(key => key.includes('interrompida'))), false);
    await page.context().setOffline(true);
    const other = await page.context().newPage();
    try {
      await other.goto(url + '/?estudio=1');
      assert.equal(await other.title(), 'RoboVoice revisado');
      await other.locator('#speech-input').fill('Roteiro offline', { timeout: 6000 });
      assert.equal(await other.locator('#speech-input').inputValue(), 'Roteiro offline');
      assert.equal(await editor.inputValue(), 'Roteiro sem sincronização');
      assert.equal(await page.evaluate(() => caches.has('robovoice-runtime-outro-site')), true);
    } finally {
      await other.close();
    }
    console.log('Troca real de revisão, rascunho, Estúdio offline e isolamento do cache OK');
  } finally {
    await context.close();
  }
}

(async () => {
  const app = express();
  const directory = process.argv[2] || 'dist/client';
  const deployment = { revision: 'atual', files: [] };
  const html = require('node:fs').readFileSync(require('node:path').join(directory, 'index.html'), 'utf8');
  app.get('/', (_, res, next) => {
    if (deployment.revision === 'interrompida') return res.sendStatus(503);
    if (deployment.revision !== 'nova') return next();
    res.send(html.replace(/<title>.*?<\/title>/, '<title>RoboVoice revisado</title>'));
  });
  app.get('/api/capabilities', (_, res) => res.json({ tts: {}, ai: {} }));
  let gate;
  app.use((req, res, next) => {
    if (deployment.revision === 'nova') deployment.files.push(req.path);
    if (gate && /\.(js|css)$/.test(req.path)) gate.then(() => next());
    else next();
  });
  app.use(express.static(directory));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    const url = 'http://127.0.0.1:' + server.address().port;
    for (const shortcut of [false, true]) {
      let release;
      gate = new Promise(resolve => { release = resolve; });
      await verifyEarlyInput(browser, url, release, shortcut);
      gate = undefined;
    }
    for (const touch of [false, true]) await verify(browser, url, touch);
    await verifyConversationShortcut(browser, url);
    await verifyBootError(browser, url);
    await verifyDraftOnModuleError(browser, url);
    await verifyOfflineShortcut(browser, url, deployment);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
