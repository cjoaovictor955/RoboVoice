import './ChatVoiceSettings.css';
import { Volume2 } from 'lucide-react';
import { GROQ_TRANSCRIPTION_MODELS } from '../utils/groqChatConfig';
import type { ChatVoiceOutputs } from './VoiceChat';

type VoiceOutput = keyof ChatVoiceOutputs;
interface Props {
  busy: boolean;
  hasGroqKey: boolean;
  transcriptionModel: string;
  setTranscriptionModel: (model: string) => void;
  browserRecognitionAvailable: boolean;
  localDemoMode: boolean;
  replyProviderLabel: string;
  outputs: ChatVoiceOutputs;
  voiceOutput: VoiceOutput;
  setVoiceOutput: (output: VoiceOutput) => void;
  azureVoice: string;
  chatTtsVoice: string;
  voiceOutputReady: boolean;
  configureOutput: () => void;
  previewBrowserVoice: () => void;
  voiceURI?: string;
  setBrowserVoiceURI: (uri: string) => void;
  portugueseVoices: SpeechSynthesisVoice[];
  voicePace: number;
  setVoicePace: (pace: number) => void;
  repeatAnswer: () => void;
  hasReply: boolean;
}

export default function ChatVoiceSettings({
  busy, hasGroqKey, transcriptionModel, setTranscriptionModel, browserRecognitionAvailable,
  localDemoMode, replyProviderLabel, outputs, voiceOutput, setVoiceOutput, azureVoice, chatTtsVoice,
  voiceOutputReady, configureOutput, previewBrowserVoice, voiceURI, setBrowserVoiceURI,
  portugueseVoices, voicePace, setVoicePace, repeatAnswer, hasReply,
}: Props) {
  return (
    <div className="space-y-4 border-t border-white/10 p-3">
      <div>
        <label htmlFor="voice-chat-transcription-model" className="rv-voice-input-label">Como entende sua voz</label>
        <select
          id="voice-chat-transcription-model"
          value={transcriptionModel}
          onChange={(event) => setTranscriptionModel(event.target.value)}
          disabled={busy || !hasGroqKey}
          className="rv-transcription"
        >
          {!hasGroqKey && <option value={transcriptionModel}>{browserRecognitionAvailable ? 'Microfone do navegador' : 'Entrada por texto'}</option>}
          {hasGroqKey && GROQ_TRANSCRIPTION_MODELS.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
        </select>
        <p className="rv-voice-input-info">{hasGroqKey ? GROQ_TRANSCRIPTION_MODELS.find((model) => model.id === transcriptionModel)?.description : browserRecognitionAvailable ? 'O reconhecimento do navegador pode usar a internet.' : 'A caixa de texto continua disponível sem configuração.'}</p>
      </div>
      <div className="rounded-xl border border-violet-400/15 bg-violet-400/[0.045] p-3">
        <p className="rv-voice-device-label">Resposta inteligente</p>
        <p className="mt-1 text-xs font-semibold text-violet-100">{localDemoMode ? 'Demonstração local · sem chave' : replyProviderLabel}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">{localDemoMode ? 'Conecte um provedor na Central da IA para conversar além da demonstração.' : 'Altere o modelo na Central da IA.'}</p>
      </div>

      <div>
        <label htmlFor="voice-chat-output" className="rv-voice-input-label">Voz da resposta</label>
        <select id="voice-chat-output" value={voiceOutput} onChange={(event) => setVoiceOutput(event.target.value as VoiceOutput)} disabled={busy} className="rv-voice-output">
          {Object.entries(outputs).map(([id, output]) => (
            <option key={id} value={id}>{id === 'azure-ptbr' ? 'Azure Neural PT-BR' : output.name}</option>
          ))}
        </select>
        <p className="rv-voice-input-info">
          {voiceOutput === 'browser-ptbr'
            ? 'A fala usa a voz do dispositivo.'
            : voiceOutput === 'azure-ptbr'
              ? `Voz ${azureVoice.replace(/^pt-BR-|Neural$/gu, '')} em português brasileiro, com áudio em MP3.`
              : voiceOutput === 'elevenlabs-flash'
                ? 'Voz multilíngue. Verifique os créditos na sua conta.'
                : `Orpheus ${chatTtsVoice} é indicado para texto em inglês. Para português, escolha uma das outras vozes.`}
        </p>
        {voiceOutput !== 'browser-ptbr' && !voiceOutputReady && (
          <button type="button" disabled={busy} onClick={configureOutput} className="rv-configure-voice">
            Configurar no Estúdio
          </button>
        )}
      </div>

      {voiceOutput === 'browser-ptbr' && (
        <div className="rounded-xl border border-cyan-500/15 bg-cyan-500/5 p-3">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="voice-chat-browser-voice" className="rv-voice-device-label">Voz brasileira</label>
            <button
              type="button"
              onClick={previewBrowserVoice}
              disabled={busy || !voiceOutputReady}
              className="rv-preview-voice"
            >
              <Volume2 className="h-3 w-3" /> Testar
            </button>
          </div>
          <select
            id="voice-chat-browser-voice"
            value={voiceURI || ''}
            onChange={(event) => setBrowserVoiceURI(event.target.value)}
            disabled={busy || portugueseVoices.length === 0}
            className="rv-device-voice"
          >
            {portugueseVoices.length === 0 && <option value="">Nenhuma voz em português encontrada</option>}
            {portugueseVoices.map((voice, index) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name}{index === 0 && portugueseVoices.length > 1 ? ' — sugerida' : ''}
              </option>
            ))}
          </select>
          {portugueseVoices.length === 1 && (
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Este navegador oferece uma voz em português. As vozes do Azure Speech e da ElevenLabs aparecem na seleção de provedores e exigem uma chave.
            </p>
          )}
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor="voice-chat-pace" className="rv-voice-device-label">Ritmo da fala</label>
          <span className="text-xs font-semibold text-cyan-300">{voicePace.toFixed(2).replace('.', ',')}x</span>
        </div>
        <input
          id="voice-chat-pace"
          type="range"
          min="0.85"
          max="1.15"
          step="0.05"
          value={voicePace}
          onChange={(event) => setVoicePace(Number(event.target.value))}
          disabled={busy}
          className="w-full accent-cyan-400 disabled:opacity-40"
        />
        <div className="mt-1 flex justify-between text-xs text-slate-400"><span>Calma</span><span>Natural</span><span>Ágil</span></div>
      </div>

      <details className="text-sm text-slate-300">
        <summary className="cursor-pointer py-3">Atalho de voz na apresentação</summary>
        <p id="voice-repeat-tip" className="leading-relaxed">
          Com a conversa em repouso, mantenha o dedo no rosto para repetir a última resposta com a voz do aparelho.
          Antes da primeira resposta, a Aura diz uma saudação.
        </p>
        <button
          type="button"
          onClick={repeatAnswer}
          disabled={busy}
          aria-describedby="voice-repeat-tip"
          className="rv-repeat-answer"
        >
          <Volume2 size={18} aria-hidden="true" /> {hasReply ? 'Repetir última resposta' : 'Ouvir saudação'}
        </button>
      </details>
    </div>
  );
}
