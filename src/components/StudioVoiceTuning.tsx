import React from 'react';
import { Gauge, Music, Sliders, Smile, Volume2 } from 'lucide-react';
import type { AudioFilterType, Expression, TTSEngineType } from '../types';
import { AUDIO_FILTER_OPTIONS } from '../utils/presets';

export interface TuningProps {
  pitch: number;
  setPitch: (pitch: number) => void;
  rate: number;
  setRate: (rate: number) => void;
  volume: number;
  setVolume: (volume: number) => void;
  audioFilter: AudioFilterType;
  setAudioFilter: (filter: AudioFilterType) => void;
  expression: Expression;
  setExpression: (expr: Expression) => void;
  ttsEngine: TTSEngineType;
}

const expressionsList: { id: Expression; label: string; icon: string }[] = [
  { id: 'neutral', label: 'Neutro', icon: '🤖' },
  { id: 'happy', label: 'Alegre', icon: '😄' },
  { id: 'talking', label: 'Falando', icon: '🗣️' },
  { id: 'surprised', label: 'Surpreso', icon: '😲' },
  { id: 'focused', label: 'Focado', icon: '🎯' },
  { id: 'thinking', label: 'Pensativo', icon: '🤔' },
  { id: 'glitch', label: 'Glitch / Cyber', icon: '⚡' },
  { id: 'sleepy', label: 'Standby', icon: '💤' },
];

export default React.memo(function StudioVoiceTuning({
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
  ttsEngine,
}: TuningProps) {
  return (
    <div className="space-y-5 border-t border-white/10 p-3 sm:p-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Pitch */}
        <div className="flex flex-col gap-2">
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              Tom {ttsEngine !== 'webspeech' && '(somente voz do sistema)'}
            </span>
            <span className="font-mono text-cyan-400 font-bold">{pitch.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            aria-label="Tom da voz"
            min="0.5"
            max="2.0"
            step="0.05"
            value={pitch}
            onChange={(e) => setPitch(parseFloat(e.target.value))}
            disabled={ttsEngine !== 'webspeech'}
            className="w-full accent-cyan-400 h-7 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          />
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Grave (0.5x)</span>
            <span>Padrão</span>
            <span>Agudo (2.0x)</span>
          </div>
        </div>

        {/* Speed / Rate */}
        <div className="flex flex-col gap-2">
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-amber-400" />
              Velocidade
            </span>
            <span className="font-mono text-amber-400 font-bold">{rate.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            aria-label="Velocidade da fala"
            min="0.5"
            max="2.0"
            step="0.05"
            value={rate}
            onChange={(e) => setRate(parseFloat(e.target.value))}
            className="w-full accent-amber-400 h-7 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Lento (0.5x)</span>
            <span>1.0x</span>
            <span>Rápido (2.0x)</span>
          </div>
        </div>

        {/* Volume */}
        <div className="flex flex-col gap-2">
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              Volume de saída
            </span>
            <span className="font-mono text-emerald-400 font-bold">
              {Math.round(volume * 100)}%
            </span>
          </div>
          <input
            type="range"
            aria-label="Volume de saída"
            aria-valuetext={`${Math.round(volume * 100)}%`}
            min="0"
            max="1.0"
            step="0.05"
            value={volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            className="w-full accent-emerald-400 h-7 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>Mudo (0%)</span>
            <span>50%</span>
            <span>100% Máx</span>
          </div>
        </div>

        {/* Audio Filter Modulator */}
        <div className="flex flex-col gap-2">
          <label htmlFor="select-filter" className="text-xs text-slate-400 flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5 text-purple-400" />
            Efeito robótico
          </label>
          <select
            id="select-filter"
            value={audioFilter}
            onChange={(e) => setAudioFilter(e.target.value as AudioFilterType)}
            className="min-h-11 w-full bg-slate-950 border border-white/10 focus:border-cyan-500 rounded-xl px-3 py-2 text-xs text-white outline-hidden cursor-pointer"
          >
            {AUDIO_FILTER_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-[#0D0D10] text-slate-300">
                {opt.label}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-slate-400 font-mono">
            {AUDIO_FILTER_OPTIONS.find((f) => f.id === audioFilter)?.desc}
          </span>
        </div>
      </div>

      {/* Real-Time Emotion & Expression Palette */}
      <div className="flex flex-col gap-3 pt-1">
        <div className="flex flex-wrap gap-1 items-center justify-between text-xs text-slate-300">
          <span className="font-medium flex items-center gap-1.5">
            <Smile className="w-3.5 h-3.5 text-cyan-400" />
            Expressão do robô
          </span>
          <span className="font-mono text-xs text-slate-400">
            Atual: <b className="text-cyan-400">{expressionsList.find((item) => item.id === expression)?.label}</b>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:grid-cols-8">
          {expressionsList.map((expr) => {
            const isSelected = expression === expr.id;
            return (
              <button
                key={expr.id}
                type="button"
                onClick={() => setExpression(expr.id)}
                aria-pressed={isSelected}
                className={`flex flex-col items-center justify-center px-1 py-2 rounded-xl border text-xs transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 ring-1 ring-cyan-400/40 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
                    : 'bg-white/5 border-white/5 text-slate-400 hover:text-white hover:bg-white/10 hover:border-white/10'
                }`}
              >
                <span className="text-xl mb-1" aria-hidden="true">{expr.icon}</span>
                <span className="text-xs leading-tight font-medium">{expr.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
