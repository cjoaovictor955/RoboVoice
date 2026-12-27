import type React from 'react';
import { facePartTranslate } from './faceLayout';
import type { FaceGestureMode, FaceMotionStyle } from './faceBehavior';
import { defaultDetails, readFaceDetails, type FaceDetails } from './faceDetails';

const FACE_MODES = ['evolved', 'legacy'] as const;
const BACKGROUNDS = ['aurora', 'nebula', 'sunset', 'midnight', 'matrix'] as const;
const FACE_SHAPES = ['soft-square', 'oval', 'round', 'wide', 'android', 'shield'] as const;
const EYE_STYLES = ['orb', 'capsule', 'minimal', 'digital', 'anime', 'pixel'] as const;
const SHELL_STYLES = ['glass', 'porcelain', 'carbon', 'hologram'] as const;
const GESTURE_STYLES = ['organic', 'robotic', 'hologram'] as const;

export type ConversationBackground = typeof BACKGROUNDS[number];
export type ConversationFaceMode = typeof FACE_MODES[number];
export type ConversationFaceShape = typeof FACE_SHAPES[number];
export type ConversationEyeStyle = typeof EYE_STYLES[number];
export type ConversationShellStyle = typeof SHELL_STYLES[number];
export type ConversationGestureStyle = typeof GESTURE_STYLES[number];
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

export interface FaceEditor {
  active: boolean;
  selectedPart: EditableFacePartId | null;
  onPointerDown: (part: EditableFacePartId, event: React.PointerEvent<HTMLElement | SVGSVGElement>) => void;
  onScale: (part: EditableFacePartId, delta: number) => void;
}

export function partBindings(parts: EditableFaceParts, accent: string, editor?: FaceEditor, overlay = false) {
  const active = editor?.active;
  return (part: EditableFacePartId, paint?: React.CSSProperties) => {
    const selected = active && editor.selectedPart === part;
    const style: React.CSSProperties = {
      ...paint,
      translate: facePartTranslate(part, parts[part]),
      scale: parts[part].scale,
      cursor: active ? 'grab' : undefined,
      outline: selected ? `2px solid ${accent}` : active ? '1px dashed rgba(255,255,255,.2)' : undefined,
      outlineOffset: selected ? '6px' : '3px',
      touchAction: active ? 'none' : undefined,
      pointerEvents: active && overlay ? 'auto' : undefined,
    };
    return {
      style,
      onPointerDown: active ? (event: React.PointerEvent<HTMLElement | SVGSVGElement>) => editor.onPointerDown(part, event) : undefined,
      onWheel: active ? (event: React.WheelEvent<HTMLElement | SVGSVGElement>) => {
        event.preventDefault();
        event.stopPropagation();
        editor.onScale(part, event.deltaY < 0 ? .05 : -.05);
      } : undefined,
    };
  };
}

function rgb(color: string): string {
  const normalized = color.trim().replace('#', '');
  if (!/^[\da-f]{6}$/iu.test(normalized)) return '34, 211, 238';
  const value = Number.parseInt(normalized, 16);
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

export function colorWithAlpha(color: string, alpha: number): string {
  return `rgba(${rgb(color)}, ${Math.min(1, Math.max(0, alpha))})`;
}

export function facePalette(primary: string, secondary: string): React.CSSProperties & Record<'--rv-face-a' | '--rv-face-b', string> {
  return { '--rv-face-a': rgb(primary), '--rv-face-b': rgb(secondary) };
}

export function faceSides(accent: string, secondary: string) {
  return [
    { ear: 'leftEar', brow: 'leftBrow', color: accent, left: true },
    { ear: 'rightEar', brow: 'rightBrow', color: secondary, left: false },
  ] as const;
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

function option<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return choices.find(choice => choice === value) ?? fallback;
}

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

  const flag = (field: keyof ConversationAppearance) => {
    const saved = value[field];
    return typeof saved === 'boolean' ? saved : defaults[field] === true;
  };
  const legacyMode = value.reactiveGestures === false || value.gesture === 'none' ? 'off' : defaults.gestureMode;
  const legacyStyle = option(value.handStyle, ['robotic', 'hologram'], defaults.gestureStyle);
  return {
    details: readFaceDetails(value.details),
    lightweight: flag('lightweight'),
    faceMode: option(value.faceMode, FACE_MODES, defaults.faceMode),
    background: option(value.background, BACKGROUNDS, defaults.background),
    faceShape: option(value.faceShape, FACE_SHAPES, defaults.faceShape),
    eyeStyle: option(value.eyeStyle, EYE_STYLES, defaults.eyeStyle),
    shellStyle: option(value.shellStyle, SHELL_STYLES, defaults.shellStyle),
    motionStyle: option(value.motionStyle, ['calm', 'natural', 'expressive'], defaults.motionStyle),
    gestureMode: option(value.gestureMode, ['contextual', 'off'], legacyMode),
    gestureStyle: option(value.gestureStyle, GESTURE_STYLES, legacyStyle),
    useProfileColors: flag('useProfileColors'),
    primaryColor: validColor(value.primaryColor, defaults.primaryColor),
    secondaryColor: validColor(value.secondaryColor, defaults.secondaryColor),
    eyeScale: clampNumber(value.eyeScale, defaults.eyeScale, 0.75, 1.3),
    mouthScale: clampNumber(value.mouthScale, defaults.mouthScale, 0.75, 1.35),
    glowIntensity: clampNumber(value.glowIntensity, defaults.glowIntensity, 0, 1.5),
    animationIntensity: clampNumber(value.animationIntensity, defaults.animationIntensity, 0, 1.5),
    showGrid: flag('showGrid'),
    showRings: flag('showRings'),
    showParticles: flag('showParticles'),
    showHalo: flag('showHalo'),
    showShoulders: flag('showShoulders'),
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
