import type { AudioCore } from './audioCore';

export interface SynthSettings {
  frames: number;
  syllables: number;
  period: number;
  baseHz: number;
}

export const SYNTH_BLOCK = 131_072;

export function renderPulses(core: AudioCore, settings: SynthSettings, block: Float32Array, index: number) {
  const { frames, syllables, period, baseHz } = settings;
  return core.synthBlock(block, frames, syllables, index, period, baseHz);
}
