import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { lockBodyScroll } from '../utils/modalAccessibility';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  tone = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unlockBodyScroll = lockBodyScroll();
    const focusFrame = window.requestAnimationFrame(() => cancelButtonRef.current?.focus({ preventScroll: true }));

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => !element.hasAttribute('hidden'));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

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
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown);
      unlockBodyScroll();
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, [onCancel, open]);

  if (!open || typeof document === 'undefined') return null;

  const confirmClass = tone === 'danger'
    ? 'bg-rose-500 text-white hover:bg-rose-400 shadow-[0_0_22px_rgba(244,63,94,0.24)]'
    : 'bg-cyan-400 text-black hover:bg-cyan-300 shadow-[0_0_22px_rgba(34,211,238,0.24)]';

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="max-h-full min-w-0 w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-white/12 bg-[#0b0d12] p-5 shadow-[0_28px_90px_rgba(0,0,0,0.72)] sm:p-6"
      >
        <div className="flex items-start gap-3">
          <div className={`mt-0.5 rounded-xl border p-2 ${tone === 'danger' ? 'border-rose-400/25 bg-rose-500/10 text-rose-300' : 'border-cyan-400/25 bg-cyan-500/10 text-cyan-300'}`}>
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <h2 id={titleId} className="text-base font-semibold text-white">{title}</h2>
            <p id={descriptionId} className="mt-1.5 text-sm leading-relaxed text-slate-400">{description}</p>
          </div>
          <button type="button" onClick={onCancel} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/8 hover:text-white" aria-label="Fechar confirmação">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button ref={cancelButtonRef} type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-semibold text-slate-200 hover:bg-white/10">
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} className={`min-h-11 rounded-xl px-4 text-sm font-bold ${confirmClass}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
