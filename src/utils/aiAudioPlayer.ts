import { VisemeType } from '../types';
import { getBrowserAudioCore, loadBrowserAudioCore } from './browserAudioCore';
import { analyseVoiceFrame } from './voiceAnalysis';

export interface AIAudioPlayOptions {
  audioUrl: string;
  volume: number;
  playbackRate?: number;
  onPlay?: () => void;
  onEnded?: (durationSec: number) => void;
  onError?: (error: unknown) => void;
  onFrame?: (level: number, viseme: VisemeType, progress: number) => void;
  onStopped?: () => void;
}

type BrowserWindowWithLegacyAudio = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

export class AIAudioController {
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private animId: number | null = null;
  private objectUrl: string | null = null;
  private isDestroyed = false;
  private stopCallback: (() => void) | null = null;
  private lastFrameTimestamp = 0;
  private smoothedLevel = 0;
  private currentViseme: VisemeType = 'REST';
  private lastVisemeChangeAt = 0;

  private getAudioContext(): AudioContext | null {
    if (this.audioCtx && this.audioCtx.state !== 'closed') return this.audioCtx;
    const browserWindow = window as BrowserWindowWithLegacyAudio;
    const AudioContextClass = browserWindow.AudioContext || browserWindow.webkitAudioContext;
    if (!AudioContextClass) return null;
    this.audioCtx = new AudioContextClass();
    return this.audioCtx;
  }

  /**
   * Desbloqueia a saída enquanto ainda existe um gesto direto do usuário.
   * A resposta da IA chega depois de uma requisição e, nessa altura, vários
   * navegadores já perderam a autorização temporária de reprodução automática.
   */
  public async unlock(): Promise<boolean> {
    void loadBrowserAudioCore();
    try {
      const context = this.getAudioContext();
      if (!context) return false;
      if (context.state === 'suspended') await context.resume();
      if (context.state !== 'running') return false;

      const source = context.createBufferSource();
      source.buffer = context.createBuffer(1, 1, context.sampleRate || 22_050);
      source.connect(context.destination);
      source.start(0);
      source.disconnect();
      return true;
    } catch (error) {
      console.warn('A saída de áudio ainda não pôde ser desbloqueada.', error);
      return false;
    }
  }

  public async play(options: AIAudioPlayOptions) {
    void loadBrowserAudioCore();
    this.stop();
    this.isDestroyed = false;
    this.lastFrameTimestamp = 0;
    this.smoothedLevel = 0;
    this.currentViseme = 'REST';
    this.lastVisemeChangeAt = 0;

    const audio = new Audio(options.audioUrl);
    audio.preload = 'auto';
    if (/^https?:/i.test(options.audioUrl)) audio.crossOrigin = "anonymous";
    audio.volume = Math.max(0, Math.min(1, options.volume));
    audio.playbackRate = options.playbackRate ?? 1;
    audio.preservesPitch = true;
    this.audio = audio;
    this.objectUrl = options.audioUrl.startsWith('blob:') ? options.audioUrl : null;
    this.stopCallback = options.onStopped || null;

    // Set up Web Audio API Analyser for real-time waveform & frequency lip-sync
    let pendingAnalyser: AnalyserNode | null = null;
    let pendingSource: MediaElementAudioSourceNode | null = null;
    try {
      const ctx = this.getAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            // O elemento <audio> ainda pode tocar diretamente sem o analisador.
          }
          // Durante a permissão de áudio o operador pode cancelar ou iniciar outro turno.
          if (this.audio !== audio) return;
        }

        if (ctx.state === 'running') {
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.68;
          pendingAnalyser = analyser;

          const source = ctx.createMediaElementSource(audio);
          pendingSource = source;
          source.connect(analyser);
          analyser.connect(ctx.destination);

          this.analyser = analyser;
          this.sourceNode = source;
        }
      }
    } catch (e) {
      try { pendingSource?.disconnect(); } catch {}
      try { pendingAnalyser?.disconnect(); } catch {}
      this.analyser = null;
      this.sourceNode = null;
      console.warn("Web Audio Analyser setup fallback:", e);
    }

    const frequencyData = this.analyser ? new Uint8Array(this.analyser.frequencyBinCount) : null;
    const timeData = this.analyser ? new Uint8Array(this.analyser.fftSize) : null;

    const loop = (timestamp: number) => {
      if (this.isDestroyed || this.audio !== audio) return;

      // Trinta quadros por segundo são suficientes para a boca e evitam
      // renderizações React excessivas competindo com a reprodução de áudio.
      if (!this.audio.paused && !this.audio.ended && timestamp - this.lastFrameTimestamp >= 33) {
        this.lastFrameTimestamp = timestamp;
        let level = 0;
        let dynamicViseme: VisemeType = 'REST';

        if (this.analyser && frequencyData && timeData) {
          this.analyser.getByteFrequencyData(frequencyData);
          this.analyser.getByteTimeDomainData(timeData);

          const analysis = analyseVoiceFrame(timeData, frequencyData, this.smoothedLevel, getBrowserAudioCore());
          this.smoothedLevel = analysis.level;
          level = analysis.level;
          const { candidate } = analysis;

          const minimumHoldMs = candidate === 'REST' ? 55 : 90;
          if (candidate !== this.currentViseme && timestamp - this.lastVisemeChangeAt >= minimumHoldMs) {
            this.currentViseme = candidate;
            this.lastVisemeChangeAt = timestamp;
          }
          dynamicViseme = this.currentViseme;
        } else {
          // Fallback simulation when Analyser node is unavailable
          level = 0.3 + Math.random() * 0.5;
          const visemes: VisemeType[] = ['AA', 'EE', 'OO', 'TH_SZ', 'FV'];
          dynamicViseme = visemes[Math.floor(Math.random() * visemes.length)];
        }

        const progress = this.audio.duration ? (this.audio.currentTime / this.audio.duration) : 0;
        if (options.onFrame) {
          options.onFrame(level, dynamicViseme, progress);
        }
      }

      this.animId = requestAnimationFrame(loop);
    };

    audio.onplay = () => {
      if (options.onPlay) options.onPlay();
      if (this.animId === null) this.animId = requestAnimationFrame(loop);
    };

    audio.onpause = () => {
      if (this.animId !== null) {
        cancelAnimationFrame(this.animId);
        this.animId = null;
      }
    };

    audio.onended = () => {
      const durationSec = Number.isFinite(audio.duration) ? audio.duration : 0;
      this.stop(false);
      if (options.onEnded) options.onEnded(durationSec);
    };

    audio.onerror = (e) => {
      const playbackError = audio.error
        ? new Error(`Falha ao reproduzir o áudio (código ${audio.error.code}).`)
        : e;
      this.stop(false);
      if (options.onError) options.onError(playbackError);
    };

    try {
      await audio.play();
    } catch (err) {
      if (this.audio !== audio) return;
      this.stop(false);
      const playbackError = err instanceof DOMException && err.name === 'NotAllowedError'
        ? new Error('O navegador bloqueou a reprodução automática. Toque novamente no botão de voz para liberar o áudio.')
        : err;
      if (options.onError) options.onError(playbackError);
      throw playbackError;
    }
  }

  public pause() {
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
  }

  public async resume(): Promise<void> {
    const audio = this.audio;
    if (audio?.paused) {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      if (this.audio === audio) await audio.play();
    }
  }

  public stop(notify = true) {
    const stopped = this.stopCallback;
    this.stopCallback = null;
    this.isDestroyed = true;
    if (this.animId !== null) {
      cancelAnimationFrame(this.animId);
      this.animId = null;
    }
    if (this.audio) {
      this.audio.onplay = null;
      this.audio.onpause = null;
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.pause();
      this.audio.currentTime = 0;
      this.audio.src = '';
      this.audio = null;
    }
    if (this.sourceNode) {
      try { this.sourceNode.disconnect(); } catch {}
      this.sourceNode = null;
    }
    if (this.analyser) {
      try { this.analyser.disconnect(); } catch {}
      this.analyser = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (notify) stopped?.();
  }

  public destroy() {
    this.stop();
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }

  public isPlaying(): boolean {
    return !!this.audio && !this.audio.paused && !this.audio.ended;
  }
}
