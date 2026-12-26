import type { FaceGestureMode, FaceMotionStyle } from './faceBehavior';
import { defaultDetails, readFaceDetails, type FaceDetails } from './faceDetails';

export type ConversationBackground = 'aurora' | 'nebula' | 'sunset' | 'midnight' | 'matrix';
export type ConversationFaceMode = 'evolved' | 'legacy';
export type ConversationFaceShape = 'soft-square' | 'oval' | 'round' | 'wide' | 'android' | 'shield';
export type ConversationEyeStyle = 'orb' | 'capsule' | 'minimal' | 'digital' | 'anime' | 'pixel';
export type ConversationShellStyle = 'glass' | 'porcelain' | 'carbon' | 'hologram';
export type ConversationGestureStyle = 'organic' | 'robotic' | 'hologram';
export const EDITABLE_FACE_PART_IDS = ['halo', 'shoulders', 'leftEar', 'rightEar', 'leftBrow', 'rightBrow', 'leftEye', 'rightEye', 'nose', 'mouth'] as const;
export type EditableFacePartId = typeof EDITABLE_FACE_PART_IDS[number];

export interface EditableFacePartTransform {
  x: number;
  y: number;
  scale: number;
  visible: boolean;
}

export type EditableFaceParts = Record<EditableFacePartId, EditableFacePartTransform>;

export interface ConversationAppearance {
  details: FaceDetails;
  lightweight: boolean;
  faceMode: ConversationFaceMode;
  background: ConversationBackground;
  faceShape: ConversationFaceShape;
  eyeStyle: ConversationEyeStyle;
  shellStyle: ConversationShellStyle;
  motionStyle: FaceMotionStyle;
  gestureMode: FaceGestureMode;
  gestureStyle: ConversationGestureStyle;
  useProfileColors: boolean;
  primaryColor: string;
  secondaryColor: string;
  eyeScale: number;
  mouthScale: number;
  glowIntensity: number;
  animationIntensity: number;
  showGrid: boolean;
  showRings: boolean;
  showParticles: boolean;
  showHalo: boolean;
  showShoulders: boolean;
  faceParts: EditableFaceParts;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const CONVERSATION_APPEARANCE_STORAGE_KEY = 'robovoice_conversation_appearance_v1';

export function createDefaultEditableFaceParts(): EditableFaceParts {
  return Object.fromEntries(EDITABLE_FACE_PART_IDS.map((id) => [id, {
    x: 0,
    y: 0,
    scale: 1,
    visible: true,
  }])) as EditableFaceParts;
}

export const DEFAULT_CONVERSATION_APPEARANCE: Readonly<ConversationAppearance> = Object.freeze({
  details: readFaceDetails(),
  lightweight: true,
  faceMode: 'evolved',
  background: 'aurora',
  faceShape: 'soft-square',
  eyeStyle: 'orb',
  shellStyle: 'glass',
  motionStyle: 'natural',
  gestureMode: 'contextual',
  gestureStyle: 'organic',
  useProfileColors: true,
  primaryColor: '#22d3ee',
  secondaryColor: '#a78bfa',
  eyeScale: 1,
  mouthScale: 1,
  glowIntensity: 1,
  animationIntensity: 1,
  showGrid: true,
  showRings: true,
  showParticles: true,
  showHalo: true,
  showShoulders: true,
  faceParts: createDefaultEditableFaceParts(),
});

const FACE_MODES = new Set<ConversationFaceMode>(['evolved', 'legacy']);
const BACKGROUNDS = new Set<ConversationBackground>(['aurora', 'nebula', 'sunset', 'midnight', 'matrix']);
const FACE_SHAPES = new Set<ConversationFaceShape>(['soft-square', 'oval', 'round', 'wide', 'android', 'shield']);
const EYE_STYLES = new Set<ConversationEyeStyle>(['orb', 'capsule', 'minimal', 'digital', 'anime', 'pixel']);
const SHELL_STYLES = new Set<ConversationShellStyle>(['glass', 'porcelain', 'carbon', 'hologram']);
const MOTION_STYLES = new Set<FaceMotionStyle>(['calm', 'natural', 'expressive']);
const GESTURE_MODES = new Set<FaceGestureMode>(['contextual', 'off']);
const GESTURE_STYLES = new Set<ConversationGestureStyle>(['organic', 'robotic', 'hologram']);
const HEX_COLOR = /^#[\da-f]{6}$/iu;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function clampNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, value));
}

function validColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_COLOR.test(value.trim())
    ? value.trim().toLowerCase()
    : fallback;
}

export function createDefaultConversationAppearance(): ConversationAppearance {
  return {
    ...DEFAULT_CONVERSATION_APPEARANCE,
    details: readFaceDetails(),
    faceParts: createDefaultEditableFaceParts(),
  };
}

export function isDefaultFacePart(part: EditableFacePartTransform): boolean {
  return part.x === 0 && part.y === 0 && part.scale === 1 && part.visible;
}

export function restoreFaceParts(appearance: ConversationAppearance, parts: readonly EditableFacePartId[]): ConversationAppearance {
  const faceParts = { ...appearance.faceParts };
  for (const part of parts) faceParts[part] = { x: 0, y: 0, scale: 1, visible: true };
  return { ...appearance, faceParts };
}

export function isDefaultConversationAppearance(appearance: ConversationAppearance): boolean {
  const { faceParts, details, ...visual } = appearance;
  return defaultDetails(details) && EDITABLE_FACE_PART_IDS.every((part) => isDefaultFacePart(faceParts[part]))
    && (Object.keys(visual) as Array<keyof typeof visual>).every(
      (key) => visual[key] === DEFAULT_CONVERSATION_APPEARANCE[key],
    );
}

function sanitizeEditableFaceParts(value: unknown, defaults: EditableFaceParts): EditableFaceParts {
  const record = isRecord(value) ? value : {};
  return Object.fromEntries(EDITABLE_FACE_PART_IDS.map((id) => {
    const part = isRecord(record[id]) ? record[id] : {};
    return [id, {
      x: clampNumber(part.x, defaults[id].x, -160, 160),
      y: clampNumber(part.y, defaults[id].y, -160, 160),
      scale: clampNumber(part.scale, defaults[id].scale, 0.35, 2.5),
      visible: typeof part.visible === 'boolean' ? part.visible : defaults[id].visible,
    }];
  })) as EditableFaceParts;
}

export function sanitizeConversationAppearance(value: unknown): ConversationAppearance {
  const defaults = createDefaultConversationAppearance();
  if (!isRecord(value)) return defaults;

  return {
    details: readFaceDetails(value.details),
    lightweight: typeof value.lightweight === 'boolean' ? value.lightweight : defaults.lightweight,
    faceMode: typeof value.faceMode === 'string' && FACE_MODES.has(value.faceMode as ConversationFaceMode)
      ? value.faceMode as ConversationFaceMode
      : defaults.faceMode,
    background: typeof value.background === 'string' && BACKGROUNDS.has(value.background as ConversationBackground)
      ? value.background as ConversationBackground
      : defaults.background,
    faceShape: typeof value.faceShape === 'string' && FACE_SHAPES.has(value.faceShape as ConversationFaceShape)
      ? value.faceShape as ConversationFaceShape
      : defaults.faceShape,
    eyeStyle: typeof value.eyeStyle === 'string' && EYE_STYLES.has(value.eyeStyle as ConversationEyeStyle)
      ? value.eyeStyle as ConversationEyeStyle
      : defaults.eyeStyle,
    shellStyle: typeof value.shellStyle === 'string' && SHELL_STYLES.has(value.shellStyle as ConversationShellStyle)
      ? value.shellStyle as ConversationShellStyle
      : defaults.shellStyle,
    motionStyle: typeof value.motionStyle === 'string' && MOTION_STYLES.has(value.motionStyle as FaceMotionStyle)
      ? value.motionStyle as FaceMotionStyle
      : defaults.motionStyle,
    gestureMode: typeof value.gestureMode === 'string' && GESTURE_MODES.has(value.gestureMode as FaceGestureMode)
      ? value.gestureMode as FaceGestureMode
      : value.reactiveGestures === false || value.gesture === 'none'
        ? 'off'
        : defaults.gestureMode,
    gestureStyle: typeof value.gestureStyle === 'string' && GESTURE_STYLES.has(value.gestureStyle as ConversationGestureStyle)
      ? value.gestureStyle as ConversationGestureStyle
      : value.handStyle === 'robotic' || value.handStyle === 'hologram'
        ? value.handStyle
        : defaults.gestureStyle,
    useProfileColors: typeof value.useProfileColors === 'boolean'
      ? value.useProfileColors
      : defaults.useProfileColors,
    primaryColor: validColor(value.primaryColor, defaults.primaryColor),
    secondaryColor: validColor(value.secondaryColor, defaults.secondaryColor),
    eyeScale: clampNumber(value.eyeScale, defaults.eyeScale, 0.75, 1.3),
    mouthScale: clampNumber(value.mouthScale, defaults.mouthScale, 0.75, 1.35),
    glowIntensity: clampNumber(value.glowIntensity, defaults.glowIntensity, 0, 1.5),
    animationIntensity: clampNumber(value.animationIntensity, defaults.animationIntensity, 0, 1.5),
    showGrid: typeof value.showGrid === 'boolean' ? value.showGrid : defaults.showGrid,
    showRings: typeof value.showRings === 'boolean' ? value.showRings : defaults.showRings,
    showParticles: typeof value.showParticles === 'boolean' ? value.showParticles : defaults.showParticles,
    showHalo: typeof value.showHalo === 'boolean' ? value.showHalo : defaults.showHalo,
    showShoulders: typeof value.showShoulders === 'boolean' ? value.showShoulders : defaults.showShoulders,
    faceParts: sanitizeEditableFaceParts(value.faceParts, defaults.faceParts),
  };
}

export function loadConversationAppearance(storage?: StorageLike): ConversationAppearance {
  if (!storage) return createDefaultConversationAppearance();
  try {
    const saved = storage.getItem(CONVERSATION_APPEARANCE_STORAGE_KEY);
    return saved ? sanitizeConversationAppearance(JSON.parse(saved) as unknown) : createDefaultConversationAppearance();
  } catch {
    return createDefaultConversationAppearance();
  }
}

export function saveConversationAppearance(
  storage: StorageLike,
  appearance: ConversationAppearance,
): void {
  storage.setItem(
    CONVERSATION_APPEARANCE_STORAGE_KEY,
    JSON.stringify(sanitizeConversationAppearance(appearance)),
  );
}
