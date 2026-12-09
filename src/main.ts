/**
 * SYNAPSE — The Architecture of Intelligence
 * Entry point: settings (defaults ← URL ← Wallpaper Engine), app bootstrap, capture API.
 */
import { App } from './core/App';
import { DEFAULT_SETTINGS, type Settings } from './config/settings';
import { parseUrl } from './config/urlParams';
import { installWallpaperEngine } from './wallpaper-engine/WEBridge';

const canvas = document.getElementById('synapse') as HTMLCanvasElement;
const statsEl = document.getElementById('synapse-stats');
const { settings: urlSettings, runtime } = parseUrl(location.search);
const settings: Settings = { ...DEFAULT_SETTINGS, ...urlSettings };

function fatal(msg: string): void {
  document.body.style.background = '#000a28';
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:auto 0 24px 0;text-align:center;color:#6fa8ff;font:14px Consolas,monospace;opacity:.7';
  el.textContent = msg;
  document.body.appendChild(el);
}

let app: App | null = null;
// Properties may arrive before or after the app is created: buffer them.
let pending: Partial<Settings> = {};
let pendingFps = 0;
let pendingPaused = false;

// Must be installed synchronously during load (WE sends initial properties right after load).
installWallpaperEngine({
  applySettings(patch) {
    if (app) app.applySettings(patch);
    else pending = { ...pending, ...patch };
  },
  setFps(fps) {
    app?.setFps(fps);
    pendingFps = fps;
  },
  setPaused(p) {
    app?.setPaused(p);
    pendingPaused = p;
  },
  audio(samples) {
    app?.audio.receive(samples, app.now);
  },
});
function boot(): void {
  // (no probe getContext call: the first call would lock the context attributes)
  if (typeof WebGL2RenderingContext === 'undefined') {
    fatal('SYNAPSE requires WebGL 2.0');
    return;
  }
  try {
    app = new App(canvas, statsEl, { ...settings, ...pending }, runtime);
    if (pendingFps) app.setFps(pendingFps);
    if (pendingPaused) app.setPaused(true);
    pending = {};
    app.start();
  } catch (e) {
    console.error(e);
    fatal('SYNAPSE failed to start: ' + (e as Error).message);
    return;
  }

  // capture / automation API (used by scripts/capture.mjs and tests)
  const a = app;
  (window as unknown as { __synapse: unknown }).__synapse = {
    app: a,
    advance: (seconds: number, dt = 1 / 30) => a.advance(seconds, dt),
    step: (dt: number) => a.step(dt),
    render: () => a.render(),
    stats: () => a.stats(),
    set: (patch: Partial<Settings>) => a.applySettings(patch),
    trigger: (name: string) => {
      const d = a.worldState?.director;
      if (!d) return;
      if (name === 'resonance') d.triggerResonance(a.now);
      if (name === 'cascade') d.triggerCascade(a.now);
      if (name === 'reconstruction') d.triggerReconstruction(a.now);
    },
    // three.js caches the WEBGL_lose_context extension (it cannot be re-queried once lost)
    loseContext: () => {
      a.renderer.forceContextLoss();
      return true;
    },
    restoreContext: () => a.renderer.forceContextRestore(),
  };
  (window as unknown as { __synapseReady: boolean }).__synapseReady = true;
}

boot();
