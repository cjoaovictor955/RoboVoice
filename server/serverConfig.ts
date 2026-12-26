export const DEFAULT_SERVER_HOST = '127.0.0.1';

/**
 * Mantém o servidor restrito à máquina local por padrão. A exposição em outra
 * interface exige uma configuração explícita, por exemplo HOST=0.0.0.0.
 */
export function resolveServerHost(configuredHost: unknown): string {
  if (typeof configuredHost !== 'string') return DEFAULT_SERVER_HOST;
  return configuredHost.trim() || DEFAULT_SERVER_HOST;
}

export function formatServerAddress(host: string, port: number): string {
  const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${urlHost}:${port}`;
}
