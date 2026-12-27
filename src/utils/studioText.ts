import { getBrowserAudioCore } from './browserAudioCore';
import { countCharacters as countFallback } from './groqConfig';

// Para o texto comum, length já dá a resposta sem copiar para a memória WASM.
export function countCharacters(text: string, core = getBrowserAudioCore()) {
  if (!/[\ud800-\udbff]/.test(text)) return text.length;
  return (text.length >= 256 && core ? core.scanText(text, text.length)?.count : null) ?? countFallback(text);
}

// Um estado por editor. Verifique o trecho que não mudou antes de usar o
// delta. Seleções, colagem e composição arbitrária seguem pela leitura completa.
export function createDraftCounter() {
  let previous = '', count = 0;
  return (text: string, core = getBrowserAudioCore()) => {
    if (!/[\ud800-\udbff]/.test(text)) {
      previous = '';
      return text.length;
    }
    if (!core || text.length < 256 || text.length > 131_072) {
      previous = '';
      return countFallback(text);
    }
    const adding = text.length > previous.length;
    const larger = adding ? text : previous, smaller = adding ? previous : text;
    const length = larger.length - smaller.length;
    let delta;
    if (length <= 2) {
      if (larger.slice(0, smaller.length) === smaller) {
        if (!length) return count;
        delta = core.studioDelta(larger, smaller.length, length);
      } else if (length && larger.slice(length) === smaller) {
        delta = core.studioDelta(larger, 0, length);
      }
    }
    count = delta == null ? countCharacters(text, core) : count + (adding ? delta : -delta);
    previous = text;
    return count;
  };
}

export function studioWords(text: string, core = getBrowserAudioCore()) {
  const native = text.length >= 256 && core ? core.studioWords(text) : null;
  return native ?? text.trim().split(/\s+/u).filter(Boolean);
}

export function planRecording(text: string, pitch: number, rate: number, core = getBrowserAudioCore()) {
  const native = core?.recording(text, pitch, rate);
  if (native) return native;
  const words = text.match(/\S+/gu)?.length ?? 0;
  const seconds = Math.max(0.6, (words * 0.38 + text.length * 0.04) / Math.max(0.5, rate));
  const syllables = Math.max(1, Math.round(text.length / 3));
  return {
    frames: Math.floor(seconds * 44100), syllables,
    duration: seconds / syllables, period: seconds / syllables * 44100, baseHz: 120 * pitch,
  };
}
