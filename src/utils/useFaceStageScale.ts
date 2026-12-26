import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import { fitFaceScale } from './faceLayout';

export function useFaceStageScale(
  stage: RefObject<HTMLElement | null>,
  face: RefObject<HTMLElement | null>,
  maximum: number,
  fullscreen: boolean,
): number {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const frame = stage.current;
    const artwork = face.current;
    if (!frame || !artwork) return;
    const updateScale = () => {
      const stageHeight = fullscreen ? frame.clientHeight : Number.POSITIVE_INFINITY;
      setScale(fitFaceScale(frame.clientWidth, stageHeight, artwork.offsetWidth, artwork.offsetHeight, maximum));
    };
    updateScale();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateScale);
      return () => window.removeEventListener('resize', updateScale);
    }
    const observer = new ResizeObserver(updateScale);
    observer.observe(frame);
    observer.observe(artwork);
    return () => observer.disconnect();
  }, [stage, face, maximum, fullscreen]);
  return scale;
}
