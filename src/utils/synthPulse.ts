import type { AudioCore } from './audioCore';

export interface SynthSettings {
  frames: number;
  syllables: number;
  period: number;
  baseHz: number;
}

export const SYNTH_BLOCK = 131_072;
const RATE = 44_100;
const FORMANTS = [500, 850, 1400, 2100, 700];

// Compute the coefficients once per pulse, outside the sample loop. The
// bandpass has a unity peak and Q=4, matching the Web Audio graph.
export function renderPulses(core: AudioCore, settings: SynthSettings, block: Float32Array, index: number) {
  const { frames, syllables, period, baseHz } = settings;
  const duration = period * 0.82;
  const params = new Float64Array(8);
  let written = 0;
  while (index < syllables) {
    const start = Math.ceil(index * period);
    const end = index + 1 === syllables ? frames : Math.ceil((index + 1) * period);
    const size = end - start;
    if (written + size > block.length) break;
    const inflection = Math.sin(index / syllables * Math.PI) * 15;
    const frequency = baseHz + inflection;
    const target = Math.max(40, baseHz * 0.95 + inflection);
    const omega = 2 * Math.PI * FORMANTS[index % FORMANTS.length] / RATE;
    const alpha = Math.sin(omega) / 8;
    params[0] = frequency / RATE;
    params[1] = (target / frequency) ** (1 / duration);
    params[2] = (0.001 / 0.35) ** (1 / (duration - 882));
    params[3] = alpha / (1 + alpha);
    params[4] = -2 * Math.cos(omega) / (1 + alpha);
    params[5] = (1 - alpha) / (1 + alpha);
    params[6] = index * period;
    params[7] = duration;
    core.synthPulse(block.subarray(written, written + size), params);
    written += size;
    index++;
  }
  if (!written) throw new RangeError('Duração de pulso inválida.');
  return { index, written };
}
