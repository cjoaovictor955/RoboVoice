// Only the packaged app sends these counters, always to its own loopback process.
export function observeDesktopStudio(): void {
  const metrics: { startupMs?: number; studioMs?: number; typingMs?: number } = {};
  let flushTimer = 0;
  function flush() {
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const body = JSON.stringify({ ...metrics, nodes: document.getElementsByTagName('*').length,
      heapMB: memory ? memory.usedJSHeapSize / 1048576 : undefined });
    void fetch('/pc-metrics',{ method:'POST', headers:{'Content-Type':'application/json'}, body }).catch(() => undefined);
  }
  function afterPaint(start: number, kind: keyof typeof metrics) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      metrics[kind] = Math.round(performance.now() - start);
      if (kind === 'startupMs' && document.getElementById('speech-input')) metrics.studioMs = metrics.startupMs;
      clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flush,kind === 'typingMs' ? 250 : 0);
    }));
  }
  function watch(selector: string, start: number, kind: keyof typeof metrics) {
    const observer = new MutationObserver(check);
    const timeout = window.setTimeout(() => observer.disconnect(),60000);
    function check() {
      if (!document.querySelector(selector)) return;
      observer.disconnect();
      clearTimeout(timeout);
      afterPaint(start,kind);
    }
    observer.observe(document.getElementById('root')!,{childList:true,subtree:true});
    check();
  }
  watch('.rv-tablet, #speech-input, [data-face-artwork]',0,'startupMs');
  document.addEventListener('click',event => {
    if (event.target instanceof Element && event.target.closest('[data-workspace="studio"]') && !document.getElementById('speech-input')) {
      watch('#speech-input',performance.now(),'studioMs');
    }
  },true);
  document.addEventListener('input',event => {
    if (event.target instanceof HTMLTextAreaElement && event.target.id === 'speech-input') afterPaint(performance.now(),'typingMs');
  },true);
}
