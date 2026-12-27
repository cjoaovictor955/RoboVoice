import './avatar.css';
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

const METERS = [
  { key: 'openY', label: 'Abertura Y (openY)', tone: 'text-cyan-300', bar: 'bg-cyan-400', min: 0, range: 1 },
  { key: 'roundness', label: 'Arredondamento', tone: 'text-violet-300', bar: 'bg-violet-400', min: 0, range: 1 },
  { key: 'scaleX', label: 'Largura X (scaleX)', tone: 'text-cyan-300', bar: 'bg-cyan-400', min: 0, range: 1.6 },
  { key: 'curve', label: 'Curvatura (curve)', tone: 'text-amber-300', bar: 'bg-amber-400', min: -1, range: 2 },
  { key: 'teeth', label: 'Grade (teeth)', tone: 'text-cyan-300', bar: 'bg-cyan-400', min: 0, range: 1 },
  { key: 'glowBoost', label: 'Brilho (glow)', tone: 'text-emerald-300', bar: 'bg-emerald-400', min: 1, range: 1 },
] as const;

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
              className="rv-viseme"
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
          {METERS.map(({ key, label, tone, bar, min, range }) => {
            const value = currentMorph[key];
            const width = Math.round((value - min) / range * 100);
            return (
              <div key={key} className="flex flex-col gap-1.5 p-3 bg-white/5 rounded-xl border border-white/5">
                <span className="text-slate-400 text-[10px] uppercase tracking-wider">{label}</span>
                <div className="flex items-center justify-between">
                  <div className="w-16 bg-white/10 h-1.5 rounded-full overflow-hidden">
                    <div className={`${bar} h-full rounded-full transition-all duration-75`} style={{ width: `${width}%` }} />
                  </div>
                  <span className={`${tone} font-bold`}>{value.toFixed(2)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
