import { getBrowserAudioCore, loadBrowserAudioCore } from './browserAudioCore';
import { selectRecordingMimeType } from './groqVoiceChat';
import {
  BrowserSpeechRecognition,
  describeBrowserRecognitionError,
  readBrowserSpeechTranscript,
} from './tabletVoice';
import { MicrophoneActivity } from './voiceAnalysis';
import { canUseLiveMicrophoneMeter, describeMicrophoneAccessError } from './voiceRuntime';

export type CaptureStage = 'acquiring' | 'listening' | 'ready' | 'transcribing';

interface CaptureOptions {
  manual: boolean;
  recognition?: new () => BrowserSpeechRecognition;
  onStage: (stage: CaptureStage) => void;
  onLevel: (level: number) => void;
  onResult: (result: string | Blob) => void;
  onError: (message: string) => void;
  onSilence: () => void;
}

const MAX_RECORDING_MS = 35_000;
const ACQUIRE_TIMEOUT_MS = 20_000;
const STOP_TIMEOUT_MS = 3_000;

// Uma captura é dona dos recursos do microfone até concluir, falhar ou ser
// cancelada. No modo manual o fim da gravação não autoriza o envio.
export class VoiceCapture {
  private phase: CaptureStage | 'new' | 'closed' = 'new';
  private timer?: ReturnType<typeof setTimeout>;
  private releaseSource?: () => void;
  private stopSource?: () => void;
  private pending: string | Blob | null = null;
  private sending = false;

  constructor(private readonly options: CaptureOptions) {}

  start() {
    if (this.phase !== 'new') return;
    this.stage('acquiring');
    this.timer = setTimeout(() => this.fail('O microfone não abriu. Confira a permissão e tente novamente.'), ACQUIRE_TIMEOUT_MS);
    if (this.options.recognition) {
      try {
        this.recognize(new this.options.recognition());
      } catch {
        this.fail('Não consegui iniciar a escuta. Confira se o microfone está livre e tente novamente.');
      }
    } else {
      void this.record();
    }
  }

  send() {
    if (this.pending !== null) {
      const result = this.pending;
      this.cancel();
      this.options.onResult(result);
    } else if (this.phase === 'listening') {
      this.sending = true;
      this.stop();
    }
  }

  cancel() {
    this.phase = 'closed';
    this.pending = null;
    this.release();
  }

  private stage(phase: CaptureStage) {
    this.phase = phase;
    this.options.onStage(phase);
  }

  private release() {
    clearTimeout(this.timer);
    this.stopSource = undefined;
    this.releaseSource?.();
    this.releaseSource = undefined;
  }

  private fail(message: string) {
    if (this.phase === 'closed') return;
    this.cancel();
    this.options.onError(message);
  }

  private listening() {
    if (this.phase !== 'acquiring') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), MAX_RECORDING_MS);
    this.stage('listening');
  }

  private stop() {
    if (this.phase !== 'listening') return;
    this.stage('transcribing');
    clearTimeout(this.timer);
    this.stopSource?.();
  }

  private complete(result: string | Blob | null) {
    if (this.phase === 'closed' || this.phase === 'ready') return;
    if (!result) {
      this.cancel();
      this.options.onSilence();
      return;
    }
    this.release();
    this.pending = result;
    if (this.options.manual && !this.sending) this.stage('ready');
    else this.send();
  }

  private recognize(recognition: BrowserSpeechRecognition) {
    let text = '';
    recognition.lang = 'pt-BR';
    recognition.continuous = this.options.manual;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => this.listening();
    recognition.onresult = (event) => {
      // Cada evento traz novamente todos os trechos já finalizados.
      text = readBrowserSpeechTranscript(event.results) || text;
    };
    recognition.onerror = ({ error }) => {
      if (error === 'no-speech') this.complete(text);
      else this.fail(describeBrowserRecognitionError(error) || 'A escuta foi interrompida pelo dispositivo. Tente novamente.');
    };
    recognition.onend = () => this.complete(text);
    this.stopSource = () => {
      // stop() ainda pode entregar as últimas palavras antes de onend.
      this.timer = setTimeout(() => this.complete(text), STOP_TIMEOUT_MS);
      try {
        recognition.stop();
      } catch {
        this.complete(text);
      }
    };
    this.releaseSource = () => {
      recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        // Alguns navegadores rejeitam abort() quando o serviço já encerrou.
      }
    };
    recognition.start();
  }

  private async acquire() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (this.phase !== 'acquiring' || (name !== 'OverconstrainedError'
        && name !== 'ConstraintNotSatisfiedError' && !(error instanceof TypeError))) throw error;
      return navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }

  private async record() {
    let stream: MediaStream;
    try {
      stream = await this.acquire();
    } catch (error) {
      if (this.phase === 'closed') return;
      this.fail(describeMicrophoneAccessError(error instanceof DOMException ? error.name : '', {
        secureContext: window.isSecureContext, hostname: window.location.hostname,
      }));
      return;
    }
    const tracks = stream.getTracks();
    const closeTracks = () => tracks.forEach((track) => {
      track.onended = null;
      track.stop();
    });
    if (this.phase !== 'acquiring') {
      closeTracks(); // Uma permissão concedida depois de cancelar ainda devolve um stream.
      return;
    }
    this.releaseSource = closeTracks;
    try {
      const mimeType = selectRecordingMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      let closeMeter: (() => void) | undefined;
      let heardSpeech: boolean | undefined;
      this.releaseSource = () => {
        recorder.onstop = recorder.ondataavailable = recorder.onerror = null;
        closeMeter?.();
        closeTracks();
        chunks.length = 0;
      };
      this.stopSource = () => {
        this.timer = setTimeout(() => this.fail('A gravação não terminou. Tente novamente.'), STOP_TIMEOUT_MS);
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {
          this.fail('Não consegui finalizar a gravação. Tente novamente.');
        }
      };
      tracks.forEach((track) => {
        track.onended = () => this.fail('O microfone foi desconectado. Reconecte e tente novamente.');
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => this.fail('O navegador encontrou um erro ao gravar o microfone.');
      recorder.onstop = () => {
        if (this.phase !== 'transcribing') {
          this.fail('A gravação foi interrompida. Confira o microfone e tente novamente.');
        } else if (!chunks.length) {
          this.fail('A gravação ficou vazia. Aproxime-se do microfone e tente novamente.');
        } else if (!this.sending && heardSpeech === false) {
          this.complete(null);
        } else {
          this.complete(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }));
        }
      };
      recorder.start();
      this.listening();
      // No modo por toque não há decisão por silêncio. Evita criar um
      // AudioContext e acordar o tablet dez vezes por segundo nesse modo.
      if (!this.options.manual) {
        closeMeter = this.monitor(stream, (heard) => { heardSpeech = heard; });
      }
    } catch {
      this.fail('O navegador não conseguiu iniciar a gravação. Confira o microfone e tente novamente.');
    }
  }

  private monitor(stream: MediaStream, reportSpeech: (heard: boolean) => void) {
    let context: AudioContext | undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    const close = () => {
      clearInterval(interval);
      if (context) void context.close().catch(() => undefined);
      context = undefined;
    };
    try {
      const Context = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return close;
      context = new Context();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
      const samples = new Uint8Array(analyser.fftSize);
      const activity = new MicrophoneActivity();
      const started = performance.now();
      void loadBrowserAudioCore();
      interval = setInterval(() => {
        if (this.phase !== 'listening' || !context) return;
        const elapsed = performance.now() - started;
        if (!canUseLiveMicrophoneMeter(context.state)) {
          if (elapsed >= 12_000) this.stop();
          return;
        }
        analyser.getByteTimeDomainData(samples);
        const result = activity.sample(samples, elapsed, getBrowserAudioCore());
        reportSpeech(result !== 0);
        this.options.onLevel(activity.level);
        if (result === 2) this.stop();
      }, 100);
    } catch {
      close(); // A gravação ainda pode terminar pelo botão ou pelo limite de tempo.
    }
    return close;
  }
}
