import React, { useEffect, useId, useRef, useState } from 'react';
import {
  X,
  Download,
  Music,
  Check,
  FileCode,
  FileAudio,
  Zap,
} from 'lucide-react';
import { AvatarProfile, AudioFilterType, TTSEngineType } from '../types';
import {
  audioBufferToMp3Blob,
  audioBufferToWavBlob,
  audioBlobToBuffer,
  applyAudioFilter,
  generateRoboticAudioBuffer,
  playRobotBeep,
} from '../utils/audioExporter';
import {
  GROQ_MAX_TOTAL_CHARS,
  synthesizeGroqAudio,
  synthesizeOpenAIAudio,
  synthesizeElevenLabsAudio,
  synthesizeAzureAudio,
} from '../utils/ttsService';
import confetti from 'canvas-confetti';
import type { GroqCredential, GroqCredentialAttemptState } from '../utils/groqCredentials';
import { lockBodyScroll } from '../utils/modalAccessibility';

interface AudioExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  text: string;
  profile: AvatarProfile;
  pitch: number;
  rate: number;
  audioFilter: AudioFilterType;
  ttsEngine?: TTSEngineType;
  groqCredentials?: GroqCredential[];
  onGroqCredentialStateChange?: (state: GroqCredentialAttemptState) => void;
  groqVoice?: string;
  groqModel?: string;
  openaiApiKey?: string;
  openaiVoice?: string;
  openaiModel?: string;
  elevenlabsApiKey?: string;
  elevenlabsVoiceId?: string;
  elevenlabsModelId?: string;
  azureApiKey?: string;
  azureRegion?: string;
  azureVoice?: string;
}

export const AudioExportModal: React.FC<AudioExportModalProps> = ({
  isOpen,
  onClose,
  text,
  profile,
  pitch,
  rate,
  audioFilter: initialFilter,
  ttsEngine = 'webspeech',
  groqCredentials = [],
  onGroqCredentialStateChange,
  groqVoice = 'autumn',
  groqModel = 'canopylabs/orpheus-v1-english',
  openaiApiKey = '',
  openaiVoice = 'alloy',
  openaiModel = 'tts-1',
  elevenlabsApiKey = '',
  elevenlabsVoiceId = '21m00Tcm4TlvDq8ikWAM',
  elevenlabsModelId = 'eleven_flash_v2_5',
  azureApiKey = '',
  azureRegion = 'brazilsouth',
  azureVoice = 'pt-BR-FranciscaNeural',
}) => {
  const [selectedFormat, setSelectedFormat] = useState<'mp3' | 'wav' | 'json'>('mp3');
  const [exportFilter, setExportFilter] = useState<AudioFilterType>(initialFilter || 'natural');
  const [isExporting, setIsExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setExportFilter(initialFilter || 'natural');
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [initialFilter, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocusedElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlockBodyScroll = lockBodyScroll();
    const focusFrame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    });

    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      window.cancelAnimationFrame(focusFrame);
      unlockBodyScroll();
      if (previouslyFocusedElement?.isConnected) {
        previouslyFocusedElement.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !isExporting) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]',
      ) || []).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isExporting, isOpen, onClose]);

  if (!isOpen) return null;
  const overLimit = ttsEngine === 'groq' && selectedFormat !== 'json'
    && Array.from(text.trim()).length > GROQ_MAX_TOTAL_CHARS;

  const convertAiAudio = async (source: Blob, format: 'mp3' | 'wav'): Promise<{ blob: Blob; extension: 'mp3' | 'wav' }> => {
    const decoded = await audioBlobToBuffer(source);
    const processed = await applyAudioFilter(decoded, exportFilter);
    if (format === 'wav') return { blob: await audioBufferToWavBlob(processed), extension: 'wav' };

    const encoded = await audioBufferToMp3Blob(processed, 192);
    if (encoded.type.includes('wav')) return { blob: encoded, extension: 'wav' };
    return { blob: encoded, extension: 'mp3' };
  };

  const handleExport = async () => {
    if (isExporting || successMessage || overLimit) return;
    try {
      setIsExporting(true);
      setErrorMessage(null);
      playRobotBeep('click');

      const timestamp = Date.now();
      const sanitizedName = profile.name.replace(/[^a-zA-Z0-9_-]/g, '');
      let exportedFormat: 'mp3' | 'wav' | 'json' = selectedFormat;

      if (selectedFormat === 'json') {
        // Export Timed Transcript
        const words = text.trim().split(/\s+/).filter(Boolean);
        const jsonContent = {
          app: 'RoboVoice Studio',
          timestamp: new Date().toISOString(),
          profile: {
            name: profile.name,
            eyeStyle: profile.eyeStyle,
            mouthStyle: profile.mouthStyle,
            pitch,
            rate,
            filter: exportFilter,
          },
          text,
          words: words.map((w, idx) => ({
            index: idx,
            word: w,
            estimatedStartSec: Number(((idx * 0.38) / rate).toFixed(3)),
          })),
        };

        const blob = new Blob([JSON.stringify(jsonContent, null, 2)], {
          type: 'application/json',
        });
        triggerDownload(blob, `robovoice-${sanitizedName}-${timestamp}.json`);
      } else {
        let finalBlob: Blob | null = null;
        let ext = selectedFormat;

        if (ttsEngine === 'groq') {
          const sourceBlob = await synthesizeGroqAudio({
            credentials: groqCredentials,
            onCredentialStateChange: onGroqCredentialStateChange,
            model: groqModel,
            voice: groqVoice,
            input: text,
            speed: rate,
          });
          const converted = await convertAiAudio(sourceBlob, selectedFormat);
          finalBlob = converted.blob;
          ext = converted.extension;
          exportedFormat = converted.extension;
        } else if (ttsEngine === 'azure') {
          const sourceBlob = await synthesizeAzureAudio({
            apiKey: azureApiKey,
            region: azureRegion,
            voice: azureVoice,
            input: text,
            speed: rate,
          });
          const converted = await convertAiAudio(sourceBlob, selectedFormat);
          finalBlob = converted.blob;
          ext = converted.extension;
          exportedFormat = converted.extension;
        } else if (ttsEngine === 'openai') {
          const sourceBlob = await synthesizeOpenAIAudio({
            apiKey: openaiApiKey,
            model: openaiModel,
            voice: openaiVoice,
            input: text,
            speed: rate,
          });
          const converted = await convertAiAudio(sourceBlob, selectedFormat);
          finalBlob = converted.blob;
          ext = converted.extension;
          exportedFormat = converted.extension;
        } else if (ttsEngine === 'elevenlabs') {
          const sourceBlob = await synthesizeElevenLabsAudio({
            apiKey: elevenlabsApiKey,
            voiceId: elevenlabsVoiceId,
            modelId: elevenlabsModelId,
            text,
          });
          const converted = await convertAiAudio(sourceBlob, selectedFormat);
          finalBlob = converted.blob;
          ext = converted.extension;
          exportedFormat = converted.extension;
        } else {
          // Generate Audio Buffer with Formant Synthesis & Applied Audio Filters
          const audioBuffer = await generateRoboticAudioBuffer(text, pitch, rate, exportFilter);

          if (selectedFormat === 'mp3') {
            finalBlob = await audioBufferToMp3Blob(audioBuffer, 192);
            ext = finalBlob.type.includes('wav') ? 'wav' : 'mp3';
            exportedFormat = ext;
          } else {
            finalBlob = await audioBufferToWavBlob(audioBuffer);
            ext = 'wav';
          }
        }

        if (finalBlob) {
          triggerDownload(finalBlob, `robovoice-${sanitizedName}-${timestamp}.${ext}`);
        }
      }

      playRobotBeep('success');
      if (!window.matchMedia('(prefers-reduced-motion: reduce), (pointer: coarse), (max-width: 768px)').matches) {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.7 },
        });
      }

      setSuccessMessage(`Arquivo ${exportedFormat.toUpperCase()} exportado com sucesso!`);
      closeTimer.current = window.setTimeout(onClose, 1600);
    } catch (err: unknown) {
      console.error('Export error:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao exportar áudio.');
    } finally {
      setIsExporting(false);
    }
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative my-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto bg-[#0D0D10] border border-white/10 rounded-3xl p-4 sm:p-8 shadow-2xl flex flex-col gap-4 sm:gap-6"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/5 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                Exportar Áudio & Transcrição
              </h3>
              <p id={descriptionId} className="text-xs text-slate-400">
                Gere arquivos de áudio (.MP3 / .WAV) ou roteiro (.JSON)
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={isExporting}
            aria-label="Fechar janela de exportação"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Engine Banner */}
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/5 border border-white/5 text-xs text-slate-300">
          <Zap className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Motor selecionado: <b className="text-white capitalize">{ttsEngine}</b>
            {ttsEngine === 'groq' && ` (Voz: ${groqVoice})`}
            {ttsEngine === 'openai' && ` (Voz: ${openaiVoice})`}
          </span>
        </div>

        {/* Format Selection */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-mono text-slate-400 uppercase tracking-widest">
            Formato de arquivo
          </span>
          <div role="group" aria-label="Formato de arquivo" className="grid grid-cols-3 gap-2">
            {/* MP3 */}
            <button
              type="button"
              onClick={() => { setSelectedFormat('mp3'); setErrorMessage(null); }}
              aria-pressed={selectedFormat === 'mp3'}
              disabled={isExporting || !!successMessage}
              className={`flex flex-col items-center justify-center px-1 py-3 rounded-2xl border text-center transition-all cursor-pointer ${
                selectedFormat === 'mp3'
                  ? 'bg-cyan-500/10 border-cyan-400 text-cyan-300 ring-1 ring-cyan-400/30'
                  : 'bg-white/5 border-white/5 text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <FileAudio className="w-6 h-6 mb-1.5" />
              <span className="text-xs font-bold font-mono">.MP3</span>
              <span className="text-[10px] text-slate-500">192 kbps</span>
            </button>

            {/* WAV */}
            <button
              type="button"
              onClick={() => { setSelectedFormat('wav'); setErrorMessage(null); }}
              aria-pressed={selectedFormat === 'wav'}
              disabled={isExporting || !!successMessage}
              className={`flex flex-col items-center justify-center px-1 py-3 rounded-2xl border text-center transition-all cursor-pointer ${
                selectedFormat === 'wav'
                  ? 'bg-cyan-500/10 border-cyan-400 text-cyan-300 ring-1 ring-cyan-400/30'
                  : 'bg-white/5 border-white/5 text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <Music className="w-6 h-6 mb-1.5" />
              <span className="text-xs font-bold font-mono">.WAV</span>
              <span className="text-[10px] text-slate-400">PCM 16 bits</span>
            </button>

            {/* JSON Transcript */}
            <button
              type="button"
              onClick={() => { setSelectedFormat('json'); setErrorMessage(null); }}
              aria-pressed={selectedFormat === 'json'}
              disabled={isExporting || !!successMessage}
              className={`flex flex-col items-center justify-center px-1 py-3 rounded-2xl border text-center transition-all cursor-pointer ${
                selectedFormat === 'json'
                  ? 'bg-cyan-500/10 border-cyan-400 text-cyan-300 ring-1 ring-cyan-400/30'
                  : 'bg-white/5 border-white/5 text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <FileCode className="w-6 h-6 mb-1.5" />
              <span className="text-xs font-bold font-mono">.JSON</span>
              <span className="text-[10px] text-slate-400">Roteiro</span>
            </button>
          </div>
        </div>

        {/* Error Feedback */}
        {(errorMessage || overLimit) && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs [overflow-wrap:anywhere]">
            {overLimit ? `Reduza o texto para até ${GROQ_MAX_TOTAL_CHARS} caracteres ou baixe o roteiro JSON.` : errorMessage}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting || !!successMessage || overLimit || !text.trim()}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-bold text-xs shadow-[0_0_15px_rgba(6,182,212,0.4)] disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer"
          >
            {isExporting ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                Renderizando Áudio...
              </>
            ) : successMessage ? (
              <>
                <Check className="w-4 h-4" />
                Concluído!
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                Baixar {selectedFormat.toUpperCase()}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
