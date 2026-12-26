import React from 'react';
import { VisemeType, VisemeMorphTarget } from '../types';
import { Radio } from 'lucide-react';
import { WorkspaceHeading } from './WorkspaceHeading';

interface PhonemeLabProps {
  activeViseme: VisemeType;
  currentMorph: VisemeMorphTarget;
  onSelectViseme: (viseme: VisemeType) => void;
}

const VISEMES_LIST: { id: VisemeType; title: string; desc: string; phonemes: string }[] = [
  { id: 'REST', title: 'REST (Repouso)', desc: 'Boca fechada em repouso; H isolado não produz som', phonemes: 'Silêncio / Pausa / H isolado' },
  { id: 'AA', title: 'AA (Aberto)', desc: 'Mandíbula baixa e aberta', phonemes: 'A, Á, Â, Ã' },
  { id: 'EE', title: 'EE (Agudo)', desc: 'Boca esticada horizontalmente', phonemes: 'E, É, Ê, I, Í, Y' },
  { id: 'OO', title: 'OO (Redondo)', desc: 'Lábios projetados em círculo', phonemes: 'O, Ó, Ô, U, Ú, W' },
  { id: 'FV', title: 'FV (Fricativo)', desc: 'Dentes sobre o lábio inferior', phonemes: 'F, V' },
  { id: 'TH_SZ', title: 'TH / SZ (Dental)', desc: 'Dentes cerrados com leve abertura', phonemes: 'S, Z, C, Ç, T, D, N, L, R' },
  { id: 'MBP', title: 'MBP (Labial)', desc: 'Lábios comprimidos juntos', phonemes: 'M, B, P' },
  { id: 'SMILE', title: 'SMILE (Sorriso)', desc: 'Curvatura expressiva positiva', phonemes: 'Expressão amigável' },
  { id: 'SURPRISE', title: 'SURPRISE (Espanto)', desc: 'Abertura vertical máxima', phonemes: '!, ?, Exclamações' },
];

export const PhonemeLab: React.FC<PhonemeLabProps> = ({
  activeViseme,
  currentMorph,
  onSelectViseme,
}) => {
  const selectedViseme = VISEMES_LIST.find((item) => item.id === activeViseme) || VISEMES_LIST[0];

  return (
    <section className="rv-panel flex w-full min-w-0 flex-col gap-6 p-4 sm:p-7">
      <div className="rv-workspace-divider">
        <WorkspaceHeading
          section="lab"
          title="Laboratório de fonemas"
          description="Teste os visemas e veja como a boca do robô muda para cada som."
        />
      </div>

      {/* Viseme Buttons Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {VISEMES_LIST.map((item) => {
          const isSelected = activeViseme === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectViseme(item.id)}
              aria-pressed={isSelected}
              className={`flex flex-col items-start p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'bg-cyan-500/10 border-cyan-400 text-cyan-200 ring-1 ring-cyan-400/40 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
                  : 'bg-[#0A0A0B] border-white/5 hover:border-white/15 text-slate-300 hover:bg-[#0F0F12]'
              }`}
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span className="font-mono font-bold text-xs">{item.id}</span>
                {isSelected && (
                  <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(103,232,249,0.9)]" aria-hidden="true" />
                )}
              </div>
              <span className="text-[11px] font-bold text-white line-clamp-1">{item.title}</span>
              <span className="text-[10px] text-slate-400 font-mono mt-1">{item.phonemes}</span>
            </button>
          );
        })}
      </div>

      {/* Real-Time Mathematical Morph Targets Display */}
      <div className="p-5 bg-[#0A0A0B] rounded-2xl border border-white/5 flex flex-col gap-4">
        <div className="flex flex-col gap-2 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <span className="font-mono flex items-center gap-1.5 text-slate-300 font-bold uppercase tracking-wider">
            <Radio className="w-3.5 h-3.5 text-cyan-400" />
            VETORES DE MORFOLOGIA EM TEMPO REAL:
          </span>
          <span className="font-mono text-cyan-400 font-bold">
            Visema Ativo: [{activeViseme}]
          </span>
        </div>

        <p className="rounded-xl border border-cyan-400/10 bg-cyan-400/[0.04] px-3 py-2 text-xs leading-relaxed text-slate-400">
          <strong className="text-slate-200">{selectedViseme.title}:</strong> {selectedViseme.desc}. Sons associados: {selectedViseme.phonemes}.
        </p>

        <div className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-3 xl:grid-cols-6">
          {/* openY */}
          <div className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
            <span className="text-slate-400 text-[10px] uppercase tracking-wider">Abertura Y (openY)</span>
            <div className="flex items-center justify-between">
              <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-cyan-400 h-full rounded-full transition-all duration-75"
                  style={{ width: `${Math.round(currentMorph.openY * 100)}%` }}
                />
              </div>
              <span className="text-cyan-300 font-bold">{currentMorph.openY.toFixed(2)}</span>
            </div>
          </div>

          {/* roundness */}
          <div className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
            <span className="text-slate-400 text-[10px] uppercase tracking-wider">Arredondamento</span>
            <div className="flex items-center justify-between">
              <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-violet-400 h-full rounded-full transition-all duration-75"
                  style={{ width: `${Math.round(currentMorph.roundness * 100)}%` }}
                />
              </div>
              <span className="text-violet-300 font-bold">{currentMorph.roundness.toFixed(2)}</span>
            </div>
          </div>

          {/* scaleX */}
          <div className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
            <span className="text-slate-400 text-[10px] uppercase tracking-wider">Largura X (scaleX)</span>
            <div className="flex items-center justify-between">
              <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-cyan-400 h-full rounded-full transition-all duration-75"
                  style={{ width: `${Math.round((currentMorph.scaleX / 1.6) * 100)}%` }}
                />
              </div>
              <span className="text-cyan-300 font-bold">{currentMorph.scaleX.toFixed(2)}</span>
            </div>
          </div>

          {/* curve */}
          <div className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
            <span className="text-slate-400 text-[10px] uppercase tracking-wider">Curvatura (curve)</span>
            <div className="flex items-center justify-between">
              <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-amber-400 h-full rounded-full transition-all duration-75"
                  style={{ width: `${Math.round(((currentMorph.curve + 1) / 2) * 100)}%` }}
                />
              </div>
              <span className="text-amber-300 font-bold">{currentMorph.curve.toFixed(2)}</span>
            </div>
          </div>

          {/* teeth */}
          <div className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
            <span className="text-slate-400 text-[10px] uppercase tracking-wider">Grade (teeth)</span>
            <div className="flex items-center justify-between">
              <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-cyan-400 h-full rounded-full transition-all duration-75"
                  style={{ width: `${Math.round(currentMorph.teeth * 100)}%` }}
                />
              </div>
              <span className="text-cyan-300 font-bold">{currentMorph.teeth.toFixed(2)}</span>
            </div>
          </div>

          {/* glowBoost */}
          <div className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
            <span className="text-slate-400 text-[10px] uppercase tracking-wider">Brilho (glow)</span>
            <div className="flex items-center justify-between">
              <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-400 h-full rounded-full transition-all duration-75"
                  style={{ width: `${Math.round(((currentMorph.glowBoost - 1) / 1) * 100)}%` }}
                />
              </div>
              <span className="text-emerald-300 font-bold">{currentMorph.glowBoost.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
