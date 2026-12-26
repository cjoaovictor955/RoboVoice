export type RoboVoiceRuntimeMode = 'portable-file' | 'installed' | 'web';

export function isGitHubPages(): boolean {
  return typeof window !== 'undefined' && /(^|\.)github\.io\.?$/iu.test(window.location.hostname);
}

export function isDesktopApp(): boolean {
  return typeof window !== 'undefined' && window.location.origin === 'http://127.0.0.1:48763';
}

export function getRoboVoiceRuntimeMode(): RoboVoiceRuntimeMode {
  if (typeof window === 'undefined') return 'web';
  if (window.location.protocol === 'file:') return 'portable-file';
  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) return 'installed';
  return 'web';
}

export function isPortableFileRuntime(): boolean {
  return getRoboVoiceRuntimeMode() === 'portable-file';
}
