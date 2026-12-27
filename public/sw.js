const CACHE_REVISION = new URL(self.location.href).searchParams.get('revision') || 'hosted-1';
const CACHE_NAME = `robovoice-runtime-${CACHE_REVISION.replace(/[^a-z0-9._-]/giu, '-').slice(0, 120)}`;
const APP_SHELL = new URL('./', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.add(new Request(APP_SHELL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('robovoice-') && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Clone before returning the stream to the browser. Cache writes can fail
// on low-storage tablets without invalidating the successful network response.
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
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate' && (
    url.href === APP_SHELL || url.href === APP_SHELL + '?robo=1' || url.href === APP_SHELL + '?estudio=1'
  )) {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => remember(event, APP_SHELL, response))
        .catch(async () => await caches.match(APP_SHELL) || Response.error()),
    );
    return;
  }

  if (!['script', 'style', 'image', 'font'].includes(request.destination)) return;

  if (request.destination === 'script' || request.destination === 'style') {
    const isVersionedAsset = /\/(?:assets|_next\/static(?:\/chunks)?)\/[^/]+-[a-z0-9_-]{6,}\.(?:js|css)$/iu.test(url.pathname);
    if (isVersionedAsset) {
      event.respondWith(
        caches.match(request).then((cached) => cached || fetch(request).then((response) => remember(event, request, response))),
      );
      return;
    }

    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((response) => remember(event, request, response))
        .catch(async () => await caches.match(request) || Response.error()),
    );
    return;
  }

  event.respondWith(caches.match(request).then((cached) =>
    cached || fetch(request).then((response) => remember(event, request, response))));
});
