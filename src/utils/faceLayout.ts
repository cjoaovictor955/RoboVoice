import type { EditableFacePartId, EditableFacePartTransform } from './conversationAppearance';

/** Combines the part's default anchor with its saved displacement. */
export function facePartTranslate(part: EditableFacePartId, transform: EditableFacePartTransform): string {
  const centered = part === 'halo' || part === 'shoulders' || part === 'nose'
    || part === 'mouth' || part === 'leftBrow' || part === 'rightBrow';
  const x = centered ? `calc(${transform.x}px - 50%)` : `${transform.x}px`;
  const y = part === 'halo' ? `calc(${transform.y}px - 50%)` : `${transform.y}px`;
  return `${x} ${y}`;
}

export function fitFaceScale(
  stageWidth: number,
  stageHeight: number,
  faceWidth: number,
  faceHeight: number,
  maximum: number,
): number {
  if (stageWidth <= 0 || stageHeight <= 0 || faceWidth <= 0 || faceHeight <= 0) return 1;
  // Leave room for the neon contour and idle movement on each side.
  const padding = 32;
  return Math.min(maximum, Math.max(0.1, (stageWidth - padding) / faceWidth),
    Math.max(0.1, (stageHeight - padding) / faceHeight));
}
