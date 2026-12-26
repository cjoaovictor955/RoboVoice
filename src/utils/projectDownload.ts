export type ProjectDownloadStage = 'pending' | 'preparing' | 'streaming' | 'complete' | 'error';

export interface ProjectDownloadRequest {
  id: string;
  url: string;
  statusUrl: string;
}

export interface ProjectDownloadResult {
  filename: string;
  revision: string;
  version: string;
  generatedAt: string;
}

export interface LocalProjectDownloadResult extends ProjectDownloadResult {
  savedPath: string;
  bytes: number;
}

interface ProjectDownloadStatus extends Partial<ProjectDownloadResult> {
  state: ProjectDownloadStage;
  error?: string;
}

interface MonitorProjectDownloadOptions {
  signal?: AbortSignal;
  onProgress?: (stage: ProjectDownloadStage) => void;
  timeoutMs?: number;
}

const REQUEST_ID_PATTERN = /^[a-z0-9-]{12,80}$/iu;
export const PROJECT_DOWNLOAD_PATH = '/api/project/source.zip';

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

export function createProjectDownloadRequest(now = Date.now()): ProjectDownloadRequest {
  const id = createRequestId();
  const query = new URLSearchParams({ fresh: String(now), requestId: id });
  return {
    id,
    url: `${PROJECT_DOWNLOAD_PATH}?${query.toString()}`,
    statusUrl: `/api/project/source-status/${encodeURIComponent(id)}`,
  };
}

export function canSaveProjectToLocalDownloads(location: Pick<Location, 'hostname' | 'protocol'>): boolean {
  const hostname = location.hostname.toLowerCase();
  return (location.protocol === 'http:' || location.protocol === 'https:')
    && (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1');
}

export async function saveProjectToLocalDownloads(signal?: AbortSignal): Promise<LocalProjectDownloadResult> {
  let response: Response;
  try {
    response = await fetch('/api/project/save-local', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'X-RoboVoice-Local-Action': 'save-project' },
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('O servidor local não está acessível para salvar o ZIP.');
  }

  const payload = await response.json().catch(() => null) as Partial<LocalProjectDownloadResult> & { error?: string } | null;
  if (!response.ok) {
    throw new Error(payload?.error || 'Não foi possível salvar o ZIP na pasta Downloads.');
  }
  if (
    typeof payload?.filename !== 'string'
    || typeof payload.revision !== 'string'
    || typeof payload.version !== 'string'
    || typeof payload.generatedAt !== 'string'
    || typeof payload.savedPath !== 'string'
    || typeof payload.bytes !== 'number'
    || payload.bytes <= 0
  ) {
    throw new Error('O servidor não confirmou onde o ZIP foi salvo.');
  }
  return payload as LocalProjectDownloadResult;
}

function isProjectDownloadStatus(value: unknown): value is ProjectDownloadStatus {
  if (!value || typeof value !== 'object') return false;
  const state = (value as { state?: unknown }).state;
  return state === 'pending'
    || state === 'preparing'
    || state === 'streaming'
    || state === 'complete'
    || state === 'error';
}

function wait(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Operação cancelada.', 'AbortError'));
      return;
    }

    const timer = window.setTimeout(resolve, delayMs);
    signal?.addEventListener('abort', () => {
      window.clearTimeout(timer);
      reject(new DOMException('Operação cancelada.', 'AbortError'));
    }, { once: true });
  });
}

/**
 * O link real inicia o download no mesmo clique do usuário. Esta função apenas
 * acompanha o preparo no servidor, sem converter o ZIP em blob nem tentar um
 * clique artificial tardio — ambos são bloqueados por vários tablets e WebViews.
 */
export async function monitorProjectDownload(
  request: ProjectDownloadRequest,
  options: MonitorProjectDownloadOptions = {},
): Promise<ProjectDownloadResult> {
  if (!REQUEST_ID_PATTERN.test(request.id)) throw new Error('O identificador do download é inválido.');

  const timeoutMs = Math.max(10_000, options.timeoutMs ?? 120_000);
  const deadline = Date.now() + timeoutMs;
  let lastStage: ProjectDownloadStage | null = null;

  while (Date.now() < deadline) {
    let response: Response;
    try {
      response = await fetch(`${request.statusUrl}?fresh=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new Error('O servidor local não está acessível para preparar o ZIP.');
    }

    if (!response.ok) throw new Error('Não foi possível acompanhar a preparação do ZIP.');

    const status = await response.json().catch(() => null) as unknown;
    if (!isProjectDownloadStatus(status)) {
      throw new Error('O servidor devolveu um estado inválido para o download.');
    }

    if (status.state !== lastStage) {
      lastStage = status.state;
      options.onProgress?.(status.state);
    }

    if (status.state === 'error') {
      throw new Error(status.error || 'Não foi possível preparar o arquivo ZIP do projeto.');
    }

    if (status.state === 'complete') {
      if (
        typeof status.filename !== 'string'
        || typeof status.revision !== 'string'
        || typeof status.version !== 'string'
        || typeof status.generatedAt !== 'string'
      ) {
        throw new Error('O servidor não confirmou os dados finais do ZIP.');
      }
      return {
        filename: status.filename,
        revision: status.revision,
        version: status.version,
        generatedAt: status.generatedAt,
      };
    }

    await wait(400, options.signal);
  }

  throw new Error('O download não começou. Use o link “Download direto” para tentar novamente.');
}
