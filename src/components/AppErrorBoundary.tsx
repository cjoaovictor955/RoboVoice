import { Component, type ErrorInfo, type ReactNode } from 'react';
import { clearRobovoiceRuntime } from '../utils/pwa';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
  refreshing: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public state: AppErrorBoundaryState = { error: null, refreshing: false };

  public static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error, refreshing: false };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    const launch = document.getElementById('rv-start');
    if (launch?.dataset.writing === '1') {
      launch.style.position = 'static';
      const status = launch.querySelector('small');
      if (status) status.textContent = 'Copie o roteiro antes de recarregar.';
      document.body.prepend(launch);
    } else launch?.dispatchEvent(new Event('rv:ready'));
    console.error('A interface do RoboVoice encontrou um erro recuperável.', error, info.componentStack);
  }

  private reload = (): void => {
    window.location.reload();
  };

  private refreshRuntime = async (): Promise<void> => {
    this.setState({ refreshing: true });
    try {
      await clearRobovoiceRuntime({ unregisterServiceWorker: true });
    } finally {
      window.location.reload();
    }
  };

  public render(): ReactNode {
    if (!this.state.error) return this.props.children;

    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[#07090d] p-5 text-slate-100">
        <section role="alert" className="w-full max-w-xl rounded-3xl border border-cyan-300/20 bg-[#0d1118] p-6 shadow-[0_30px_100px_rgba(0,0,0,.65)] sm:p-8">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-300/25 bg-cyan-300/10 text-xl text-cyan-200" aria-hidden="true">↻</div>
          <h1 className="text-xl font-semibold text-white">A interface precisa ser recarregada</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            O RoboVoice protegeu a tela em vez de deixá-la branca. Seus perfis, histórico e personalização continuam preservados.
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={this.reload} className="min-h-12 rounded-xl bg-cyan-300 px-4 text-sm font-bold text-slate-950 transition hover:bg-cyan-200">
              Recarregar interface
            </button>
            <button type="button" onClick={() => void this.refreshRuntime()} disabled={this.state.refreshing} className="min-h-12 rounded-xl border border-white/12 bg-white/5 px-4 text-sm font-semibold text-slate-200 transition hover:bg-white/10 disabled:opacity-60">
              {this.state.refreshing ? 'Atualizando…' : 'Atualizar arquivos do app'}
            </button>
          </div>
          <details className="mt-5 rounded-xl border border-white/8 bg-black/20 px-3 py-2 text-[11px] text-slate-500">
            <summary className="cursor-pointer font-medium text-slate-400">Detalhe técnico</summary>
            <p className="mt-2 break-words font-mono">{this.state.error.message || 'Erro inesperado de renderização.'}</p>
          </details>
        </section>
      </main>
    );
  }
}
