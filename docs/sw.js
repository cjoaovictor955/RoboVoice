const CACHE_REVISION = new URL(self.location.href).searchParams.get('revision') || 'hosted-1';
const APP_SHELL = new URL('./', self.registration.scope).href;
const CACHE_PREFIX = `robovoice-runtime:${APP_SHELL}:`;
const STUDIO_FILES = ["assets/index-CeQ6sk_R.js","assets/App-fTroGX0s.js","assets/App-BtU7z3a8.css","assets/react-vendor-DC0xesME.js","assets/icons-vendor-BGJQsvoR.js","assets/SpeechStudio-DEJPgPkx.js","assets/SpeechStudio-Em-Ukz6c.css","assets/useClipboard-BAccStzt.js"];
const ENTRY = STUDIO_FILES.find(file => file.startsWith('assets/index-') && file.endsWith('.js'));
const CACHE_NAME = CACHE_PREFIX + CACHE_REVISION.replace(/[^a-z0-9._-]/giu, '-').slice(0, 120) + ':' + (ENTRY || '');

async function ownCaches() {
  const names = await caches.keys();
  const local = names.filter(name => name.startsWith(CACHE_PREFIX));
  // Cópias anteriores não incluíam o escopo no nome.
  for (const name of names.filter(key => key.startsWith('robovoice-runtime-'))) {
    if (await caches.match(APP_SHELL, { cacheName: name })) local.push(name);
  }
  return local;
}

async function installRevision() {
  const previous = await ownCaches();
  const cache = await caches.open(CACHE_NAME);
  try {
    const shell = await fetch(APP_SHELL, { cache: 'reload' });
    if (!shell.ok || shell.redirected) throw new Error('Página inicial indisponível.');
    // O registro acontece após load. Na primeira instalação também precisamos
    // dos arquivos com hash, inclusive dos que a aba baixou antes do controle.
    if (ENTRY && !(await shell.clone().text()).includes(ENTRY)) {
      throw new Error('A página e o pacote de abertura são de revisões diferentes.');
    }
    for (const file of STUDIO_FILES) {
      const url = new URL(file, APP_SHELL).href;
      let cached;
      for (const name of previous) {
        cached = await caches.match(url, { cacheName: name });
        if (cached) break;
      }
      const response = cached || await fetch(url, { cache: self.registration.active ? 'default' : 'force-cache' });
      const type = response.headers.get('content-type') || '';
      if (!response.ok || response.redirected || !(file.endsWith('.css') ? type.includes('text/css') : /javascript|ecmascript/i.test(type))) {
        throw new Error('Recurso de abertura indisponível.');
      }
      await cache.put(url, response);
    }
    await cache.put(APP_SHELL, shell);
  } catch (error) {
    // Sem rede ou espaço suficiente, a revisão ativa continua utilizável.
    if (!previous.includes(CACHE_NAME)) await caches.delete(CACHE_NAME);
    throw error;
  }
  await self.skipWaiting();
}

self.addEventListener('install', (event) => {
  event.waitUntil(installRevision());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    ownCaches()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Falta de espaço para o cache não invalida uma resposta de rede bem-sucedida.
function remember(event, key, response) {
  if (response.ok && !response.redirected && response.status !== 206) {
    const copy = response.clone();
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(key, copy)).catch(() => undefined));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!url.href.startsWith(APP_SHELL) || url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate' && (
    url.href === APP_SHELL || url.href === APP_SHELL + '?robo=1' || url.href === APP_SHELL + '?estudio=1'
  )) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then(async response => response.ok ? response : await caches.match(APP_SHELL, { cacheName: CACHE_NAME }) || response)
        .catch(async () => await caches.match(APP_SHELL, { cacheName: CACHE_NAME }) || Response.error()),
    );
    return;
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination)) return;

  if (request.destination === 'script' || request.destination === 'style') {
    const isVersionedAsset = /\/(?:assets|_next\/static(?:\/chunks)?)\/[^/]+-[a-z0-9_-]{6,}\.(?:js|css)$/iu.test(url.pathname);
    if (isVersionedAsset) {
      event.respondWith(
        caches.match(request, { cacheName: CACHE_NAME }).then((cached) => cached || fetch(request).then((response) => remember(event, request, response))),
      );
      return;
    }

    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => remember(event, request, response))
        .catch(async () => await caches.match(request, { cacheName: CACHE_NAME }) || Response.error()),
    );
    return;
  }

  event.respondWith(caches.match(request, { cacheName: CACHE_NAME }).then((cached) =>
    cached || fetch(request).then((response) => remember(event, request, response))));
});
