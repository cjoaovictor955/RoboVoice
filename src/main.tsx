import { hasScriptDraft, registerRobovoicePwa } from './utils/pwa';

registerRobovoicePwa();

const CHUNK_RECOVERY_KEY = 'robovoice_chunk_recovery';
const currentRevision = `${__ROBOVOICE_VERSION__}-${__ROBOVOICE_BUILD_TIME__}`;

window.addEventListener('vite:preloadError', (event) => {
  if (!navigator.onLine || hasScriptDraft()) return;
  try {
    if (sessionStorage.getItem(CHUNK_RECOVERY_KEY) === currentRevision) return;
    sessionStorage.setItem(CHUNK_RECOVERY_KEY, currentRevision);
  } catch {
    // Without a persistent marker a failed chunk would cause an infinite reload loop.
    return;
  }
  event.preventDefault();
  window.location.reload();
});

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('O contêiner principal do RoboVoice não foi encontrado.');

// O roteiro inicial independe do React. Mantenha a entrada leve e o
// registro da PWA síncrono. Só a interface completa precisa do pacote CSS.
async function start(element: HTMLElement) {
  try {
    const { mountRoboVoice } = await import('./App');
    mountRoboVoice(element);
  } catch (error) {
    window.dispatchEvent(new ErrorEvent('error', { error }));
    console.error('Não foi possível inicializar a interface.', error);
  }
}

if (document.hidden || new URLSearchParams(location.search).get('robo') === '1') {
  void start(rootElement);
} else {
  // Não concorra com a pintura inicial do campo ou com eventos do teclado
  // que já estejam na fila. O prazo limita a espera em páginas ocupadas.
  requestAnimationFrame(() => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => void start(rootElement), { timeout: 250 });
    else setTimeout(start, 0, rootElement);
  });
}
