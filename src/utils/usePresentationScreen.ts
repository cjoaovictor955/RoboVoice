import { useEffect } from 'react';

/** Stay awake only while the operator can see the stage. */
export function usePresentationScreen(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let current: WakeLockSentinel | undefined;
    let revision = 0;
    const release = () => {
      ++revision;
      void current?.release().catch(() => undefined);
      current = undefined;
    };
    const update = async () => {
      release();
      if (document.visibilityState !== 'visible') return;
      const requested = revision;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (requested === revision) current = lock;
        else await lock.release();
      } catch {
        // Battery saver and embedded browsers can deny this optional request.
      }
    };
    void update();
    document.addEventListener('visibilitychange', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      release();
    };
  }, [active]);
}
