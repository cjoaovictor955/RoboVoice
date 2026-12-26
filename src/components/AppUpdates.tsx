import { useEffect, useRef, useState } from 'react';
import { CloudDownload } from 'lucide-react';
import { fetchAppVersion } from '../utils/appVersion';
import type { AppVersion } from '../utils/appVersion';

type UpdateStatus = 'idle' | 'checking' | 'applying' | 'available' | 'current' | 'error';

export function AppUpdates() {
  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [release, setRelease] = useState<AppVersion | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const busy = status === 'checking' || status === 'applying';
  useEffect(() => () => requestRef.current?.abort(), []);

  async function check(apply = false) {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    setStatus(apply ? 'applying' : 'checking');
    try {
      const next = await fetchAppVersion(controller.signal);
      if (next.build === __ROBOVOICE_BUILD_TIME__) {
        setRelease(null);
        setStatus('current');
      } else if (apply) {
        window.location.reload();
      } else {
        setRelease(next);
        setStatus('available');
      }
    } catch {
      setStatus('error');
    } finally {
      window.clearTimeout(timeout);
      requestRef.current = null;
    }
  }

  return (
    <details className="shrink-0">
      <summary className="rv-tool-button list-none [&::-webkit-details-marker]:hidden" aria-label="Atualizações do app" title="Atualizações do app">
        <CloudDownload size={17} aria-hidden="true" />
        <span className="rv-tool-label">Atualizar</span>
      </summary>
      <div className="absolute right-0 top-full z-50 mt-2 w-56 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-cyan-300/25 bg-[#10151d] p-3 shadow-xl" onKeyDown={(event) => {
        if (event.key === 'Escape') {
          const details = event.currentTarget.parentElement as HTMLDetailsElement;
          details.open = false;
          details.querySelector('summary')?.focus();
        }
      }}>
        <p className="text-xs leading-relaxed text-slate-200" role="status">
          {status === 'checking' ? 'Buscando atualizações…'
            : status === 'applying' ? 'Reiniciando o app…'
            : status === 'current' ? 'Seu app está atualizado.'
            : status === 'error' ? 'Não foi possível verificar. Confira a conexão e tente novamente.'
            : status === 'available' ? `Versão ${release?.version} disponível. Termine sua atividade antes de reiniciar.`
            : `Versão instalada: ${__ROBOVOICE_VERSION__}.`}
        </p>
        <button type="button" disabled={busy} onClick={() => void check(status === 'available')} className="min-h-11 w-full rounded-lg bg-cyan-300 px-2 text-xs font-semibold text-slate-950 hover:bg-cyan-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 disabled:opacity-60">
          {status === 'available' ? 'Reiniciar e atualizar' : 'Verificar atualização'}
        </button>
      </div>
    </details>
  );
}
