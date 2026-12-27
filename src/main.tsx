import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';
import { hasScriptDraft, registerRobovoicePwa } from './utils/pwa';
import { isDesktopApp } from './utils/runtimeMode';
import App from './App';

const diagnostic = isDesktopApp() && new URLSearchParams(location.search).get('diagnostico') === '1';
if (isDesktopApp() && !diagnostic) {
  void import('./utils/desktopMetrics').then(({observeDesktopStudio}) => observeDesktopStudio());
  window.setInterval(() => void fetch('/pc-ping').catch(() => undefined), 30000);
} else if (!isDesktopApp()) registerRobovoicePwa();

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

const root = createRoot(rootElement);
if (diagnostic) {
  document.getElementById('rv-start')?.dispatchEvent(new Event('rv:ready'));
  void import('./utils/editorBenchmark').then(({EditorBenchmark}) => root.render(
    <AppErrorBoundary><EditorBenchmark /></AppErrorBoundary>
  ));
} else root.render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);
