import {
  CAMERA_MODE_IDS,
  DEFAULT_SETTINGS,
  QUALITY_IDS,
  VISUAL_MODE_IDS,
  type CameraModeId,
  type QualityId,
  type Settings,
  type VisualModeId,
} from './settings';

/** Options that only exist for development, capture and testing. */
export interface RuntimeOptions {
  /** Manual stepping: no requestAnimationFrame loop; driven by window.__synapse. */
  capture: boolean;
  /** Seconds of simulation to pre-roll before the first frame. */
  warmup: number;
  /** Fixed internal render size override, e.g. 3840x2160 (capture only). */
  forceSize: [number, number] | null;
  debug: boolean;
  /** Hold one named camera shot (capture of the perspectives). */
  shot: string | null;
}

/**
 * URL parameters (dev / capture / tests), e.g.
 *   ?quality=championship&mode=original&camera=frontal&seed=7&warmup=40&debug=1
 */
export function parseUrl(search: string): { settings: Partial<Settings>; runtime: RuntimeOptions } {
  const q = new URLSearchParams(search);
  const s: Partial<Settings> = {};
  const num = (k: string): number | undefined => {
    const v = q.get(k);
    if (v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const bool = (k: string): boolean | undefined => {
    const v = q.get(k);
    if (v === null) return undefined;
    return v === '1' || v === 'true' || v === 'on';
  };

  const quality = q.get('quality');
  if (quality && (QUALITY_IDS as string[]).includes(quality)) s.quality = quality as QualityId;
  const mode = q.get('mode');
  if (mode && (VISUAL_MODE_IDS as string[]).includes(mode)) s.mode = mode as VisualModeId;
  const camera = q.get('camera');
  if (camera && (CAMERA_MODE_IDS as string[]).includes(camera)) s.camera = camera as CameraModeId;

  const numericKeys: (keyof Settings)[] = [
    'cameraMotion', 'flowSpeed', 'pulseIntensity', 'pulseFrequency', 'fiberCount', 'matrixDensity',
    'glyphRate', 'cyan', 'magenta', 'gold', 'reflections', 'bloom', 'atmosphere', 'brightness',
    'contrast', 'dof', 'ambientParticles', 'fiberMotion', 'eventFrequency', 'audioSensitivity',
    'fpsLimit', 'seed',
  ];
  for (const k of numericKeys) {
    const v = num(k);
    if (v !== undefined) (s as Record<string, unknown>)[k] = v;
  }
  const boolKeys: (keyof Settings)[] = [
    'resonance', 'cascade', 'reconstruction', 'parallax', 'interactive', 'audio', 'powerSaving', 'showStats',
  ];
  for (const k of boolKeys) {
    const v = bool(k);
    if (v !== undefined) (s as Record<string, unknown>)[k] = v;
  }

  let forceSize: [number, number] | null = null;
  const size = q.get('size');
  if (size) {
    const m = /^(\d+)x(\d+)$/.exec(size);
    if (m) forceSize = [Number(m[1]), Number(m[2])];
  }

  return {
    settings: s,
    runtime: {
      capture: bool('capture') ?? false,
      warmup: num('warmup') ?? 0,
      forceSize,
      debug: bool('debug') ?? false,
      shot: q.get('shot'),
    },
  };
}

export function mergeSettings(base: Settings, patch: Partial<Settings>): Settings {
  return { ...base, ...patch };
}

export { DEFAULT_SETTINGS };
