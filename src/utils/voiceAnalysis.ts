import type { AudioCore } from './audioCore';
import type { VisemeType } from '../types';

function centeredEnergy(samples: Uint8Array): number {
  let squared = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index] - 128;
    squared += value * value;
  }
  return squared;
}

function meanBand(bins: Uint8Array, startPercent: number, endPercent: number): number {
  const start = Math.floor(bins.length * startPercent / 100);
  const end = Math.max(start + 1, Math.floor(bins.length * endPercent / 100));
  let sum = 0;
  for (let index = start; index < end; index += 1) sum += bins[index];
  return sum / (end - start);
}

function spectrumCode(bins: Uint8Array): number {
  const low = meanBand(bins, 2, 18);
  const mid = meanBand(bins, 18, 42);
  const high = meanBand(bins, 42, 72);
  if (high > mid * 1.08) return 1;
  if (low > mid * 1.22) return 2;
  if (mid > low * 1.04) return 3;
  return 0;
}

export function microphoneRms(samples: Uint8Array, core: AudioCore | null): number {
  if (samples.length === 0) return 0;
  const energy = core && samples.length <= 32_768 ? core.micEnergy(samples) : centeredEnergy(samples);
  return Math.sqrt(energy / samples.length) / 128;
}

export class MicrophoneActivity {
  private readonly state = new Float64Array([0.006, -1, 0, 0]);

  sample(samples: Uint8Array, elapsed: number, core: AudioCore | null): number {
    if (core && samples.length <= 32_768) return core.microphoneActivity(samples, this.state, elapsed);
    const rms = microphoneRms(samples, null);
    const state = this.state;
    state[3] = Math.min(1, rms * 5);
    if (state[1] < 0 && elapsed < 700 && rms < 0.025) {
      state[0] = state[0] * 0.82 + rms * 0.18;
    } else if (rms > Math.min(0.05, Math.max(0.008, state[0] * 2.2))) {
      if (state[1] < 0) state[1] = elapsed;
      state[2] = elapsed;
    }
    if (state[1] < 0) return 0;
    return elapsed - state[1] > 650 && elapsed - state[2] > 1_600 ? 2 : 1;
  }

  get level(): number {
    return this.state[3];
  }
}

const VOICE_POSES: readonly VisemeType[] = ['REST', 'EE', 'OO', 'AA', 'FV', 'TH_SZ'];

// The default frame returns the immediate candidate. A player passes its own
// six slots and clock to retain the previous pose across short transients.
export function analyseVoiceFrame(
  samples: Uint8Array,
  bins: Uint8Array,
  previousLevel: number,
  core: AudioCore | null,
  frame = new Float64Array(6),
  now = 90,
): { level: number; candidate: VisemeType } {
  const packed = core && samples.length <= 32_768 && bins.length > 0
    ? core.voiceFrame(samples, bins)
    : centeredEnergy(samples) * 4 + spectrumCode(bins);
  const rms = samples.length > 0 ? Math.sqrt(Math.floor(packed / 4) / samples.length) / 128 : 0;
  frame[0] = rms;
  frame[1] = packed % 4;
  frame[2] = now;
  frame[3] = previousLevel;
  if (!core?.runKernel('voice', frame)) {
    const target = Math.min(1, rms * 3.4);
    const level = previousLevel + (target - previousLevel) * (target > previousLevel ? 0.52 : 0.2);
    frame[3] = level;
    const pose = level <= 0.055 ? 0 : frame[1] || (level > 0.42 ? 5 : 4);
    if (pose !== frame[4] && now - frame[5] >= (pose === 0 ? 55 : 90)) {
      frame[4] = pose;
      frame[5] = now;
    }
  }
  return { level: frame[3], candidate: VOICE_POSES[frame[4]] };
}
