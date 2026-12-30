import { isLoopbackHostname } from './voiceRuntime';

export const PUBLIC_SITE_URL = 'https://cjoaovictor955.github.io/RoboVoice/';
export const REPOSITORY = 'https://github.com/cjoaovictor955/RoboVoice';
const version = typeof __ROBOVOICE_VERSION__ === 'string' ? __ROBOVOICE_VERSION__ : '';
// A prévia local usa a última publicação disponível para o botão do GitHub.
const downloadVersion = typeof __ROBOVOICE_DOWNLOAD_VERSION__ === 'string' ? __ROBOVOICE_DOWNLOAD_VERSION__ : version;
export const RELEASE_FILES = REPOSITORY + (downloadVersion.includes('-')
  ? '/releases/download/v' + downloadVersion + '/' : '/releases/latest/download/');
// Os instaladores têm um ciclo de publicação independente da versão web.
export const ANDROID_VERSION = '5.1.0-experimental.5';
export const WINDOWS_VERSION = '5.1.0-experimental.6';
export const WINDOWS_URL = REPOSITORY + '/releases/download/v' + WINDOWS_VERSION + '/RoboVoice-Windows-x64.zip';

export function getSiteShareUrl(location: Pick<Location, 'protocol' | 'hostname' | 'origin'>): string {
  if (
    (location.protocol !== 'http:' && location.protocol !== 'https:')
    || isLoopbackHostname(location.hostname)
    || location.hostname.startsWith('127.')
    || location.hostname === '0.0.0.0'
    || location.hostname === '[::]'
    || location.hostname === 'cjoaovictor955.github.io'
  ) return PUBLIC_SITE_URL;

  return new URL('/', location.origin).href;
}
