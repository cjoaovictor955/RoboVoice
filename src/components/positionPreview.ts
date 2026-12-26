import type { EditableFacePartId, EditableFaceParts, EditableFacePartTransform } from '../utils/conversationAppearance';
import { facePartTranslate } from '../utils/faceLayout';

export function positionedParts(
  parts: EditableFaceParts,
  part: EditableFacePartId,
  twin: EditableFacePartId | undefined,
  patch: Partial<EditableFacePartTransform>,
): EditableFaceParts {
  const next = { ...parts, [part]: { ...parts[part], ...patch } };
  if (twin) {
    next[twin] = { ...parts[twin], ...patch };
    if (patch.x !== undefined) next[twin].x = -patch.x;
  }
  return next;
}

export function positionStyle(id: EditableFacePartId, parts: EditableFaceParts) {
  return { translate: facePartTranslate(id, parts[id]), scale: String(parts[id].scale) };
}
