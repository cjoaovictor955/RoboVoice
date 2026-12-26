import { AudioCore, decodeAudioCore } from '../src/utils/audioCore';
import { AUDIO_CORE_BASE64 } from '../src/utils/audioCoreBinary';

let core: AudioCore | null | undefined;

export function getNodeAudioCore(): AudioCore | null {
  if (core === undefined) {
    try {
      core = new AudioCore(new WebAssembly.Module(decodeAudioCore(AUDIO_CORE_BASE64)));
    } catch {
      core = null;
    }
  }
  return core;
}
