import { AudioCore, decodeAudioCore } from './audioCore';

let activeCore: AudioCore | null = null;
let loading: Promise<AudioCore | null> | undefined;

export function loadBrowserAudioCore(): Promise<AudioCore | null> {
  loading ??= import('./audioCoreBinary')
    .then(async ({ AUDIO_CORE_BASE64 }) => {
      activeCore = new AudioCore(await WebAssembly.compile(decodeAudioCore(AUDIO_CORE_BASE64)));
      return activeCore;
    })
    .catch(() => null);
  return loading;
}

export function getBrowserAudioCore(): AudioCore | null {
  return activeCore;
}
