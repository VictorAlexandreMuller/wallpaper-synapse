// SYNAPSE desktop host bridge — injected by SynapseWallpaper.exe before any page script runs.
// It emulates the Wallpaper Engine web-wallpaper API on top of WebView2 messaging, so the
// wallpaper build runs unmodified:
//   window.wallpaperPropertyListener.applyUserProperties / applyGeneralProperties / setPaused
//   window.wallpaperRegisterAudioListener(cb)   (128 samples: 64 left + 64 right, 0..1)
// plus desktop mouse forwarding (the wallpaper window sits behind the icons and gets no input).
(() => {
  'use strict';
  if (!location.pathname.startsWith('/wallpaper/')) return;
  const wv = window.chrome && window.chrome.webview;
  if (!wv) return;

  let listener = null;
  let audioCb = null;
  let initApplied = false;

  // While the host has the wallpaper paused, requestAnimationFrame callbacks are parked instead of
  // scheduled, so a paused page costs nothing: its frame loop no longer wakes the renderer and the GPU
  // process at every display refresh (179 Hz here) just to return early. Wallpaper Engine gets the
  // same effect by suspending its browser. The loop resumes on the first unpaused frame.
  const nativeRAF = window.requestAnimationFrame.bind(window);
  let hostPaused = false;
  let parked = [];
  window.requestAnimationFrame = (cb) => {
    if (hostPaused) { parked.push(cb); return 0; }
    return nativeRAF(cb);
  };
  const setPaused = (p) => {
    if (listener && listener.setPaused) listener.setPaused(p);
    hostPaused = p;
    if (!p && parked.length) {
      const q = parked;
      parked = [];
      for (const cb of q) nativeRAF(cb);
    }
  };

  // Starting paused (e.g. a maximized window covers the monitor): let the wallpaper draw its first frame
  // before pausing, so what shows when the window goes away is the scene, not an empty page.
  let pendingInitPause = false;
  const pauseAfterFirstFrame = () => {
    pendingInitPause = true;
    const t0 = performance.now();
    const tick = () => {
      if (!pendingInitPause) return;
      const app = window.__synapse && window.__synapse.app;
      if ((app && app.now > 0) || performance.now() - t0 > 2000) {
        pendingInitPause = false;
        setPaused(true);
      } else nativeRAF(tick);
    };
    nativeRAF(tick);
  };

  // Workaround for the web build: its applySettings() re-sizes only on a quality change, so a live
  // 'powersaving' toggle capped the fps but kept the full internal resolution / reflections / streaks
  // until the next resize. A synthetic resize applies the whole power-saving mode at once.
  let lastPowerSaving = null; // unknown until the first props message
  const applyProps = (l, props) => {
    if (!l || !l.applyUserProperties || !props) return;
    l.applyUserProperties(props);
    if (props.powersaving) {
      const v = !!props.powersaving.value;
      if (v !== (lastPowerSaving ?? false)) window.dispatchEvent(new Event('resize')); // page default: off
      lastPowerSaving = v;
    }
  };

  const applyInit = (l) => {
    if (initApplied || !l) return;
    initApplied = true;
    const init = window.__SYNAPSE_INIT__ || {};
    try {
      if (init.props) applyProps(l, init.props);
      if (init.fps && l.applyGeneralProperties) l.applyGeneralProperties({ fps: init.fps });
      if (init.paused) pauseAfterFirstFrame();
    } catch (e) {
      wv.postMessage({ t: 'error', msg: 'init: ' + (e && e.message) });
    }
  };

  // The wallpaper installs its listener synchronously while loading; the initial properties are
  // delivered at that exact moment so the world is built once, with the user's settings.
  Object.defineProperty(window, 'wallpaperPropertyListener', {
    configurable: true,
    get: () => listener,
    set: (v) => {
      listener = v;
      applyInit(v);
    },
  });
  window.wallpaperRegisterAudioListener = (cb) => {
    audioCb = typeof cb === 'function' ? cb : null;
  };

  const mouse = (type, x, y) => {
    const init = { clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true, cancelable: true, view: window };
    window.dispatchEvent(new MouseEvent(type, init));
  };

  wv.addEventListener('message', (ev) => {
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    try {
      switch (m.t) {
        case 'props': applyProps(listener, m.v); break;
        case 'fps': if (listener && listener.applyGeneralProperties) listener.applyGeneralProperties({ fps: m.v }); break;
        case 'pause':
          if (m.v && pendingInitPause) break; // already pausing right after the first frame
          pendingInitPause = false;
          setPaused(!!m.v);
          break;
        case 'audio': if (audioCb && Array.isArray(m.v)) audioCb(m.v); break;
        case 'move': mouse('mousemove', m.x, m.y); break;
        case 'down': mouse('mousemove', m.x, m.y); mouse('mousedown', m.x, m.y); mouse('mouseup', m.x, m.y); break;
        case 'dbl': mouse('dblclick', m.x, m.y); break;
        case 'trigger': if (window.__synapse && window.__synapse.trigger) window.__synapse.trigger(m.v); break;
      }
    } catch (e) {
      wv.postMessage({ t: 'error', msg: String(m.t) + ': ' + (e && e.message) });
    }
  });

  window.addEventListener('error', (e) => wv.postMessage({ t: 'error', msg: String(e.message || e) }));

  // Report readiness (and which GPU WebGL really runs on) once the wallpaper has booted.
  const started = performance.now();
  const poll = setInterval(() => {
    if (!window.__synapseReady && performance.now() - started < 30000) return;
    clearInterval(poll);
    let renderer = '', vendor = '';
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
        vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);
      }
      const lose = gl && gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    } catch (e) { /* ignore */ }
    wv.postMessage({ t: 'ready', ok: !!window.__synapseReady, renderer, vendor, w: innerWidth, h: innerHeight, dpr: devicePixelRatio });
  }, 100);
})();
