import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';
import { fitFaceScale } from './faceLayout';

export function useFaceStageScale(
  stage: RefObject<HTMLElement | null>,
  face: RefObject<HTMLElement | null>,
  maximum: number,
  fullscreen: boolean,
) {
  useLayoutEffect(() => {
    const frame = stage.current;
    const artwork = face.current;
    if (!frame || !artwork) return;
    // O ResizeObserver entrega o layout calculado antes da pintura. Medir
    // offsetWidth durante a montagem força o layout da página inteira.
    let width = 0, height = 0, faceWidth = 0, faceHeight = 0;
    let lastScale = 0;
    const apply = () => {
      const next = fitFaceScale(width, fullscreen ? height : Infinity, faceWidth, faceHeight, maximum);
      if (next !== lastScale) {
        artwork.style.setProperty('--rv-stage-scale', String(next));
        lastScale = next;
      }
    };
    const measure = () => {
      width = frame.clientWidth;
      height = fullscreen ? frame.clientHeight : 0;
      faceWidth = artwork.offsetWidth;
      faceHeight = artwork.offsetHeight;
      apply();
    };
    if (typeof ResizeObserver === 'undefined') {
      measure();
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0];
        if (!box) {
          measure();
          return;
        }
        if (entry.target === frame) {
          width = Math.round(box.inlineSize);
          height = Math.round(box.blockSize);
        } else {
          faceWidth = Math.round(box.inlineSize);
          faceHeight = Math.round(box.blockSize);
        }
      }
      apply();
    });
    observer.observe(frame, { box: 'border-box' });
    observer.observe(artwork, { box: 'border-box' });
    return () => observer.disconnect();
  }, [stage, face, maximum, fullscreen]);
  return 'var(--rv-stage-scale, 1)';
}
