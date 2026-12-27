import { useLayoutEffect, useId, useRef, useState } from 'react';
import { Copy, QrCode, Share2, X } from 'lucide-react';
import { getSiteShareUrl } from '../utils/siteLinks';

const actionClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/12 px-3 text-sm font-semibold text-slate-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300';

export function ShareSite() {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const [site, setSite] = useState({ url: '', image: '' });
  const [feedback, setFeedback] = useState('');

  useLayoutEffect(() => {
    if (site.url && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [site.url]);

  async function open() {
    const url = getSiteShareUrl(window.location);
    setFeedback('');
    if (site.url === url) dialogRef.current?.showModal();
    if (site.image && site.url === url) return;
    setSite({ url, image: '' });
    try {
      const { default: qrcode } = await import('qrcode-generator');
      const code = qrcode(0, 'M');
      code.addData(url);
      code.make();
      setSite({ url, image: code.createDataURL(6, 24) });
    } catch {
      setFeedback('Não foi possível gerar o QR Code. Use o link abaixo.');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(site.url);
      setFeedback('Link copiado.');
    } catch {
      linkRef.current?.focus();
      linkRef.current?.select();
      const copied = document.execCommand('copy');
      setFeedback(copied ? 'Link copiado.' : 'Selecione e copie o endereço no campo acima.');
    }
  }

  async function shareLink() {
    setFeedback('');
    try {
      await navigator.share({ title: 'RoboVoice Studio', url: site.url });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setFeedback('Use Copiar link para enviar o endereço.');
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="rv-tool-button"
        title="Compartilhar site por QR Code"
        aria-label="Compartilhar site por QR Code"
        aria-haspopup="dialog"
        onClick={open}
      >
        <QrCode size={17} aria-hidden="true" />
        <span className="rv-tool-label">QR Code</span>
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={() => triggerRef.current?.focus({ preventScroll: true })}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="m-auto max-h-[calc(100dvh-1.5rem)] w-[min(26rem,calc(100%-1.5rem))] rounded-3xl border border-slate-600/70 bg-[#0e1523] p-0 text-slate-100 shadow-2xl backdrop:bg-[#020612]/80"
      >
        {site.url && <div className="space-y-4 p-4 sm:p-6">
          <header className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="text-lg font-semibold">Compartilhar site</h2>
              <p id={descriptionId} className="mt-1 text-sm leading-relaxed text-slate-300">
                Escaneie o QR Code com a câmera do celular para abrir o RoboVoice.
                {site.url.startsWith('http:') && ' Para um endereço local, conecte os dois dispositivos ao mesmo Wi-Fi.'}
              </p>
            </div>
            <button type="button" autoFocus onClick={() => dialogRef.current?.close()} aria-label="Fechar compartilhamento" className={`${actionClass} w-11 shrink-0`}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          {site.image && (
            <img src={site.image} width={208} height={208} alt="QR Code do endereço abaixo" className="mx-auto block h-auto max-w-full rounded-md [image-rendering:pixelated]" />
          )}
          <input
            ref={linkRef}
            aria-label="Endereço do RoboVoice Studio"
            value={site.url}
            readOnly
            className="min-h-11 w-full rounded-xl border border-slate-600/70 bg-[#080e1a] px-3 text-sm text-slate-200 focus-visible:outline-2 focus-visible:outline-cyan-300"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyLink()} className={`${actionClass} flex-1 bg-cyan-300/10 text-cyan-100`}>
              <Copy size={16} aria-hidden="true" />
              Copiar link
            </button>
            {typeof navigator.share === 'function' && (
              <button type="button" onClick={() => void shareLink()} className={`${actionClass} flex-1`}>
                <Share2 size={16} aria-hidden="true" />
                Enviar link
              </button>
            )}
          </div>
          <p role="status" className="empty:hidden text-sm text-cyan-100">{feedback}</p>
        </div>}
      </dialog>
    </>
  );
}
