/**
 * User-facing settings, quality presets and visual modes.
 * Wallpaper Engine properties (project.json) and URL parameters both map onto `Settings`.
 */

export type QualityId = 'eco' | 'balanced' | 'ultra' | 'championship';
export type CameraModeId = 'static' | 'cinematic' | 'frontal' | 'perspective' | 'interactive' | 'showcase';
export type VisualModeId =
  | 'original'
  | 'optical'
  | 'quantum'
  | 'deepspace'
  | 'cyan'
  | 'golden'
  | 'magenta'
  | 'championship';

export interface Settings {
  quality: QualityId;
  mode: VisualModeId;
  camera: CameraModeId;
  /** 0..2, 1 = default (reduced amplitude, comfortable for daily use). */
  cameraMotion: number;
  flowSpeed: number;
  pulseIntensity: number;
  pulseFrequency: number;
  /** 0 = follow the quality preset. */
  fiberCount: number;
  matrixDensity: number;
  glyphRate: number;
  cyan: number;
  magenta: number;
  gold: number;
  reflections: number;
  bloom: number;
  atmosphere: number;
  brightness: number;
  contrast: number;
  dof: number;
  ambientParticles: number;
  fiberMotion: number;
  resonance: boolean;
  cascade: boolean;
  reconstruction: boolean;
  eventFrequency: number;
  parallax: boolean;
  interactive: boolean;
  audio: boolean;
  audioSensitivity: number;
  powerSaving: boolean;
  /** 0 = no extra cap (Wallpaper Engine's FPS setting still applies). */
  fpsLimit: number;
  /** 0 = random every launch. */
  seed: number;
  showStats: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'ultra',
  mode: 'original',
  camera: 'cinematic',
  cameraMotion: 1,
  flowSpeed: 1,
  pulseIntensity: 1,
  pulseFrequency: 1,
  fiberCount: 0,
  matrixDensity: 1,
  glyphRate: 1,
  cyan: 1,
  magenta: 1,
  gold: 1,
  reflections: 1,
  bloom: 1,
  atmosphere: 1,
  brightness: 1,
  contrast: 1,
  dof: 1,
  ambientParticles: 1,
  fiberMotion: 1,
  resonance: true,
  cascade: true,
  reconstruction: true,
  eventFrequency: 1,
  parallax: true,
  interactive: true,
  audio: false,
  audioSensitivity: 1,
  powerSaving: false,
  fpsLimit: 0,
  seed: 0,
  showStats: false,
};

export interface QualityPreset {
  /** Multiplier on the canvas' device-pixel size. 1 = native. */
  renderScale: number;
  msaa: number;
  /** Reflection render target size relative to the main target. */
  reflectionScale: number;
  emissionMap: [number, number];
  bloomLevels: number;
  streaks: boolean;
  fibers: number;
  matrixCols: [number, number, number];
  matrixLayers: number;
  maxPhotons: number;
  ambient: number;
  dissipation: number;
  fpsCap: number;
  /** Adaptive resolution allowed (never in World Championship). */
  adaptive: boolean;
}

export const QUALITY: Record<QualityId, QualityPreset> = {
  eco: {
    renderScale: 0.6,
    msaa: 0,
    reflectionScale: 0.3,
    emissionMap: [256, 128],
    bloomLevels: 5,
    streaks: false,
    fibers: 96,
    matrixCols: [70, 0, 0],
    matrixLayers: 1,
    maxPhotons: 256,
    ambient: 350,
    dissipation: 160,
    fpsCap: 30,
    adaptive: true,
  },
  balanced: {
    renderScale: 0.8,
    msaa: 0,
    reflectionScale: 0.4,
    emissionMap: [384, 192],
    bloomLevels: 6,
    streaks: false,
    fibers: 144,
    matrixCols: [80, 56, 0],
    matrixLayers: 2,
    maxPhotons: 512,
    ambient: 800,
    dissipation: 320,
    fpsCap: 60,
    adaptive: true,
  },
  ultra: {
    renderScale: 1,
    msaa: 2,
    reflectionScale: 0.5,
    emissionMap: [512, 256],
    bloomLevels: 7,
    streaks: true,
    fibers: 192,
    matrixCols: [84, 64, 48],
    matrixLayers: 3,
    maxPhotons: 768,
    ambient: 1300,
    dissipation: 480,
    fpsCap: 0,
    adaptive: true,
  },
  championship: {
    renderScale: 1,
    msaa: 4,
    reflectionScale: 0.6,
    emissionMap: [640, 320],
    bloomLevels: 7,
    streaks: true,
    fibers: 240,
    matrixCols: [88, 68, 52],
    matrixLayers: 3,
    maxPhotons: 1024,
    ambient: 1900,
    dissipation: 640,
    fpsCap: 0,
    adaptive: false,
  },
};

/** Linear-light RGB triplet. */
export type RGB = [number, number, number];

/** Everything a visual mode can change. Interpolated smoothly on mode switches. */
export interface Look {
  /** Palette: matrix blue, cyan, magenta, gold, white, matrix cyan accent. */
  blue: RGB;
  cyan: RGB;
  magenta: RGB;
  gold: RGB;
  white: RGB;
  accent: RGB;
  floorBase: RGB;
  floorGlow: RGB;
  sky: RGB;
  fiberGain: number;
  photonGain: number;
  matrixGain: number;
  nodeGain: number;
  reflection: number;
  floorLight: number;
  ambient: number;
  exposure: number;
  saturation: number;
  contrast: number;
  bloom: number;
  streak: number;
  pulseRate: number;
  eventRate: number;
}

/** sRGB hex → linear RGB. */
export function hexLinear(hex: string, gain = 1): RGB {
  const v = parseInt(hex.replace('#', ''), 16);
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return [f((v >> 16) & 255) * gain, f((v >> 8) & 255) * gain, f(v & 255) * gain];
}

/** Palette extracted from the references (scripts/extract-palette.mjs), see docs/ART_DIRECTION.md. */
const BASE_LOOK: Look = {
  blue: hexLinear('#1668e8'),
  cyan: hexLinear('#19c8ff'),
  magenta: hexLinear('#ff3ba8'),
  gold: hexLinear('#ffb648'),
  white: hexLinear('#e5f6ff'),
  accent: hexLinear('#22f2ff'),
  floorBase: hexLinear('#041650'),
  floorGlow: hexLinear('#1846c8'),
  sky: hexLinear('#020c30'),
  fiberGain: 1,
  photonGain: 1,
  matrixGain: 1,
  nodeGain: 1,
  reflection: 1,
  floorLight: 1,
  ambient: 1,
  exposure: 1,
  saturation: 1,
  contrast: 1,
  bloom: 1,
  streak: 1,
  pulseRate: 1,
  eventRate: 1,
};

export const VISUAL_MODES: Record<VisualModeId, Look> = {
  original: BASE_LOOK,
  optical: {
    ...BASE_LOOK,
    fiberGain: 1.3,
    photonGain: 1.35,
    matrixGain: 0.62,
    nodeGain: 0.9,
    pulseRate: 1.6,
    bloom: 1.1,
  },
  quantum: {
    ...BASE_LOOK,
    fiberGain: 0.62,
    photonGain: 0.9,
    matrixGain: 1.3,
    nodeGain: 1.45,
    eventRate: 1.6,
    floorLight: 1.15,
  },
  deepspace: {
    ...BASE_LOOK,
    floorBase: hexLinear('#000514'),
    floorGlow: hexLinear('#05144a'),
    sky: hexLinear('#00030d'),
    reflection: 0.35,
    floorLight: 0.45,
    ambient: 0.5,
    contrast: 1.12,
    exposure: 1.05,
  },
  cyan: {
    ...BASE_LOOK,
    blue: hexLinear('#1477ff'),
    cyan: hexLinear('#19d8ff'),
    magenta: hexLinear('#3b8cff'),
    gold: hexLinear('#9ff4ff'),
    accent: hexLinear('#7ffcff'),
    saturation: 1.05,
  },
  golden: {
    ...BASE_LOOK,
    blue: hexLinear('#c9781e'),
    cyan: hexLinear('#ffc75a'),
    magenta: hexLinear('#ff8a3a'),
    gold: hexLinear('#ffe08a'),
    accent: hexLinear('#fff0b8'),
    white: hexLinear('#fff4e0'),
    floorBase: hexLinear('#02050f'),
    floorGlow: hexLinear('#2a1a08'),
    sky: hexLinear('#010309'),
    matrixGain: 0.9,
  },
  magenta: {
    ...BASE_LOOK,
    blue: hexLinear('#8a2be8'),
    cyan: hexLinear('#ff6ec7'),
    magenta: hexLinear('#ff3b9d'),
    gold: hexLinear('#ffb0e0'),
    accent: hexLinear('#ff9ae0'),
    white: hexLinear('#ffe8f6'),
    floorGlow: hexLinear('#2a0a4a'),
  },
  championship: {
    ...BASE_LOOK,
    fiberGain: 1.1,
    photonGain: 1.15,
    reflection: 1.25,
    floorLight: 1.1,
    bloom: 1.12,
    streak: 1.4,
    exposure: 1.04,
    eventRate: 1.35,
    pulseRate: 1.2,
  },
};

export const VISUAL_MODE_IDS = Object.keys(VISUAL_MODES) as VisualModeId[];
export const CAMERA_MODE_IDS: CameraModeId[] = ['static', 'cinematic', 'frontal', 'perspective', 'interactive', 'showcase'];
export const QUALITY_IDS: QualityId[] = ['eco', 'balanced', 'ultra', 'championship'];

export function cloneLook(l: Look): Look {
  return JSON.parse(JSON.stringify(l)) as Look;
}

/** In-place interpolation of every numeric field of a Look. */
export function lerpLook(out: Look, target: Look, k: number): void {
  const o = out as unknown as Record<string, number | number[]>;
  const t = target as unknown as Record<string, number | number[]>;
  for (const key of Object.keys(t)) {
    const tv = t[key]!;
    if (Array.isArray(tv)) {
      const ov = o[key] as number[];
      for (let i = 0; i < tv.length; i++) ov[i] = ov[i]! + (tv[i]! - ov[i]!) * k;
    } else {
      o[key] = (o[key] as number) + (tv - (o[key] as number)) * k;
    }
  }
}
