import { useId } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Expand, Eye, EyeOff, Minus, MousePointer2, Plus, RotateCcw,
} from 'lucide-react';
import type { EditableFacePartId, EditableFaceParts } from '../utils/conversationAppearance';
import { isDefaultFacePart } from '../utils/conversationAppearance';

const FACE_PART_LABELS: Record<EditableFacePartId, string> = {
  halo: 'Halo',
  shoulders: 'Ombros',
  leftEar: 'Ouvido esquerdo',
  rightEar: 'Ouvido direito',
  leftBrow: 'Sobrancelha esquerda',
  rightBrow: 'Sobrancelha direita',
  leftEye: 'Olho esquerdo',
  rightEye: 'Olho direito',
  nose: 'Nariz',
  mouth: 'Boca',
};

const EDITOR_TEXT_BUTTON = 'rv-face-tools';
const EDITOR_ICON_BUTTON = EDITOR_TEXT_BUTTON + ' w-11 shrink-0 px-0';
const PART_DIRECTIONS = [
  { label: 'Mover para a esquerda', x: -4, y: 0, Icon: ArrowLeft },
  { label: 'Mover para cima', x: 0, y: -4, Icon: ArrowUp },
  { label: 'Mover para baixo', x: 0, y: 4, Icon: ArrowDown },
  { label: 'Mover para a direita', x: 4, y: 0, Icon: ArrowRight },
];

interface FacePartControlsProps {
  isFullscreen: boolean;
  editorControlsExpanded: boolean;
  setEditorControlsExpanded: (expanded: boolean) => void;
  faceParts: EditableFaceParts;
  editableParts: readonly EditableFacePartId[];
  selectedPart: EditableFacePartId | null;
  setSelectedPart: (part: EditableFacePartId | null) => void;
  isPartVisible: (part: EditableFacePartId) => boolean;
  togglePartVisibility: (part: EditableFacePartId) => void;
  startFullscreenEditing: () => void;
  toggleDirectEditing: () => void;
  scalePart: (part: EditableFacePartId, delta: number) => void;
  nudgePart: (part: EditableFacePartId, x: number, y: number) => void;
  restore: (parts: readonly EditableFacePartId[]) => void;
  undoRestoration: () => void;
  restoration: { message: string } | null;
}

export default function FacePartControls({
  isFullscreen, editorControlsExpanded, setEditorControlsExpanded, faceParts, editableParts, selectedPart,
  setSelectedPart, isPartVisible, togglePartVisibility, startFullscreenEditing, toggleDirectEditing,
  scalePart, nudgePart, restore, undoRestoration, restoration,
}: FacePartControlsProps) {
  const partSelectId = useId();
  const selectedTransform = selectedPart ? faceParts[selectedPart] : null;

  return (
    <div className={`pointer-events-none absolute inset-x-2 z-40 flex justify-center ${selectedPart === 'mouth' && editorControlsExpanded
      ? isFullscreen ? 'top-2 sm:top-5' : 'top-14 sm:top-12'
      : isFullscreen ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))] sm:bottom-5' : 'bottom-2 sm:bottom-4'}`}>
      {editorControlsExpanded ? (
        <div className="pointer-events-auto grid max-h-[min(48dvh,20rem)] w-fit max-w-full gap-2 overflow-y-auto rounded-2xl border border-emerald-300/25 bg-[#07110f]/95 p-2.5 shadow-2xl backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor={partSelectId} className="sr-only">Parte selecionada</label>
            <select
              id={partSelectId}
              value={selectedPart ?? ''}
              onChange={(event) => setSelectedPart(editableParts.find((part) => part === event.target.value) ?? null)}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/15 bg-black/55 px-2 text-xs text-white focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <option value="">Escolha uma parte</option>
              {editableParts.map((part) => <option key={part} value={part}>{FACE_PART_LABELS[part]}{isPartVisible(part) ? '' : ' · oculta'}</option>)}
            </select>
            {!isFullscreen && <button type="button" onClick={startFullscreenEditing} className={EDITOR_ICON_BUTTON} aria-label="Continuar editando em tela cheia" title="Editar em tela cheia"><Expand className="h-4 w-4" /></button>}
            <button type="button" onClick={() => setEditorControlsExpanded(false)} className={EDITOR_ICON_BUTTON} aria-label="Recolher ferramentas para liberar a face" title="Recolher ferramentas"><EyeOff className="h-4 w-4" /></button>
            <button type="button" onClick={toggleDirectEditing} className={EDITOR_ICON_BUTTON + ' text-emerald-200'} aria-label="Concluir edição das partes" title="Concluir edição"><Check className="h-4 w-4" /></button>
          </div>
          {selectedPart && selectedTransform ? (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {isPartVisible(selectedPart) && <>
                <button type="button" onClick={() => scalePart(selectedPart, -0.1)} className={EDITOR_ICON_BUTTON} disabled={selectedTransform.scale <= 0.35} aria-label={`Diminuir ${FACE_PART_LABELS[selectedPart]}`}><Minus className="h-4 w-4" /></button>
                <output className="min-w-11 text-center font-mono text-xs text-cyan-200" aria-label="Tamanho da parte">{Math.round(selectedTransform.scale * 100)}%</output>
                <button type="button" onClick={() => scalePart(selectedPart, 0.1)} className={EDITOR_ICON_BUTTON} disabled={selectedTransform.scale >= 2.5} aria-label={`Aumentar ${FACE_PART_LABELS[selectedPart]}`}><Plus className="h-4 w-4" /></button>
              </>}
              <button type="button" onClick={() => togglePartVisibility(selectedPart)} className={EDITOR_TEXT_BUTTON}>
                {isPartVisible(selectedPart) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                {isPartVisible(selectedPart) ? 'Ocultar' : 'Mostrar'}
              </button>
              <button type="button" onClick={() => restore([selectedPart])} disabled={isDefaultFacePart(selectedTransform)} className={EDITOR_TEXT_BUTTON}><RotateCcw className="h-4 w-4" /> Restaurar parte</button>
            </div>
          ) : <p className="px-1 text-xs text-emerald-50/70">Toque e arraste no rosto ou escolha uma parte.</p>}
          {selectedPart && isPartVisible(selectedPart) && (
            <details className="rounded-xl border border-white/10 px-2">
              <summary className="cursor-pointer py-2 text-xs text-slate-300">Mover com precisão</summary>
              <div className="flex flex-wrap justify-center gap-1.5 pb-2">
                {PART_DIRECTIONS.map(({ label, x, y, Icon }) => (
                  <button key={label} type="button" onClick={() => nudgePart(selectedPart, x, y)} aria-label={label} title={label} className={EDITOR_ICON_BUTTON}><Icon className="h-4 w-4" /></button>
                ))}
              </div>
            </details>
          )}
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10 pt-1.5">
            <button type="button" onClick={() => restore(editableParts)} disabled={editableParts.every((part) => isDefaultFacePart(faceParts[part]))} className={EDITOR_TEXT_BUTTON}>
              <RotateCcw className="h-4 w-4" /> Restaurar posição e tamanho
            </button>
            {restoration && <button type="button" onClick={undoRestoration} className={EDITOR_TEXT_BUTTON + ' text-cyan-200'}>Desfazer restauração</button>}
          </div>
          {restoration && <p role="status" className="px-1 text-xs text-emerald-200">{restoration.message}</p>}
        </div>
      ) : (
        <button type="button" onClick={() => setEditorControlsExpanded(true)} className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-emerald-300/30 bg-[#07110f]/88 px-4 text-[10px] font-bold uppercase tracking-wider text-emerald-100 shadow-2xl backdrop-blur-xl" aria-label="Mostrar ferramentas de edição da face"><MousePointer2 className="h-4 w-4" /> Ferramentas</button>
      )}
    </div>
  );
}
