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
        {[
          { Icon: Sliders, name: 'Tom da voz', label: 'Tom', value: pitch, set: setPitch,
            color: 'text-cyan-400', accent: 'accent-cyan-400', disabled: ttsEngine !== 'webspeech',
            ticks: ['Grave (0.5x)', 'Padrão', 'Agudo (2.0x)'] },
          { Icon: Gauge, name: 'Velocidade da fala', label: 'Velocidade', value: rate, set: setRate,
            color: 'text-amber-400', accent: 'accent-amber-400', ticks: ['Lento (0.5x)', '1.0x', 'Rápido (2.0x)'] },
          { Icon: Volume2, name: 'Volume de saída', value: volume, set: setVolume, percent: true,
            color: 'text-emerald-400', accent: 'accent-emerald-400', ticks: ['Mudo (0%)', '50%', '100% Máx'] },
        ].map(({ Icon, name, label, value, set, color, accent, ticks, disabled, percent }) => {
          const display = percent ? Math.round(value * 100) + '%' : value.toFixed(2) + 'x';
          return <div key={name} className="flex flex-col gap-2">
            <div className="flex justify-between items-center text-xs">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Icon className={'w-3.5 h-3.5 ' + color} />
                {label ?? name}{disabled && ' (somente voz do sistema)'}
              </span>
              <span className={'font-mono font-bold ' + color}>{display}</span>
            </div>
            <input type="range" aria-label={name} aria-valuetext={display}
              min={percent ? 0 : 0.5} max={percent ? 1 : 2} step={0.05} value={value}
              onChange={e => set(e.currentTarget.valueAsNumber)} disabled={disabled}
              className={'w-full h-7 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ' + accent} />
            <div className="flex justify-between text-[11px] text-slate-400">
              {ticks.map(tick => <span key={tick}>{tick}</span>)}
            </div>
          </div>;
        })}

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
