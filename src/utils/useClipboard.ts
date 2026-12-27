import { useState, useRef, useEffect } from 'react';

// A confirmação pertence ao último clique, ainda que o navegador conclua
// pedidos de permissão da área de transferência fora de ordem.
export function useClipboard() {
  const [status, setStatus] = useState<{ copiedId?: string; copyErrorId?: string }>({});
  const revision = useRef(0);
  const timer = useRef<number>(undefined);
  useEffect(() => () => {
    ++revision.current;
    clearTimeout(timer.current);
  }, []);
  async function handleCopy(id: string, text: string) {
    const current = ++revision.current;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = false;
    }
    if (revision.current !== current) return;
    clearTimeout(timer.current);
    setStatus(copied ? { copiedId: id } : { copyErrorId: id });
    timer.current = window.setTimeout(() => setStatus({}), copied ? 1500 : 2500);
  }
  return { ...status, handleCopy };
}
