import React, { useEffect, useRef, useState } from 'react';
import { Economy } from '../utils/economy';
import { SpeechHistoryItem } from '../types';
import {
  History,
  Play,
  Download,
  Trash2,
  Copy,
  Star,
  Search,
  Check,
  Clock,
  LoaderCircle,
  User,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { WorkspaceHeading } from './WorkspaceHeading';

interface SpeechHistoryProps {
  history: SpeechHistoryItem[];
  onPlayHistoryItem: (item: SpeechHistoryItem) => void | Promise<void>;
  onExportWav: (item: SpeechHistoryItem) => void | Promise<void>;
  onExportMp3: (item: SpeechHistoryItem) => void | Promise<void>;
  onToggleFavorite: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onClearHistory: () => void;
}

const dates = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
});
const PAGE_SIZE = 8;

export const SpeechHistory: React.FC<SpeechHistoryProps> = ({
  history,
  onPlayHistoryItem,
  onExportWav,
  onExportMp3,
  onToggleFavorite,
  onDeleteItem,
  onClearHistory,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const economy = React.useContext(Economy);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'all' } | { kind: 'item'; id: string } | null>(null);
  const [busyAction, setBusyAction] = useState<{ id: string; kind: 'play' | 'wav' | 'mp3' } | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    if (copyErrorTimerRef.current) clearTimeout(copyErrorTimerRef.current);
  }, []);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyErrorId(null);
      setCopiedId(id);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setCopiedId(null);
      setCopyErrorId(id);
      if (copyErrorTimerRef.current) clearTimeout(copyErrorTimerRef.current);
      copyErrorTimerRef.current = setTimeout(() => setCopyErrorId(null), 2500);
    }
  };

  const runItemAction = async (
    item: SpeechHistoryItem,
    kind: 'play' | 'wav' | 'mp3',
    action: (historyItem: SpeechHistoryItem) => void | Promise<void>,
  ) => {
    if (busyAction) return;
    setBusyAction({ id: item.id, kind });
    try {
      await action(item);
    } finally {
      setBusyAction((current) => current?.id === item.id && current.kind === kind ? null : current);
    }
  };

  const normalizedSearchTerm = searchTerm.trim().toLocaleLowerCase('pt-BR');
  const filteredHistory = history.filter((item) => {
    const matchesSearch = !normalizedSearchTerm ||
      item.text.toLocaleLowerCase('pt-BR').includes(normalizedSearchTerm) ||
      item.profileName.toLocaleLowerCase('pt-BR').includes(normalizedSearchTerm) ||
      item.voiceName.toLocaleLowerCase('pt-BR').includes(normalizedSearchTerm);
    const matchesFav = onlyFavorites ? item.favorite : true;
    return matchesSearch && matchesFav;
  });

  return (
    <div className="rv-panel flex w-full min-w-0 flex-col gap-6 p-4 sm:p-7">
      <div className="rv-workspace-divider flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <WorkspaceHeading
          section="history"
          title={<>Histórico de voz <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-300" aria-label={`${history.length} registros`}>{history.length}</span></>}
          description="Encontre, reproduza e exporte suas falas anteriores."
        />

        {history.length > 0 && (
          <div className="flex items-center gap-2 [&>button]:min-h-11">
            <button
              type="button"
              onClick={() => { setLimit(PAGE_SIZE); setOnlyFavorites(!onlyFavorites); }}
              aria-pressed={onlyFavorites}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-mono uppercase tracking-wider transition-all cursor-pointer ${
                onlyFavorites
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-amber-400 text-amber-400' : ''}`} />
              Favoritos
            </button>
            <button
              type="button"
              onClick={() => setPendingDelete({ kind: 'all' })}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-white/10 hover:border-rose-500/30 text-xs font-mono uppercase tracking-wider transition-all cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar
            </button>
          </div>
        )}
      </div>

      {/* Search Bar */}
      {history.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => { setLimit(PAGE_SIZE); setSearchTerm(e.target.value); }}
            placeholder="Texto, avatar ou voz"
            aria-label="Pesquisar no histórico de falas"
            className="min-h-11 w-full bg-[#0A0A0B] border border-white/10 focus:border-cyan-500 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-400 outline-hidden font-sans"
          />
        </div>
      )}

      {/* History Items List */}
      {filteredHistory.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-6 sm:p-12 text-center bg-[#0A0A0B] rounded-2xl border border-dashed border-white/10">
          <History className="w-8 h-8 text-slate-600 mb-2" />
          <p className="text-sm font-medium text-slate-300">
            {history.length > 0 ? 'Nenhum resultado corresponde aos filtros' : 'Nenhuma fala registrada no histórico'}
          </p>
          <p className="text-sm text-slate-400 mt-1 max-w-sm">
            {history.length > 0
              ? 'Limpe a pesquisa ou mostre também os itens que não são favoritos.'
              : 'Sintetize novas frases no estúdio para que fiquem salvas aqui com todas as configurações.'}
          </p>
          {history.length > 0 && (
            <button type="button" onClick={() => { setSearchTerm(''); setOnlyFavorites(false); }} className="mt-4 rounded-lg border border-white/10 px-3 py-2 text-xs text-cyan-300 hover:bg-white/5">
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {(economy ? filteredHistory.slice(0,limit) : filteredHistory).map((item) => {
            const date = new Date(item.timestamp);
            const dateStr = Number.isFinite(date.getTime()) ? dates.format(date) : 'Data indisponível';

            return (
              <div
                key={item.id}
                data-rv-card="history"
                aria-busy={busyAction?.id === item.id}
                className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 sm:p-4.5 bg-[#0A0A0B] hover:bg-[#0F0F12] border border-white/5 hover:border-white/15 rounded-2xl transition-all group"
              >
                {/* Text & Meta info */}
                <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(item.id)}
                      aria-pressed={Boolean(item.favorite)}
                      className="-ml-2 grid size-10 place-items-center rounded-xl text-slate-400 hover:text-amber-400 cursor-pointer transition-colors"
                      title={item.favorite ? 'Remover favorito' : 'Favoritar'}
                      aria-label={item.favorite ? `Remover ${item.profileName} dos favoritos` : `Favoritar fala de ${item.profileName}`}
                    >
                      <Star
                        className={`w-4.5 h-4.5 ${
                          item.favorite ? 'fill-amber-400 text-amber-400' : ''
                        }`}
                      />
                    </button>
                    <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {dateStr}
                    </span>
                    <span className="min-w-0 text-xs font-mono text-cyan-400 flex items-center gap-1 [overflow-wrap:anywhere]">
                      <User className="w-3 h-3" />
                      {item.profileName}
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-slate-400 border border-white/5">
                      {item.rate}x / {item.pitch}p
                    </span>
                    <span className="max-w-44 truncate rounded-full border border-white/5 bg-white/5 px-2 py-0.5 text-[10px] font-mono text-slate-400" title={item.voiceName}>
                      {item.voiceName}
                    </span>
                    <span className="rounded-full border border-white/5 bg-white/5 px-2 py-0.5 text-[11px] font-mono text-slate-400">
                      {item.durationSec.toFixed(1).replace('.', ',')}s · {item.hasStoredAudio ? 'original salvo' : 'recria ao tocar'}
                    </span>
                    {item.audioFilter !== 'natural' && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                        {item.audioFilter}
                      </span>
                    )}
                  </div>

                  {item.text.length > 120 ? (
                    <details className="group/text text-sm leading-relaxed text-slate-200 [overflow-wrap:anywhere]">
                      <summary className="cursor-pointer list-none">
                        <span className="line-clamp-2 group-open/text:hidden">{item.text}</span>
                        <span className="text-xs text-cyan-300 group-open/text:hidden">Ver texto completo</span>
                        <span className="hidden text-xs text-cyan-300 group-open/text:inline">Recolher texto</span>
                      </summary>
                      <p className="whitespace-pre-wrap">{item.text}</p>
                    </details>
                  ) : (
                    <p className="text-sm text-slate-200 leading-relaxed [overflow-wrap:anywhere]">{item.text}</p>
                  )}
                </div>

                {/* Actions Toolbar */}
                <div className="grid grid-cols-5 gap-1 shrink-0 sm:flex sm:gap-2 [&>button]:inline-flex [&>button]:min-h-11 [&>button]:items-center [&>button]:justify-center [&>button]:gap-1 [&>button]:px-1 sm:[&>button]:min-w-11 sm:[&>button]:px-3">
                  {/* Re-play on Avatar */}
                  <button
                    type="button"
                    onClick={() => void runItemAction(item, 'play', onPlayHistoryItem)}
                    disabled={Boolean(busyAction)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500 text-cyan-400 hover:text-black border border-cyan-500/30 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                    title="Reproduzir com animação facial"
                    aria-label={`Reproduzir fala de ${item.profileName} com animação facial`}
                  >
                    {busyAction?.id === item.id && busyAction.kind === 'play'
                      ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span className="hidden sm:inline">{busyAction?.id === item.id && busyAction.kind === 'play' ? 'Abrindo...' : 'Reproduzir'}</span>
                  </button>

                  {/* Export WAV */}
                  <button
                    type="button"
                    onClick={() => void runItemAction(item, 'wav', onExportWav)}
                    disabled={Boolean(busyAction)}
                    className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-xs font-mono cursor-pointer transition-all disabled:cursor-not-allowed disabled:opacity-40"
                    title="Baixar em formato WAV"
                    aria-label={`Baixar fala de ${item.profileName} em WAV`}
                  >
                    <span className="text-[10px] font-bold text-amber-400 mr-1">WAV</span>
                    {busyAction?.id === item.id && busyAction.kind === 'wav' ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Download className="hidden h-3 w-3 sm:inline" />}
                  </button>

                  {/* Export MP3 */}
                  <button
                    type="button"
                    onClick={() => void runItemAction(item, 'mp3', onExportMp3)}
                    disabled={Boolean(busyAction)}
                    className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-xs font-mono cursor-pointer transition-all disabled:cursor-not-allowed disabled:opacity-40"
                    title="Baixar em formato MP3"
                    aria-label={`Baixar fala de ${item.profileName} em MP3`}
                  >
                    <span className="text-[10px] font-bold text-cyan-400 mr-1">MP3</span>
                    {busyAction?.id === item.id && busyAction.kind === 'mp3' ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Download className="hidden h-3 w-3 sm:inline" />}
                  </button>

                  {/* Copy Text */}
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, item.text)}
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 cursor-pointer transition-colors"
                    title={copyErrorId === item.id ? 'Não foi possível copiar' : 'Copiar texto'}
                    aria-label={copyErrorId === item.id ? 'Não foi possível copiar o texto' : 'Copiar texto'}
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Delete Item */}
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ kind: 'item', id: item.id })}
                    className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 border border-white/10 cursor-pointer transition-colors"
                    title="Remover do histórico"
                    aria-label={`Remover fala de ${item.profileName} do histórico`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
          {economy && limit < filteredHistory.length && (
            <button type="button" onClick={()=>setLimit(count=>count + PAGE_SIZE)}
              className="min-h-12 rounded-xl border border-cyan-300/25 bg-cyan-300/5 text-sm font-semibold text-cyan-100">
              Mostrar mais · {limit} de {filteredHistory.length}
            </button>
          )}
        </div>
      )}

      <span className="sr-only" role="status" aria-live="polite">
        {copiedId ? 'Texto copiado.' : copyErrorId ? 'Não foi possível copiar o texto.' : ''}
      </span>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.kind === 'all' ? 'Limpar todo o histórico?' : 'Remover esta fala?'}
        description={pendingDelete?.kind === 'all'
          ? 'Todas as falas e todos os áudios preservados neste navegador serão removidos. Esta ação não pode ser desfeita.'
          : 'A fala selecionada e o áudio preservado neste navegador serão removidos. Esta ação não pode ser desfeita.'}
        confirmLabel={pendingDelete?.kind === 'all' ? 'Limpar histórico' : 'Remover fala'}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete?.kind === 'all') onClearHistory();
          else if (pendingDelete?.kind === 'item') onDeleteItem(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
