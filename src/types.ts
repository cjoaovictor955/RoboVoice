export type EyeStyle =
  | 'cyber_glow'
  | 'segmented_led'
  | 'retina_rings'
  | 'anime_slit'
  | 'pixel_matrix'
  | 'neon_minimal';

export type MouthStyle =
  | 'cyber_viseme'
  | 'spectrum_equalizer'
  | 'matrix_dots'
  | 'neon_aperture'
  | 'segmented_bars';

export type Expression =
  | 'neutral'
  | 'happy'
  | 'talking'
  | 'surprised'
  | 'focused'
  | 'thinking'
  | 'sleepy'
  | 'glitch';

export type VisemeType =
  | 'REST'    // Silence / resting mouth
  | 'AA'      // A, Á, Â, Ã (Open jaw; isolated H is silent)
  | 'EE'      // E, É, Ê, I, Í, Y (Wide horizontal)
  | 'OO'      // O, Ó, Ô, U, Ú, W (Round circle)
  | 'FV'      // F, V (Teeth on lower lip)
  | 'TH_SZ'   // S, Z, C, Ç, T, D, N, L, R (Teeth slightly open)
  | 'MBP'     // M, B, P (Lips pressed tight)
  | 'SMILE'   // Positive cheerful arc
  | 'SURPRISE';// Tall shock O

export interface VisemeMorphTarget {
  openY: number;      // 0 to 1 (mouth vertical opening)
  scaleX: number;     // 0.4 to 1.6 (mouth horizontal stretch)
  roundness: number;  // 0 (straight line/box) to 1 (perfect circle/smooth arc)
  curve: number;      // -1 (sad) to 0 (flat) to 1 (smile)
  teeth: number;      // 0 (none) to 1 (full teeth/bars visible)
  glowBoost: number;  // 1 to 2
}

export type AudioFilterType =
  | 'natural'
  | 'cyber_robot'
  | 'metallic_echo'
  | 'deep_bass_ai'
  | 'radio_comm';

export type TTSEngineType = 'groq' | 'azure' | 'openai' | 'elevenlabs' | 'webspeech';
export type AppTab = 'studio' | 'chat' | 'profiles' | 'history' | 'lab';

export interface GroqTTSConfig {
  apiKey: string;
  model: string;
  voice: string;
  speed: number;
}

export interface OpenAITTSConfig {
  apiKey: string;
  model: string;
  voice: string;
  speed: number;
}

export interface ElevenLabsTTSConfig {
  apiKey: string;
  voiceId: string;
  modelId: string;
}

export interface AvatarProfile {
  id: string;
  name: string;
  tagline: string;
  isPreset?: boolean;
  eyeStyle: EyeStyle;
  mouthStyle: MouthStyle;
  eyeColor: string;
  mouthColor: string;
  chassisColor: string;
  accentGlow: string;
  bgAtmosphere: 'oled_dark' | 'grid_cyber' | 'hologram' | 'blueprint';
  voiceURI?: string;
  lang: string;
  pitch: number;      // 0.5 to 2.0 (default 1.0)
  rate: number;       // 0.5 to 2.0 (default 1.0)
  volume: number;     // 0 to 1 (default 1.0)
  audioFilter: AudioFilterType;
  defaultExpression: Expression;
  pupilTracking: boolean;
  blinkInterval: number; // in seconds, e.g. 3.5
}

export interface SpeechHistoryItem {
  id: string;
  text: string;
  timestamp: number;
  durationSec: number;
  profileId: string;
  profileName: string;
  voiceName: string;
  lang: string;
  pitch: number;
  rate: number;
  volume?: number;
  audioFilter: AudioFilterType;
  ttsEngine?: TTSEngineType;
  voiceId?: string;
  modelId?: string;
  hasStoredAudio?: boolean;
  favorite?: boolean;
  audioBlobUrl?: string;
}

export interface WordTiming {
  word: string;
  charIndex: number;
  charLength: number;
  startSec?: number;
  durationSec?: number;
}
