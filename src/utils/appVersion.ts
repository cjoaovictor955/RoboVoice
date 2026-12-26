import { isGitHubPages } from './runtimeMode';

export interface AppVersion {
  version: string;
  build: string;
}

export async function fetchAppVersion(signal: AbortSignal): Promise<AppVersion> {
  const response = await fetch(isGitHubPages() ? './app-version.json' : './api/app-version', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Não foi possível consultar a versão.');
  const release = await response.json() as Partial<AppVersion> | null;
  if (typeof release?.version !== 'string' || typeof release.build !== 'string'
    || !Number.isFinite(Date.parse(release.build))) {
    throw new Error('O servidor devolveu uma versão inválida.');
  }
  return { version: release.version, build: release.build };
}
