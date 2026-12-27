import './AudioExportModal.css';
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
  timedTranscript,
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
import { countCharacters } from '../utils/studioText';
import { loadBrowserAudioCore } from '../utils/browserAudioCore';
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
    && countCharacters(text.trim()) > GROQ_MAX_TOTAL_CHARS;

  const renderAudio = async () => {
    const input = { input: text, speed: rate };
    let source: Blob;
    switch (ttsEngine) {
      case 'groq':
        source = await synthesizeGroqAudio({
          ...input, credentials: groqCredentials, onCredentialStateChange: onGroqCredentialStateChange,
          model: groqModel, voice: groqVoice,
        });
        break;
      case 'azure':
        source = await synthesizeAzureAudio({ ...input, apiKey: azureApiKey, region: azureRegion, voice: azureVoice });
        break;
      case 'openai':
        source = await synthesizeOpenAIAudio({ ...input, apiKey: openaiApiKey, model: openaiModel, voice: openaiVoice });
        break;
      case 'elevenlabs':
        source = await synthesizeElevenLabsAudio({
          text, apiKey: elevenlabsApiKey, voiceId: elevenlabsVoiceId, modelId: elevenlabsModelId,
        });
        break;
      case 'webspeech':
        return generateRoboticAudioBuffer(text, pitch, rate, exportFilter);
    }
    return applyAudioFilter(await audioBlobToBuffer(source), exportFilter);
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

      let blob: Blob;
      if (selectedFormat === 'json') {
        const { name, eyeStyle, mouthStyle } = profile;
        blob = timedTranscript({
          app: 'RoboVoice Studio',
          timestamp: new Date().toISOString(),
          profile: { name, eyeStyle, mouthStyle, pitch, rate, filter: exportFilter },
          text,
        }, await loadBrowserAudioCore());
      } else {
        const buffer = await renderAudio();
        blob = selectedFormat === 'mp3' ? await audioBufferToMp3Blob(buffer, 192) : await audioBufferToWavBlob(buffer);
        exportedFormat = blob.type.includes('wav') ? 'wav' : 'mp3';
      }
      triggerDownload(blob, `robovoice-${sanitizedName}-${timestamp}.${exportedFormat}`);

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
    <div className="rv-export-backdrop animate-fade-in">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="rv-export-dialog"
      >
        {/* Header */}
        <div className="rv-export-header">
          <div className="flex items-center gap-3">
            <div className="rv-export-icon">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="rv-export-title">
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
            className="rv-export-close"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Engine Banner */}
        <div className="rv-export-note">
          <Zap className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Motor selecionado: <b className="text-white capitalize">{ttsEngine}</b>
            {ttsEngine === 'groq' && ` (Voz: ${groqVoice})`}
            {ttsEngine === 'openai' && ` (Voz: ${openaiVoice})`}
          </span>
        </div>

        {/* Format Selection */}
        <div className="flex flex-col gap-2">
          <span className="rv-export-heading">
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
          <div role="alert" className="rv-export-error">
            {overLimit ? `Reduza o texto para até ${GROQ_MAX_TOTAL_CHARS} caracteres ou baixe o roteiro JSON.` : errorMessage}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="rv-export-cancel"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting || !!successMessage || overLimit || !text.trim()}
            className="rv-export-submit"
          >
            {isExporting ? (
              <>
                <div className="rv-export-spinner" />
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
