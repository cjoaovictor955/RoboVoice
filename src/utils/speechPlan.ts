import type { AudioCore } from './audioCore';
import { getBrowserAudioCore } from './browserAudioCore';
import { PHONEMES, wordToVisemes, type TimedViseme } from './phonemeEngine';

export function createSpeechPlan(
  text: string,
  rate: number,
  source: 'studio' | 'conversation',
  core: AudioCore | null = getBrowserAudioCore(),
) {
  const conversation = source === 'conversation';
  let batch;
  try {
    batch = core?.speechPlan(text, rate, conversation);
  } catch (error) {
    // Sem memória linear suficiente, o índice TypeScript ainda acompanha a voz.
    if (!(error instanceof RangeError)) throw error;
  }
  const words: string[] = [];
  const starts: number[] = [];
  if (batch) {
    for (const span of batch.spans) {
      const start = span & 0xffff;
      starts.push(start);
      words.push(text.slice(start, span >>> 16));
    }
  } else {
    for (const match of text.matchAll(/\S+/gu)) {
      starts.push(match.index);
      words.push(match[0]);
    }
  }
  const motion = batch?.motion;

  // Suporta eventos repetidos e fora de ordem, com índices UTF-16 do navegador.
  function indexAt(offset: number): number {
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (starts[mid] <= offset) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  function duration(index: number): number {
    const length = words[index].length;
    return conversation ? Math.max(180, Math.min(680, length * 66 / rate))
      : Math.max(160, Math.min(800, length * 70 / rate));
  }

  function visemes(index: number): TimedViseme[] {
    if (!motion) return wordToVisemes(words[index], duration(index), null);
    const sequence: TimedViseme[] = [];
    let previous = 0;
    const end = starts[index] + words[index].length;
    for (let i = starts[index]; i < end && motion[i]; i++) {
      const item = PHONEMES[motion[i] & 0xff];
      const until = motion[i] >>> 8;
      sequence.push({ viseme: item.viseme, label: item.label, durationMs: until - previous });
      previous = until;
    }
    return sequence.length ? sequence : [{ ...PHONEMES[0], durationMs: duration(index) }];
  }

  let previousIndex = -1;
  let compatible: TimedViseme[] = [];
  function visemeAt(index: number, elapsed: number) {
    if (index < 0 || index >= words.length) return 'REST';
    if (!motion) {
      if (previousIndex !== index) {
        previousIndex = index;
        compatible = visemes(index);
      }
      for (const frame of compatible) {
        elapsed -= frame.durationMs;
        if (elapsed < 0) return frame.viseme;
      }
      return 'REST';
    }
    // O Rust grava os instantes de fim. Um zero marca o restante não usado
    // da palavra. Não precisamos criar objetos nem rever fonemas vencidos.
    let lo = starts[index];
    const end = lo + words[index].length;
    let hi = end;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const value = motion[mid];
      if (value && (value >>> 8) <= elapsed) lo = mid + 1;
      else hi = mid;
    }
    return lo < end ? PHONEMES[motion[lo] & 255].viseme : 'REST';
  }

  return { words, starts, indexAt, duration, visemes, visemeAt, native: Boolean(batch) };
}
