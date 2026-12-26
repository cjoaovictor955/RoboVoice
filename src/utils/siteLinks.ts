import { isLoopbackHostname } from './voiceRuntime';

export const PUBLIC_SITE_URL = 'https://cjoaovictor955.github.io/RoboVoice/';
export const REPOSITORY = 'https://github.com/cjoaovictor955/RoboVoice';
export const WINDOWS_URL = REPOSITORY + '/releases/latest/download/RoboVoice-Windows-x64.zip';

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
