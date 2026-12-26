// All dimensions are percentages unless the control specifies degrees, pixels or seconds.
// Keep editor labels out of the presentation bundle.
export const FACE_LIMITS = {
  eyeWidth: [65, 125, 100],
  eyeHeight: [50, 135, 100],
  eyeTilt: [-18, 18, 0],
  rim: [0, 150, 100],
  lower: [0, 100, 74],
  glass: [0, 60, 13],
  iris: [50, 115, 100],
  pupil: [45, 130, 100],
  ring: [10, 150, 100],
  sectors: [0, 48, 32],
  outer: [0, 100, 60],
  reflection: [0, 100, 100],
  browWidth: [45, 135, 100],
  browWeight: [25, 200, 100],
  browTilt: [-25, 25, 0],
  arch: [-10, 26, 10],
  browLift: [0, 160, 100],
  lipWidth: [50, 140, 100],
  lipWeight: [30, 180, 100],
  smile: [-16, 27, 11],
  jaw: [20, 155, 100],
  lipFill: [0, 100, 16],
  blink: [0, 200, 100],
  travel: [0, 135, 100],
  breath: [0, 180, 100],
  pulse: [0, 150, 100],
  pulseTime: [600, 4000, 1600],
} as const;

export type DetailKey = keyof typeof FACE_LIMITS;
export const TINT_KEYS = ['leftEye', 'rightEye', 'leftBrow', 'rightBrow', 'mouth', 'iris'] as const;
export type Tint = (typeof TINT_KEYS)[number];
export type FaceDetails = Record<DetailKey, number> & { colors: Partial<Record<Tint, string>> };

export function readFaceDetails(input?: unknown): FaceDetails {
  const data = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const values = {} as Record<DetailKey, number>;
  for (const key of Object.keys(FACE_LIMITS) as DetailKey[]) {
    const [min, max, fallback] = FACE_LIMITS[key];
    const value = data[key];
    values[key] =
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(max, Math.max(min, Math.round(value)))
        : fallback;
  }
  const colors: FaceDetails['colors'] = {};
  if (data.colors && typeof data.colors === 'object') {
    for (const key of TINT_KEYS) {
      const color = (data.colors as Record<string, unknown>)[key];
      if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) colors[key] = color.toLowerCase();
    }
  }
  return { ...values, colors };
}

export function defaultDetails(details: FaceDetails) {
  return (
    !Object.keys(details.colors).length &&
    (Object.keys(FACE_LIMITS) as DetailKey[]).every((key) => details[key] === FACE_LIMITS[key][2])
  );
}
