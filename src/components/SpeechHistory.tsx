import './SpeechHistory.css';
import React, { useMemo, useState } from 'react';
import { useClipboard } from '../utils/useClipboard';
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
  const { copiedId, copyErrorId, handleCopy } = useClipboard();
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'all' } | { kind: 'item'; id: string } | null>(null);
  const [busyAction, setBusyAction] = useState<{ id: string; kind: 'play' | 'wav' | 'mp3' } | null>(null);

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

  const query = searchTerm.trim().toLocaleLowerCase('pt-BR');
  // Só indexe quando a pessoa iniciar a busca. Reaproveite o texto ao
  // digitar e descarte as entradas assim que os itens deixarem o histórico.
  const [index] = useState(() => new WeakMap<SpeechHistoryItem, string[]>());
  const filteredHistory = useMemo(() => history.filter(item => {
    if (onlyFavorites && !item.favorite) return false;
    if (!query) return true;
    let fields = index.get(item);
    if (!fields) {
      fields = [item.text, item.profileName, item.voiceName].map(s => s.toLocaleLowerCase('pt-BR'));
      index.set(item, fields);
    }
    return fields.some(s => s.includes(query));
  }), [history, index, onlyFavorites, query]);

  return (
    <div className="rv-panel rv-history-layout">
      <div className="rv-workspace-divider rv-history-header">
        <WorkspaceHeading
          section="history"
          title={<>Histórico de voz <span className="rv-history-count" aria-label={`${history.length} registros`}>{history.length}</span></>}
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
              className="rv-history-clear"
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
          <Search className="rv-history-search-icon" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => { setLimit(PAGE_SIZE); setSearchTerm(e.target.value); }}
            placeholder="Texto, avatar ou voz"
            aria-label="Pesquisar no histórico de falas"
            className="rv-history-search"
          />
        </div>
      )}

      {/* History Items List */}
      {filteredHistory.length === 0 ? (
        <div className="rv-history-empty">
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
            <button type="button" onClick={() => { setSearchTerm(''); setOnlyFavorites(false); }} className="rv-history-reset">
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
                className="group rv-history-item"
              >
                {/* Text & Meta info */}
                <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(item.id)}
                      aria-pressed={Boolean(item.favorite)}
                      className="rv-history-star"
                      title={item.favorite ? 'Remover favorito' : 'Favoritar'}
                      aria-label={item.favorite ? `Remover ${item.profileName} dos favoritos` : `Favoritar fala de ${item.profileName}`}
                    >
                      <Star
                        className={`w-4.5 h-4.5 ${
                          item.favorite ? 'fill-amber-400 text-amber-400' : ''
                        }`}
                      />
                    </button>
                    <span className="rv-history-time">
                      <Clock className="w-3 h-3" />
                      {dateStr}
                    </span>
                    <span className="rv-history-profile">
                      <User className="w-3 h-3" />
                      {item.profileName}
                    </span>
                    <span className="rv-history-rate">
                      {item.rate}x / {item.pitch}p
                    </span>
                    <span className="rv-history-voice" title={item.voiceName}>
                      {item.voiceName}
                    </span>
                    <span className="rv-history-stored">
                      {item.durationSec.toFixed(1).replace('.', ',')}s · {item.hasStoredAudio ? 'original salvo' : 'recria ao tocar'}
                    </span>
                    {item.audioFilter !== 'natural' && (
                      <span className="rv-history-effect">
                        {item.audioFilter}
                      </span>
                    )}
                  </div>

                  {item.text.length > 120 ? (
                    <details className="group/text rv-history-full">
                      <summary className="cursor-pointer list-none">
                        <span className="line-clamp-2 group-open/text:hidden">{item.text}</span>
                        <span className="text-xs text-cyan-300 group-open/text:hidden">Ver texto completo</span>
                        <span className="hidden text-xs text-cyan-300 group-open/text:inline">Recolher texto</span>
                      </summary>
                      <p className="whitespace-pre-wrap">{item.text}</p>
                    </details>
                  ) : (
                    <p className="rv-history-description">{item.text}</p>
                  )}
                </div>

                {/* Actions Toolbar */}
                <div className="rv-history-actions">
                  {/* Re-play on Avatar */}
                  <button
                    type="button"
                    onClick={() => void runItemAction(item, 'play', onPlayHistoryItem)}
                    disabled={Boolean(busyAction)}
                    className="rv-history-play"
                    title="Reproduzir com animação facial"
                    aria-label={`Reproduzir fala de ${item.profileName} com animação facial`}
                  >
                    {busyAction?.id === item.id && busyAction.kind === 'play'
                      ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span className="hidden sm:inline">{busyAction?.id === item.id && busyAction.kind === 'play' ? 'Abrindo...' : 'Reproduzir'}</span>
                  </button>

                  {(['wav', 'mp3'] as const).map(kind => {
                    const format = kind.toUpperCase();
                    return <button key={kind} type="button" className="rv-history-format"
                      onClick={() => void runItemAction(item, kind, kind === 'wav' ? onExportWav : onExportMp3)}
                      disabled={Boolean(busyAction)} title={`Baixar em formato ${format}`}
                      aria-label={`Baixar fala de ${item.profileName} em ${format}`}>
                      <span className={kind === 'wav' ? 'text-amber-400' : 'text-cyan-400'}>{format}</span>
                      {busyAction?.id === item.id && busyAction.kind === kind
                        ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <Download className="hidden h-3 w-3 sm:inline" />}
                    </button>;
                  })}

                  {/* Copy Text */}
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, item.text)}
                    className="rv-history-copy"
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
                    className="rv-history-delete"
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
              className="rv-history-more">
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
