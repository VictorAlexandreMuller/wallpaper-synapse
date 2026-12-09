import type { Settings } from '../config/settings';
import PROPERTIES from './properties.json';

interface PropDef {
  key: string;
  setting?: string;
  type: string;
  scale?: number;
}

interface WEProp {
  value: unknown;
}

/** Callbacks the wallpaper exposes to Wallpaper Engine (documented web wallpaper API). */
export interface WEHandlers {
  applySettings(patch: Partial<Settings>): void;
  setFps(fps: number): void;
  setPaused(paused: boolean): void;
  audio(samples: number[]): void;
}

declare global {
  interface Window {
    wallpaperPropertyListener?: {
      applyUserProperties?: (p: Record<string, WEProp>) => void;
      applyGeneralProperties?: (p: Record<string, unknown>) => void;
      setPaused?: (paused: boolean) => void;
    };
    wallpaperRegisterAudioListener?: (cb: ((samples: number[]) => void) | null) => void;
  }
}

/** Maps a raw WE property map onto a partial Settings patch. Exported for unit tests. */
export function mapProperties(props: Record<string, WEProp>): Partial<Settings> {
  const patch: Record<string, unknown> = {};
  for (const def of PROPERTIES as PropDef[]) {
    if (!def.setting) continue;
    const p = props[def.key];
    if (!p || p.value === undefined) continue;
    const v = p.value;
    switch (def.type) {
      case 'slider':
        patch[def.setting] = Number(v) * (def.scale ?? 1);
        break;
      case 'bool':
        patch[def.setting] = v === true || v === 'true';
        break;
      case 'combo':
        patch[def.setting] = def.setting === 'fiberCount' ? Number(v) : String(v);
        break;
      default:
        patch[def.setting] = v;
    }
  }
  return patch as Partial<Settings>;
}

/**
 * Installs window.wallpaperPropertyListener and the audio listener.
 * Must run synchronously during page load (WE sends the initial properties once, right after load).
 */
export function installWallpaperEngine(h: WEHandlers): boolean {
  window.wallpaperPropertyListener = {
    applyUserProperties(props) {
      const patch = mapProperties(props);
      if (Object.keys(patch).length) h.applySettings(patch);
    },
    applyGeneralProperties(props) {
      const fps = Number(props.fps);
      if (Number.isFinite(fps) && fps > 0) h.setFps(fps);
    },
    setPaused(paused) {
      h.setPaused(paused);
    },
  };
  if (typeof window.wallpaperRegisterAudioListener === 'function') {
    window.wallpaperRegisterAudioListener((samples) => h.audio(samples));
    return true;
  }
  return false;
}
