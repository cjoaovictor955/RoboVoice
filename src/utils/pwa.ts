const DEVELOPMENT_RESET_KEY = 'robovoice_dev_runtime_reset';

// O rascunho é da aba, inclusive quando o Estúdio está desmontado.
// Uma atualização automática pode esperar a próxima navegação voluntária.
let editedScript = false;
export function markScriptEdited() { editedScript = true; }
export function hasScriptDraft() {
  return editedScript || document.getElementById('rv-start')?.dataset.writing === '1';
}

export async function clearRobovoiceRuntime(options: {
  unregisterServiceWorker?: boolean;
} = {}): Promise<void> {
  if (typeof window === 'undefined') return;
  const scope = new URL('./', window.location.href).href;

  if ('caches' in window) {
    const cacheNames = await caches.keys().catch(() => []);
    await Promise.all(cacheNames.map(async cacheName => {
      const local = cacheName.startsWith(`robovoice-runtime:${scope}:`);
      if (!local && !(cacheName.startsWith('robovoice-runtime-')
        && await caches.match(scope, { cacheName }).catch(() => undefined))) return;
      await caches.delete(cacheName).catch(() => false);
    }));
  }

  if (options.unregisterServiceWorker && 'serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(registrations
      .filter((registration) => {
        const scriptUrl = registration.active?.scriptURL
          || registration.waiting?.scriptURL
          || registration.installing?.scriptURL
          || '';
        return registration.scope === scope && scriptUrl.split('?')[0] === new URL('sw.js', scope).href;
      })
      .map((registration) => registration.unregister().catch(() => false)));
  }
}

async function disableDevelopmentPwa(): Promise<void> {
  const hadController = Boolean(navigator.serviceWorker?.controller);
  await clearRobovoiceRuntime({ unregisterServiceWorker: true });
  if (!hadController || hasScriptDraft()) return;

  try {
    const revision = `${__ROBOVOICE_VERSION__}-${__ROBOVOICE_BUILD_TIME__}`;
    if (sessionStorage.getItem(DEVELOPMENT_RESET_KEY) === revision) return;
    sessionStorage.setItem(DEVELOPMENT_RESET_KEY, revision);
    window.location.reload();
  } catch {
    // Se o armazenamento estiver bloqueado, a próxima navegação já usará a rede.
  }
}

export function registerRobovoicePwa(): void {
  if (typeof window === 'undefined' || !/^https?:$/u.test(window.location.protocol)) return;
  if (!('serviceWorker' in navigator)) return;

  // Um service worker nunca deve cachear módulos do Vite durante o
  // desenvolvimento: misturar módulos de compilações diferentes era uma das
  // causas da tela branca após uma atualização.
  if (import.meta.env.DEV) {
    window.addEventListener('load', () => void disableDevelopmentPwa(), { once: true });
    return;
  }

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloadingForUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadingForUpdate || hasScriptDraft()) return;
    reloadingForUpdate = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    const revision = encodeURIComponent(`${__ROBOVOICE_VERSION__}-${__ROBOVOICE_BUILD_TIME__}`);
    void navigator.serviceWorker.register(`./sw.js?revision=${revision}`, { scope: './' })
      .then((registration) => {
        const update = () => void registration.update()
          .catch(error => console.warn('Atualização offline adiada.', error));
        // register() já verifica a revisão. Uma segunda busca imediata só repete o trabalho.
        window.addEventListener('online', update);
      })
      .catch((error) => console.warn('Não foi possível ativar o modo instalável.', error));
  }, { once: true });
}
