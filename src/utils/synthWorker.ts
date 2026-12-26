import { AudioCore, decodeAudioCore } from './audioCore';
import { renderPulses, SYNTH_BLOCK, type SynthSettings } from './synthPulse';

let core: AudioCore;
let settings: SynthSettings;
let index = 0;
// One transferable buffer shuttles between the worker and the destination.
self.onmessage = ({ data }: MessageEvent<{ binary: string; settings: SynthSettings } | ArrayBuffer>) => {
  const buffer = data instanceof ArrayBuffer ? data : new ArrayBuffer(SYNTH_BLOCK * 4);
  if (!(data instanceof ArrayBuffer)) {
    core = new AudioCore(new WebAssembly.Module(decodeAudioCore(data.binary)));
    settings = data.settings;
  }
  const result = renderPulses(core, settings, new Float32Array(buffer), index);
  index = result.index;
  self.postMessage(new Float32Array(buffer, 0, result.written), { transfer: [buffer] });
};
