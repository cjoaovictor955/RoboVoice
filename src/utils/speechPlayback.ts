import type { VisemeType } from '../types';
import type { AIAudioController } from './aiAudioPlayer';
import { getBrowserAudioCore } from './browserAudioCore';
import { estimateSpeechDurationMs, segmentSpeechText, type SpeechSegment } from './browserSpeech';
import { VISEME_TARGETS } from './phonemeEngine';
import { createSpeechPlan, prepareSpeechPlan } from './speechPlan';
import { studioWords } from './studioText';

export interface SpeechEvents {
  onSpeechStart?: (text: string, words: string[]) => void;
  onSpeechWord?: (word: string, index: number) => void;
  onSpeechFrame?: (level: number, viseme: VisemeType, progress: number) => void;
  onSpeechEnd?: () => void;
}

interface Playback extends SpeechEvents {
  text: string;
  volume: number;
  signal: AbortSignal;
}

// Once sound has started we must not repeat the answer on another provider.
export class InterruptedVoiceError extends Error {
  constructor(cause: unknown) {
    super('A reprodução foi interrompida. A resposta continua disponível no histórico da conversa.', { cause });
  }
}

export function playSpeechAudio(
  player: AIAudioController,
  blob: Blob,
  options: Playback & { provider: string; playbackRate?: number },
): Promise<number | undefined> {
  const { signal, text, volume, playbackRate, provider } = options;
  if (signal.aborted) return Promise.resolve(undefined);
  const words = studioWords(text);
  return new Promise((resolve, reject) => {
    let started = false;
    let settled = false;
    let lastWord = -1;
    const cancel = () => player.stop();
    const finish = (duration?: number, error?: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', cancel);
      options.onSpeechEnd?.();
      if (error) reject(started ? new InterruptedVoiceError(error) : error);
      else resolve(duration);
    };
    const fail = (error: unknown) => finish(undefined, error instanceof Error
      ? error : new Error(`O áudio gerado pela ${provider} não pôde ser reproduzido.`));
    const audioUrl = URL.createObjectURL(blob);
    signal.addEventListener('abort', cancel, { once: true });
    void player.play({
      audioUrl, volume, playbackRate,
      onPlay: () => {
        if (settled) return;
        started = true;
        options.onSpeechStart?.(text, words);
      },
      onFrame: (level, pose, progress) => {
        if (settled) return;
        options.onSpeechFrame?.(level, pose, progress);
        const index = Math.min(words.length - 1, Math.max(0, Math.floor(progress * words.length)));
        if (index !== lastWord && words[index]) {
          lastWord = index;
          options.onSpeechWord?.(words[index], index);
        }
      },
      onEnded: finish,
      onStopped: finish,
      onError: fail,
    }).catch((error) => {
      // A falha ao construir o elemento pode preceder a posse da URL pelo player.
      if (!settled) URL.revokeObjectURL(audioUrl);
      fail(error);
    });
  });
}

type BrowserPlayback = Playback & {
  mode: 'conversation' | 'studio';
  voice: SpeechSynthesisVoice | null;
  pitch: number;
  rate: number;
};

function conversationMotion(options: BrowserPlayback, plan: ReturnType<typeof createSpeechPlan>) {
  // [now/offset, last paint, last boundary, chunk start time, duration, offset, length]
  const clock = new Float64Array(7);
  let word = -1;
  let wordAt = 0;
  let drawnWord = -1;
  let drawn: VisemeType | undefined;
  let frame: number | undefined;
  function advance(offset: number, now: number) {
    const index = plan.indexAt(offset);
    if (index <= word || !plan.words[index]) return;
    word = index;
    wordAt = now;
    options.onSpeechWord?.(plan.words[word], word);
  }
  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    if (now - clock[1] < 33) return;
    clock[0] = now;
    if (!getBrowserAudioCore()?.runKernel('voice', clock)) {
      clock[1] = now;
      clock[0] = clock[4] && now - clock[2] >= 340
        ? clock[5] + Math.min(0.999, Math.max(0, (now - clock[3]) / clock[4])) * clock[6] : -1;
    }
    if (clock[0] === -2) return;
    if (clock[0] >= 0) advance(clock[0], now);
    const pose = clock[4] ? plan.visemeAt(word, now - wordAt) : 'REST';
    if (pose === drawn && drawnWord === word) return;
    drawn = pose;
    drawnWord = word;
    const level = pose === 'REST' ? 0.04 : Math.min(0.86, 0.22 + VISEME_TARGETS[pose].openY * 0.62);
    options.onSpeechFrame?.(level, pose, (plan.starts[word] || 0) / options.text.length);
  }
  return {
    start(chunk: SpeechSegment, index: number) {
      const now = performance.now();
      clock[2] = clock[3] = now;
      clock[4] = plan.durations?.[index] || estimateSpeechDurationMs(chunk.text, options.rate);
      clock[5] = chunk.start;
      clock[6] = chunk.text.length;
      if (frame === undefined) frame = requestAnimationFrame(draw);
      advance(chunk.start, now);
    },
    boundary(offset: number) {
      clock[2] = performance.now();
      advance(offset, clock[2]);
    },
    end() { clock[4] = 0; },
    dispose() { if (frame !== undefined) cancelAnimationFrame(frame); },
  };
}

function studioMotion(options: BrowserPlayback, plan: ReturnType<typeof createSpeechPlan>) {
  const synth = window.speechSynthesis;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fallback: ReturnType<typeof setInterval> | undefined;
  let quietUntil = 0;
  let pose: VisemeType = 'REST';
  const poses: VisemeType[] = ['AA', 'EE', 'OO', 'TH_SZ', 'FV', 'MBP'];
  const clock = { next: 0 };
  let word = 0;
  let startedAt = 0;
  function advance() {
    if (synth.paused || options.signal.aborted) return;
    const elapsed = performance.now() - startedAt;
    // Os temporizadores podem disparar uma fração de milissegundo antes
    // do previsto. Não repita o fonema recém-encerrado nessa situação.
    pose = plan.visemeAt(word, Math.max(elapsed, clock.next), clock);
    options.onSpeechFrame?.(pose === 'REST' ? 0.1 : 0.4 + Math.random() * 0.5, pose, 0);
    if (clock.next && !options.signal.aborted) timer = setTimeout(advance, clock.next - elapsed);
  }
  function start() {
    clearInterval(fallback);
    fallback = setInterval(() => {
      if (!synth.speaking) return clearInterval(fallback);
      if (synth.paused || clock.next || performance.now() < quietUntil) return;
      const omit = poses.indexOf(pose);
      const pick = Math.floor(Math.random() * (poses.length - Number(omit >= 0)));
      pose = poses[omit >= 0 && pick >= omit ? pick + 1 : pick];
      options.onSpeechFrame?.(0.3 + Math.random() * 0.6, pose, 0);
    }, 120);
  }
  function dispose() {
    clearTimeout(timer);
    clearInterval(fallback);
  }
  return {
    start,
    resume(pauseMs: number) {
      startedAt += pauseMs;
      quietUntil += pauseMs;
      start();
      if (clock.next) timer = setTimeout(advance, startedAt + clock.next - performance.now());
    },
    boundary(offset: number) {
      if (!plan.words.length) return;
      word = Math.max(0, plan.indexAt(offset));
      options.onSpeechWord?.(plan.words[word], word);
      clearTimeout(timer);
      clock.next = 0;
      startedAt = performance.now();
      quietUntil = startedAt + plan.duration(word);
      advance();
    },
    end: dispose,
    dispose,
  };
}

export function playSystemVoice(options: BrowserPlayback): Promise<void> {
  const { text, voice, volume, pitch, rate, signal, mode } = options;
  const studio = mode === 'studio';
  return new Promise((resolve, reject) => {
    if (signal.aborted || !text) return resolve();
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance !== 'function') {
      return reject(new Error('Este navegador não oferece síntese de voz em português.'));
    }
    const chunks = studio ? [{ text, start: 0 }] : segmentSpeechText(text, 280);
    if (!chunks.length) return resolve();
    let prepared: ReturnType<typeof prepareSpeechPlan>;
    let offsets: Uint16Array | undefined;
    // No Estúdio, o prazo só começa em onstart. Deixe a voz entrar na fila
    // antes de preparar o índice e aceite o WASM que terminou de carregar.
    function playbackTimeout() {
      const core = text.length >= 512 && /\S\s/u.test(text) ? getBrowserAudioCore() : null;
      prepared = prepareSpeechPlan(core, text, rate, !studio, chunks);
      const clock = prepared ?? (text.length > 16_384 ? core?.speechClock(text, rate) : null);
      offsets = clock?.offsets;
      return clock?.timeout ?? Math.min(120_000, Math.max(12_000, estimateSpeechDurationMs(text, rate) * 2 + 5_000));
    }
    let queued: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let started = false;
    let settled = false;
    let remaining = chunks.length;
    // The studio can still be loading WASM when the user presses Speak.
    let plan: ReturnType<typeof createSpeechPlan> | undefined;
    const timeline = () => plan ??= createSpeechPlan(text, rate, mode, getBrowserAudioCore(), offsets, prepared);
    let motion: ReturnType<typeof conversationMotion | typeof studioMotion> | undefined;
    const animation = () => motion ??= (studio ? studioMotion : conversationMotion)(options, timeline());

    const cancel = () => finish();
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(queued);
      clearTimeout(startGuard);
      clearTimeout(deadline);
      motion?.dispose();
      signal.removeEventListener('abort', cancel);
      // Retain queued utterances until settlement. Late browser events are
      // still callable and ignored, including events already in the task queue.
      parts.length = 0;
      if (error || signal.aborted) synth.cancel();
      if (started) options.onSpeechEnd?.();
      if (error) reject(started ? new InterruptedVoiceError(error) : error);
      else resolve();
    }
    let pausedAt: number | undefined;
    let deadlineAt = 0;
    function guardEnd(remainingMs = playbackTimeout()) {
      deadlineAt = performance.now() + remainingMs;
      deadline = setTimeout(() => finish(new Error(studio
        ? 'A voz do navegador parou de responder. Escolha outra voz brasileira ou tente novamente.'
        : 'A voz do navegador parou de responder. Selecione outra voz ou use o Azure Speech.')), remainingMs);
    }
    const parts = chunks.map((chunk, index) => {
      const part = new SpeechSynthesisUtterance(chunk.text);
      part.lang = voice?.lang.replace(/_/g, '-') || 'pt-BR';
      part.voice = voice;
      part.rate = rate;
      part.pitch = pitch;
      part.volume = volume;
      part.onstart = () => {
        if (settled) return;
        if (!started) {
          started = true;
          clearTimeout(startGuard);
          if (studio) guardEnd();
          options.onSpeechStart?.(text, timeline().words);
        }
        if (!settled) animation().start(chunk, index);
      };
      part.onboundary = (event) => {
        if (settled || pausedAt !== undefined || (event.name !== 'word' && (studio || event.name))) return;
        animation().boundary(chunk.start + event.charIndex);
      };
      if (studio) {
        part.onpause = () => {
          if (!started || settled || pausedAt !== undefined) return;
          pausedAt = performance.now();
          clearTimeout(deadline);
          motion?.end();
        };
        part.onresume = () => {
          if (settled || pausedAt === undefined) return;
          const pauseMs = performance.now() - pausedAt;
          guardEnd(Math.max(0, deadlineAt - pausedAt));
          pausedAt = undefined;
          if (motion && 'resume' in motion) motion.resume(pauseMs);
        };
      }
      part.onend = () => {
        if (settled) return;
        motion?.end();
        if (--remaining === 0) finish();
      };
      part.onerror = () => finish(new Error(studio
        ? 'A voz do navegador foi interrompida. Selecione outra voz brasileira e tente novamente.'
        : `A voz falhou no trecho ${index + 1}. Escolha outra voz e tente novamente.`));
      return part;
    });

    function enqueue() {
      try {
        for (const part of parts) {
          if (settled) break;
          synth.speak(part);
        }
      } catch {
        finish(new Error('A voz do dispositivo não iniciou.'));
      }
    }
    signal.addEventListener('abort', cancel, { once: true });
    const startGuard = setTimeout(() => finish(new Error(studio
      ? 'A voz selecionada não iniciou. Escolha outra voz brasileira e toque em falar novamente.'
      : 'A voz selecionada não iniciou no navegador.')), 4_000);
    if (!studio) guardEnd();
    if (synth.speaking || synth.pending) {
      synth.cancel();
      if (!studio) {
        queued = setTimeout(enqueue, 70);
        return;
      }
    }
    enqueue();
  });
}
