import type { AudioCore } from './audioCore';

let activeCore: AudioCore | null = null;
let loading: Promise<AudioCore | null> | undefined;

export function loadBrowserAudioCore(): Promise<AudioCore | null> {
  if (typeof WebAssembly === 'undefined') return Promise.resolve(null);
  // A primeira tela não precisa analisar o adaptador de memória do WASM.
  loading ??= Promise.all([import('./audioCore'), import('./audioCoreBinary')])
    .then(async ([{ AudioCore, decodeAudioCore }, { AUDIO_CORE_BASE64 }]) => {
      activeCore = new AudioCore(await WebAssembly.compile(decodeAudioCore(AUDIO_CORE_BASE64)));
      return activeCore;
    })
    .catch(() => null);
  return loading;
}

export function getBrowserAudioCore(): AudioCore | null {
  return activeCore;
}

// Uma ação de voz pode antecipar o carregamento. O trabalho especulativo
// só começa depois de montada a primeira tela interativa.
export function prepareAudioCore() {
  if (loading || typeof WebAssembly === 'undefined') return;
  const warm = () => { void loadBrowserAudioCore(); };
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(warm, { timeout: 2200 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(warm, 400);
  return () => clearTimeout(id);
}
