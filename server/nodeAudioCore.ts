import { readFileSync } from 'node:fs';
import { AudioCore } from '../src/utils/audioCore';

let core: AudioCore | null | undefined;

export function getNodeAudioCore(): AudioCore | null {
  if (core === undefined) {
    try {
      core = new AudioCore(new WebAssembly.Module(readFileSync('audio-core/audio-core.wasm')));
    } catch {
      core = null;
    }
  }
  return core;
}
