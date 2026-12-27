import type { AudioCore } from './audioCore';
import { getBrowserAudioCore } from './browserAudioCore';
import { PHONEMES, wordToVisemes, type TimedViseme } from './phonemeEngine';

export function prepareSpeechPlan(
  core: AudioCore | null, text: string, rate: number, conversation: boolean,
  chunks?: readonly { text: string; start: number }[],
) {
  try {
    return core?.speechPlan(text, rate, conversation, chunks);
  } catch (error) {
    // A cópia do plano também pode exceder a memória disponível.
    if (!(error instanceof RangeError)) throw error;
    return null;
  }
}

export function createSpeechPlan(
  text: string,
  rate: number,
  source: 'studio' | 'conversation',
  core: AudioCore | null = getBrowserAudioCore(),
  offsets?: Uint16Array,
  prepared?: ReturnType<AudioCore['speechPlan']>,
) {
  const conversation = source === 'conversation';
  const batch = prepared === undefined ? prepareSpeechPlan(core, text, rate, conversation) : prepared;
  offsets ??= batch?.offsets;
  const words: string[] = [];
  const starts: number[] = [];
  if (batch) {
    const { spans } = batch;
    starts.length = words.length = spans.length;
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i];
      starts[i] = span & 0xffff;
      words[i] = text.slice(starts[i], span >>> 16);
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
    if (offsets && offsets.length === text.length && offsets.length) {
      if (!(offset >= 0)) return -1;
      return offsets[Math.min(Math.floor(offset), offsets.length - 1)] - 1;
    }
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
  type Clock = { next: number };

  // A conversa retorna ao repouso ao vencer o último prazo. O Estúdio
  // mantém a última pose até chegar outra palavra ou o pulso de espera.
  function visemeAt(index: number, elapsed: number, clock?: Clock) {
    if (clock) clock.next = 0;
    if (index < 0 || index >= words.length) return 'REST';
    if (!motion) {
      if (previousIndex !== index) {
        previousIndex = index;
        compatible = visemes(index);
      }
      let end = 0;
      for (let i = 0; i < compatible.length; i++) {
        end += compatible[i].durationMs;
        if (end > elapsed) {
          if (clock && i + 1 < compatible.length) clock.next = end;
          return compatible[i].viseme;
        }
      }
      return clock ? compatible[compatible.length - 1].viseme : 'REST';
    }
    // O Rust grava os prazos por palavra. Zero indica o espaço não usado.
    // Um atraso longo custa uma busca binária, sem expandir os fonemas.
    const start = starts[index];
    const end = start + words[index].length;
    let lo = start;
    let hi = end;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const value = motion[mid];
      if (value && (value >>> 8) <= elapsed) lo = mid + 1;
      else hi = mid;
    }
    if (lo === end || !motion[lo]) {
      return clock && lo > start ? PHONEMES[motion[lo - 1] & 255].viseme : 'REST';
    }
    if (clock && lo + 1 < end && motion[lo + 1]) clock.next = motion[lo] >>> 8;
    return PHONEMES[motion[lo] & 255].viseme;
  }

  return { words, starts, durations: batch?.durations, indexAt, duration, visemes, visemeAt, native: Boolean(batch) };
}
