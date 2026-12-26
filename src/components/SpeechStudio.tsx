import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Bot, Check, ChevronDown, Cloud, Copy, Download, FileText, Flame,
  Globe, Pause, Play, Sliders, Square, Volume2, X, Zap,
} from 'lucide-react';
import { WorkspaceHeading } from './WorkspaceHeading';
import StudioVoiceTuning, { type TuningProps } from './StudioVoiceTuning';
import type { StudioCloudProps } from './StudioCloudVoices';
import type { TTSEngineType } from '../types';
import { SAMPLE_TEXTS } from '../utils/presets';
import { GROQ_EMOTION_TAGS, GROQ_MAX_TOTAL_CHARS, countCharacters } from '../utils/groqConfig';

const StudioCloudVoices = React.lazy(() => import('./StudioCloudVoices'));

interface VoicePanelProps extends StudioCloudProps {
  availableVoices: SpeechSynthesisVoice[];
  selectedVoiceURI: string;
  setSelectedVoiceURI: (uri: string) => void;
  ttsEngine: TTSEngineType;
  setTtsEngine: (engine: TTSEngineType) => void;
}

interface SpeechStudioProps extends VoicePanelProps, TuningProps {
  draft: {
    getText: () => string;
    setText: (text: string) => void;
    subscribe: (notify: () => void) => () => void;
  };
  isSpeaking: boolean;
  isSynthesizing: boolean;
  isPaused: boolean;
  onSpeak: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onExportClick: () => void;
  activeWordIndex: number;
  wordsList: string[];
  ttsError: string;
}

const StudioIntro = React.memo(function StudioIntro({ setText }: Pick<SpeechStudioProps['draft'], 'setText'>) {
  const [showExamples, setShowExamples] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <WorkspaceHeading
          section="studio"
          title="Estúdio de voz"
          description="Escreva uma fala e acompanhe o rosto do robô."
        />
        <button
          type="button"
          aria-expanded={showExamples}
          aria-controls="studio-examples"
          onClick={() => setShowExamples(!showExamples)}
          className="flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.06]"
        >
          <FileText className="h-4 w-4 text-cyan-300" />
          Frases de exemplo
          <ChevronDown className={showExamples ? 'h-4 w-4 rotate-180' : 'h-4 w-4'} />
        </button>
      </div>
      <div id="studio-examples" hidden={!showExamples}>
        {showExamples && (
          <div className="flex flex-wrap gap-2">
            {SAMPLE_TEXTS.map((sample) => (
              <button
                key={sample.title}
                type="button"
                onClick={() => setText(sample.text)}
                className="min-h-11 rounded-xl border border-cyan-300/15 bg-cyan-300/5 px-3 py-2 text-xs text-cyan-100 hover:bg-cyan-300/10"
                title={sample.text}
              >
                {sample.title}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
});

const engines = [
  { id: 'webspeech', name: 'Voz do sistema', Icon: Globe },
  { id: 'groq', name: 'Groq Orpheus', Icon: Zap },
  { id: 'azure', name: 'Azure PT-BR', Icon: Cloud },
  { id: 'openai', name: 'OpenAI TTS', Icon: Flame },
  { id: 'elevenlabs', name: 'ElevenLabs', Icon: Bot },
] as const;

function SystemVoice({
  availableVoices,
  selectedVoiceURI,
  setSelectedVoiceURI,
}: Pick<VoicePanelProps, 'availableVoices' | 'selectedVoiceURI' | 'setSelectedVoiceURI'>) {
  const groups = useMemo(() => {
    const pt: SpeechSynthesisVoice[] = [];
    const en: SpeechSynthesisVoice[] = [];
    const other: SpeechSynthesisVoice[] = [];
    for (const voice of availableVoices) {
      const lang = voice.lang.toLowerCase();
      const group = lang.startsWith('pt') ? pt : lang.startsWith('en') ? en : other;
      group.push(voice);
    }
    return [
      { label: 'Português', voices: pt },
      { label: 'Inglês', voices: en },
      { label: 'Outros idiomas', voices: other },
    ];
  }, [availableVoices]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label htmlFor="select-voice" className="text-xs font-medium text-slate-200">Voz do navegador</label>
        <span className="text-xs text-slate-400">Sem chave de API</span>
      </div>
      <select
        id="select-voice"
        value={selectedVoiceURI}
        onChange={(e) => setSelectedVoiceURI(e.target.value)}
        className="min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-slate-950/50 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400"
      >
        {availableVoices.length === 0 && <option value="">Nenhuma voz disponível no momento</option>}
        {groups.map(({ label, voices }) => voices.length > 0 && (
          <optgroup key={label} label={label} className="bg-slate-950">
            {voices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} ({voice.lang})</option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

interface VoicePanelState extends VoicePanelProps {
  busy: boolean;
  activeDirection?: string;
  handleInsertEmotion: (tag: string | null) => void;
}

const VoicePanel = React.memo(function VoicePanel({
  busy, ttsEngine, setTtsEngine, availableVoices, selectedVoiceURI, setSelectedVoiceURI, ...cloudProps
}: VoicePanelState) {
  const [cloudOpened, setCloudOpened] = useState(ttsEngine !== 'webspeech');
  return (
    <section className="flex min-w-0 flex-col gap-4 border-t border-white/10 pt-4">
      <div role="group" aria-label="Motor de voz" className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {engines.map(({ id, name, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              if (id !== 'webspeech') setCloudOpened(true);
              setTtsEngine(id);
            }}
            disabled={busy}
            aria-pressed={ttsEngine === id}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 text-xs font-semibold disabled:opacity-50 first:col-span-2 sm:first:col-span-1 ${
              ttsEngine === id
                ? 'border-cyan-300/50 bg-cyan-300/10 text-cyan-100'
                : 'border-white/10 bg-white/[0.02] text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {name}
          </button>
        ))}
      </div>
      {ttsEngine === 'webspeech' && (
        <SystemVoice
          availableVoices={availableVoices}
          selectedVoiceURI={selectedVoiceURI}
          setSelectedVoiceURI={setSelectedVoiceURI}
        />
      )}
      {(cloudOpened || ttsEngine !== 'webspeech') && (
        <Suspense fallback={<p role="status" className="text-sm text-slate-300">Carregando vozes…</p>}>
          <StudioCloudVoices
            {...cloudProps}
            ttsEngine={ttsEngine}
            setTtsEngine={setTtsEngine}
            busy={busy}
          />
        </Suspense>
      )}
    </section>
  );
});

const TuningPanel = React.memo(function TuningPanel(props: TuningProps) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025]"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 marker:hidden hover:bg-white/[0.025]">
        <span className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <Sliders className="h-4 w-4 shrink-0 text-cyan-300" /> Ajustes de voz e expressão
        </span>
        <span className="flex items-center gap-2 text-xs text-slate-400">
          <span className="hidden sm:inline">{props.rate.toFixed(2)}×</span>
          <Volume2 className="hidden h-3.5 w-3.5 sm:inline" />
          <span className="hidden sm:inline">{Math.round(props.volume * 100)}%</span>
          <ChevronDown className="h-4 w-4 group-open:rotate-180" />
        </span>
      </summary>
      {open && <StudioVoiceTuning {...props} />}
    </details>
  );
});

// Keep the transcript at a fixed rendering cost even for a long script.
function WordTracker({ wordsList, activeWordIndex }: Pick<SpeechStudioProps, 'wordsList' | 'activeWordIndex'>) {
  const start = Math.max(0, Math.min(activeWordIndex - 4, wordsList.length - 9));
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-cyan-300/20 bg-cyan-300/5 p-3 text-xs">
      <span className="mr-1 font-medium text-cyan-200">Sincronia · {Math.max(0, activeWordIndex + 1)}/{wordsList.length}</span>
      {wordsList.slice(start, start + 9).map((word, offset) => {
        const index = start + offset;
        return (
          <span
            key={index}
            aria-current={index === activeWordIndex ? 'step' : undefined}
            className={`rounded-md px-1.5 py-0.5 [overflow-wrap:anywhere] ${
              index === activeWordIndex ? 'bg-cyan-300 font-bold text-slate-950' : index < activeWordIndex ? 'text-slate-400' : 'text-slate-200'
            }`}
          >
            {word}
          </span>
        );
      })}
    </div>
  );
}

export const SpeechStudio = React.memo(function SpeechStudio({
  draft,
  isSpeaking,
  isSynthesizing,
  isPaused,
  onSpeak,
  onPause,
  onResume,
  onStop,
  onExportClick,
  pitch,
  setPitch,
  rate,
  setRate,
  volume,
  setVolume,
  audioFilter,
  setAudioFilter,
  expression,
  setExpression,
  activeWordIndex,
  wordsList,
  ttsEngine,
  setTtsEngine,
  ttsError,
  ...voicePanelProps
}: SpeechStudioProps) {
  const { setText } = draft;
  const scriptRef = useRef<HTMLTextAreaElement>(null);
  const [initialText] = useState(draft.getText);
  // Only Groq needs a render per keystroke for its character count and tags.
  const readStatus = useCallback(() => {
    const script = draft.getText();
    return !script ? 'empty' : /\S/.test(script) ? 'ready' : 'blank';
  }, [draft]);
  const groq = ttsEngine === 'groq';
  const readSnapshot = groq ? draft.getText : readStatus;
  const snapshot = React.useSyncExternalStore(draft.subscribe, readSnapshot, readSnapshot);
  const hasText = groq ? !!snapshot : snapshot !== 'empty';
  const trimmed = groq ? snapshot.trim() : '';
  const canSpeak = groq ? !!trimmed : snapshot === 'ready';
  React.useLayoutEffect(() => {
    // External edits (examples, clear, history) still reach the field. Never
    // rewrite local input and disturb the caret, composition or native undo.
    const sync = () => {
      const field = scriptRef.current;
      const script = draft.getText();
      if (field && field.value !== script) field.value = script;
    };
    sync();
    return draft.subscribe(sync);
  }, [draft]);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyFailedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    if (copyFailedTimerRef.current) clearTimeout(copyFailedTimerRef.current);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft.getText());
      setCopyFailed(false);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      if (copyFailedTimerRef.current) clearTimeout(copyFailedTimerRef.current);
      copyFailedTimerRef.current = setTimeout(() => setCopyFailed(false), 2500);
    }
  };

  const insertedDirection = useRef<string | null>(null);
  const activeDirection = groq
    ? GROQ_EMOTION_TAGS.find(({ tag }) => snapshot.startsWith(tag))?.tag
    : undefined;

  // Read the current script only on an explicit direction change. Preserve bracketed notes.
  const handleInsertEmotion = useCallback((tag: string | null) => {
    const script = scriptRef.current?.value;
    if (script === undefined || (tag === null && insertedDirection.current !== script)) return;
    const body = activeDirection ? script.slice(activeDirection.length).replace(/^ /, '') : script;
    insertedDirection.current = !tag || activeDirection === tag ? null : `${tag} ${body}`;
    setText(insertedDirection.current ?? body);
  }, [activeDirection, setText]);

  const groqCharacterCount = useMemo(() => {
    if (ttsEngine !== 'groq') return 0;
    // Only surrogate pairs need the slower code point count used by the API.
    return /[\uD800-\uDBFF]/.test(trimmed) ? countCharacters(trimmed) : trimmed.length;
  }, [trimmed, ttsEngine]);
  const overLimit = groqCharacterCount > GROQ_MAX_TOTAL_CHARS;
  const busy = isSpeaking || isSynthesizing;
  return (
    <div className="rv-panel flex w-full min-w-0 flex-col gap-4 p-4 sm:gap-5 sm:p-6">
      <StudioIntro setText={setText} />
      <div className="rounded-2xl border border-white/15 bg-slate-950/40 focus-within:border-cyan-300/60">
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-white/10 px-3 sm:px-4">
          <label htmlFor="speech-input" className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-200">
            Roteiro
            {ttsEngine === 'groq' && (
              <span id="studio-limit" className={`text-xs font-normal tabular-nums ${overLimit ? 'text-rose-300' : 'text-slate-400'}`}>
                {groqCharacterCount}/{GROQ_MAX_TOTAL_CHARS}
              </span>
            )}
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setText('')}
              disabled={!hasText}
              className="min-h-11 text-xs text-slate-300 hover:text-rose-300 disabled:opacity-50"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={!hasText}
              className="flex min-h-11 items-center gap-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copiado!' : copyFailed ? 'Falha ao copiar' : 'Copiar'}
            </button>
          </div>
        </div>
        <textarea
          ref={scriptRef}
          id="speech-input"
          rows={3}
          defaultValue={initialText}
          onInput={(e) => setText(e.currentTarget.value)}
          aria-invalid={overLimit}
          aria-describedby={overLimit ? 'studio-limit-error' : undefined}
          placeholder="Digite o que o robô vai falar…"
          className="block min-h-24 w-full resize-y rounded-b-2xl bg-transparent px-3 py-3 text-base leading-relaxed text-slate-50 placeholder:text-slate-400 focus:outline-hidden sm:px-4"
        />
      </div>
      {overLimit && (
        <p role="alert" id="studio-limit-error" className="text-sm text-rose-300">
          Reduza o roteiro para até {GROQ_MAX_TOTAL_CHARS} caracteres para usar o Groq.
        </p>
      )}
      {isSpeaking && wordsList.length > 0 && (
        <WordTracker wordsList={wordsList} activeWordIndex={activeWordIndex} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!isSpeaking ? (
            <button
              type="button"
              onClick={onSpeak}
              disabled={isSynthesizing || !canSpeak || overLimit}
              aria-busy={isSynthesizing}
              className="rv-studio-play flex flex-1 justify-center sm:flex-none min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:opacity-40"
            >
              {isSynthesizing ? (
                <span className="w-4 h-4 border-2 border-black/70 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              )}
              {isSynthesizing ? 'Gerando voz...' : 'Sintetizar e falar'}
            </button>
          ) : isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm tracking-wide shadow-[0_0_20px_rgba(16,185,129,0.4)] transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-black" />
              Continuar Fala
            </button>
          ) : (
            <button
              type="button"
              onClick={onPause}
              className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm tracking-wide shadow-[0_0_20px_rgba(245,158,11,0.4)] transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4 fill-black" />
              Pausar
            </button>
          )}

          {(isSpeaking || isSynthesizing) && (
            <button
              type="button"
              onClick={onStop}
              className="flex items-center gap-2 px-5 py-3 rounded-2xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-sm font-semibold transition-colors cursor-pointer"
            >
              <Square className="w-4 h-4 fill-rose-300" />
              {isSynthesizing && !isSpeaking ? 'Cancelar geração' : 'Parar'}
            </button>
          )}
        </div>

        {/* Audio Export Modal Trigger */}
        <button
          type="button"
          onClick={onExportClick}
          disabled={busy || !canSpeak}
          className="flex min-h-11 w-full items-center justify-center gap-2 px-4 py-2.5 sm:w-auto rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="w-4 h-4 text-cyan-400" />
          Exportar Áudio (.MP3 / .WAV)
        </button>
      </div>
      {ttsError && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{ttsError}</span>
          <button
            type="button"
            onClick={voicePanelProps.onDismissTtsError}
            className="shrink-0 text-rose-300 hover:text-white"
            aria-label="Fechar mensagem de erro"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <VoicePanel
        {...voicePanelProps}
        busy={busy}
        ttsEngine={ttsEngine}
        setTtsEngine={setTtsEngine}
        activeDirection={activeDirection}
        handleInsertEmotion={handleInsertEmotion}
      />
      <TuningPanel
        ttsEngine={ttsEngine}
        pitch={pitch}
        setPitch={setPitch}
        rate={rate}
        setRate={setRate}
        volume={volume}
        setVolume={setVolume}
        audioFilter={audioFilter}
        setAudioFilter={setAudioFilter}
        expression={expression}
        setExpression={setExpression}
      />
    </div>
  );
});
