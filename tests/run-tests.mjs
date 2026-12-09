// SYNAPSE automated test suite — runs the REAL wallpaper on the real GPU through the locally
// installed Chrome (puppeteer-core, nothing downloaded).
//
//   node tests/run-tests.mjs [--base dist|URL] [--only 'part of name|other'] [--verbose]
//
// Default target: the production build loaded from file:// (exactly what Wallpaper Engine
// loads). Results: console + tests/results/latest.json.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser, GPU_ARGS } from '../scripts/browser-path.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
    return acc;
  }, []),
);
let BASE = args.base ?? 'dist';
if (BASE === 'dist') BASE = pathToFileURL(path.resolve('dist/index.html')).href;
// --only takes '|'-separated substrings of test names
const ONLY = args.only ? args.only.split('|') : null;
const PROPS = JSON.parse(fs.readFileSync('src/wallpaper-engine/properties.json', 'utf8'));

// Composition that must never be cropped: focal points → fibres → nexus → matrix body.
const ESSENTIAL = { min: [-9.0, 0.0, -5.4], max: [12.0, 2.3, 5.4] };
// Everything including the monolith / stream origins (must be in frame except in close-ups).
const CORE = { min: [-15.4, 0.0, -5.75], max: [13.0, 2.6, 5.75] };
const SHOTS = ['frontal', 'perspective', 'balanced', 'elevated', 'lateral', 'panoramic', 'intermediate', 'low'];
const CLOSE_UPS = new Set(['perspective', 'lateral', 'low', 'balanced']);

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  args: [...GPU_ARGS, '--window-size=1280,720'],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  protocolTimeout: 900000,
});

const results = [];
let currentLogs = [];
let currentRemote = [];

async function open(query = {}, { viewport = [1280, 720], beforeLoad } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: viewport[0], height: viewport[1], deviceScaleFactor: 1 });
  currentLogs = [];
  currentRemote = [];
  page.on('console', (m) => {
    const t = m.type();
    if (t === 'error' || t === 'warn' || t === 'warning') currentLogs.push(`${t}: ${m.text()}`);
  });
  page.on('pageerror', (e) => currentLogs.push(`pageerror: ${e.message}`));
  page.on('request', (r) => {
    const u = r.url();
    if (!/^(file|data|blob|about|chrome|devtools):/.test(u) && !u.startsWith(new URL(BASE).origin)) currentRemote.push(u);
  });
  if (beforeLoad) await page.evaluateOnNewDocument(beforeLoad);
  const q = new URLSearchParams({ seed: '7', ...query });
  await page.goto(`${BASE}${BASE.includes('?') ? '&' : '?'}${q}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__synapseReady === true', { timeout: 120000 });
  return page;
}

/** Downscaled pixel statistics of the current canvas (preserveDrawingBuffer in capture mode). */
async function pixelStats(page) {
  return page.evaluate(() => {
    const src = document.getElementById('synapse');
    const w = 480;
    const h = Math.max(1, Math.round((src.height / src.width) * w));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let lit = 0;
    let white = 0;
    let hash = 2166136261;
    for (let i = 0; i < d.length; i += 4) {
      const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      sum += l;
      if (l > 0.12) lit++;
      if (l > 0.97) white++;
      hash = Math.imul(hash ^ d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16), 16777619) >>> 0;
    }
    const n = d.length / 4;
    return { mean: sum / n, lit: lit / n, white: white / n, hash: hash.toString(16) };
  });
}

async function test(name, fn) {
  if (ONLY && !ONLY.some((o) => name.includes(o))) return;
  const t0 = Date.now();
  let page = null;
  const ctx = {
    open: async (...a) => (page = await open(...a)),
    get page() {
      return page;
    },
  };
  const checks = [];
  const check = (label, ok, detail = '') => checks.push({ label, ok: !!ok, detail: String(detail) });
  try {
    await fn(ctx, check);
  } catch (e) {
    checks.push({ label: 'exception', ok: false, detail: e.stack ?? String(e) });
  }
  if (page) {
    const errs = currentLogs.filter((l) => !/GPU stall due to ReadPixels/.test(l));
    check('no console errors / warnings', errs.length === 0, errs.slice(0, 5).join(' | '));
    check('no remote requests (offline)', currentRemote.length === 0, currentRemote.slice(0, 5).join(' '));
    await page.close().catch(() => {});
  }
  const ok = checks.every((c) => c.ok);
  results.push({ name, ok, ms: Date.now() - t0, checks });
  console.log(`${ok ? '✓' : '✗'} ${name}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  for (const c of checks) if (!c.ok || args.verbose) console.log(`    ${c.ok ? '·' : '✗'} ${c.label}${c.detail ? '  — ' + c.detail.slice(0, 400) : ''}`);
}

// ─────────────────────────────────────────────────────────────────────────────

await test('offline load + first frame', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1920x1080', warmup: '20' });
  await p.evaluate(() => window.__synapse.render());
  const px = await pixelStats(p);
  const st = await p.evaluate(() => window.__synapse.stats());
  check('frame is not black', px.mean > 0.03 && px.lit > 0.03, JSON.stringify(px));
  check('frame is not blown out', px.white < 0.02, `white ${(px.white * 100).toFixed(2)} %`);
  check('photons in flight after 20 s', st.photons > 0, st.photons);
  check('glyph count within 2,000–12,000', st.glyphs >= 2000 && st.glyphs <= 12000, st.glyphs);
  check('fibres within 90–240', st.fibers >= 90 && st.fibers <= 240, st.fibers);
});

await test('Wallpaper Engine user properties', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1280x720' });
  // 1 · every property at its project.json default must map without error
  const defaults = Object.fromEntries(PROPS.filter((d) => d.setting).map((d) => [d.key, { value: d.value }]));
  const after = await p.evaluate((props) => {
    window.wallpaperPropertyListener.applyUserProperties(props);
    return window.__synapse.app.settings;
  }, defaults);
  for (const d of PROPS.filter((x) => x.setting)) {
    const expect = d.type === 'slider' ? d.value * (d.scale ?? 1) : d.type === 'combo' && d.setting === 'fiberCount' ? Number(d.value) : d.value;
    const got = after[d.setting];
    check(`default ${d.key} → ${d.setting}`, typeof expect === 'number' ? Math.abs(got - expect) < 1e-9 : got === expect, `${JSON.stringify(got)} vs ${JSON.stringify(expect)}`);
  }
  // 2 · live changes, including a structural one (fibre count → world rebuild)
  const live = await p.evaluate(() => {
    const L = window.wallpaperPropertyListener;
    L.applyUserProperties({ flowspeed: { value: 150 }, visualmode: { value: 'golden' }, fibercount: { value: '96' }, neuralcascade: { value: false } });
    window.__synapse.step(1 / 60);
    window.__synapse.render();
    const s = window.__synapse.app.settings;
    return { flow: s.flowSpeed, mode: s.mode, fibers: window.__synapse.stats().fibers, cascade: s.cascade };
  });
  check('slider scale (150 % → 1.5)', Math.abs(live.flow - 1.5) < 1e-9, live.flow);
  check('combo visual mode', live.mode === 'golden', live.mode);
  check('structural rebuild: 96 fibres', live.fibers === 96, live.fibers);
  check('bool toggle', live.cascade === false, live.cascade);
});

await test('FPS limit + pause (WE general properties)', async (t, check) => {
  const p = await t.open({ size: '1280x720', quality: 'balanced' });
  await new Promise((r) => setTimeout(r, 1500));
  const measure = (ms) =>
    p.evaluate(
      (ms) =>
        new Promise((res) => {
          const a = window.__synapse.app;
          const n0 = a.now;
          const t0 = performance.now();
          setTimeout(() => res({ simRate: (a.now - n0) / ((performance.now() - t0) / 1000), fps: a.perf.fps }), ms);
        }),
      ms,
    );
  await p.evaluate(() => window.wallpaperPropertyListener.applyGeneralProperties({ fps: 30 }));
  await new Promise((r) => setTimeout(r, 1200));
  const lim = await measure(2500);
  check('fps 30 limit respected', lim.fps > 24 && lim.fps < 33.5, lim.fps.toFixed(1));
  check('simulation stays real-time under the limit', lim.simRate > 0.85 && lim.simRate < 1.15, lim.simRate.toFixed(3));
  await p.evaluate(() => window.wallpaperPropertyListener.setPaused(true));
  const paused = await measure(1200);
  check('paused: simulation frozen', paused.simRate < 0.01, paused.simRate.toFixed(4));
  await p.evaluate(() => window.wallpaperPropertyListener.setPaused(false));
  await new Promise((r) => setTimeout(r, 300));
  const resumed = await measure(1200);
  check('resumed without a time jump', resumed.simRate > 0.8 && resumed.simRate < 1.2, resumed.simRate.toFixed(3));
});

const ASPECTS = [
  ['1920x1080', '16:9 FHD'],
  ['2560x1440', '16:9 QHD'],
  ['3840x2160', '16:9 4K'],
  ['1920x1200', '16:10'],
  ['3440x1440', '21:9 ultrawide'],
  ['5120x1440', '32:9 super-ultrawide'],
  ['7680x4320', '8K'],
  ['1080x1920', 'portrait 9:16'],
];
await test('resolutions, aspect ratios and framing (no cropping)', async (t, check) => {
  for (const [size, label] of ASPECTS) {
    const p = await t.open({ capture: '1', size, warmup: '8', quality: 'ultra' });
    const r = await p.evaluate(
      ({ shots, ess, core, closeUps }) => {
        const S = window.__synapse;
        const out = [];
        const corners = (b) => {
          const pts = [];
          for (let i = 0; i < 8; i++) pts.push([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
          return pts;
        };
        for (const shot of shots) {
          S.app.rig.fixedShot = shot;
          S.step(1 / 60);
          const cam = S.app.rig.camera;
          const v = cam.position.clone();
          const maxNdc = (b) => Math.max(...corners(b).map((c) => { v.set(c[0], c[1], c[2]).project(cam); return Math.max(Math.abs(v.x), Math.abs(v.y)); }));
          out.push({ shot, ess: maxNdc(ess), core: closeUps.includes(shot) ? null : maxNdc(core) });
        }
        S.app.rig.fixedShot = 'balanced';
        S.step(1 / 60);
        S.render();
        const st = S.stats();
        return { out, internal: st.internal, output: st.output };
      },
      { shots: SHOTS, ess: ESSENTIAL, core: CORE, closeUps: [...CLOSE_UPS] },
    );
    const px = await pixelStats(p);
    const worst = r.out.reduce((m, o) => Math.max(m, o.ess, o.core ?? 0), 0);
    const bad = r.out.filter((o) => o.ess > 1 || (o.core ?? 0) > 1).map((o) => `${o.shot}:${o.ess.toFixed(2)}/${o.core?.toFixed(2) ?? '-'}`);
    check(`${label} ${size}: composition inside the frame in all 8 shots`, bad.length === 0, bad.join(' ') || `worst NDC ${worst.toFixed(3)}`);
    check(`${label} ${size}: renders`, px.mean > 0.03, `mean ${px.mean.toFixed(3)} internal ${r.internal.join('×')}`);
    await p.close();
  }
});

await test('quality presets (World Championship never downscales)', async (t, check) => {
  const p = await t.open({ capture: '1', size: '3840x2160', quality: 'eco' });
  for (const q of ['eco', 'balanced', 'ultra', 'championship']) {
    const st = await p.evaluate((q) => {
      const S = window.__synapse;
      S.set({ quality: q });
      S.step(1 / 60);
      S.render();
      return S.stats();
    }, q);
    const scale = st.internal[0] / st.output[0];
    check(`${q}: renders, internal ${st.internal.join('×')} (×${scale.toFixed(2)}), ${st.fibers} fibres, ${st.glyphs} glyphs`, st.glyphs > 0);
    if (q === 'championship') check('championship internal = native 3840×2160', st.internal[0] === 3840 && st.internal[1] === 2160, st.internal.join('×'));
  }
});

await test('visual modes + smooth transitions', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1280x720', warmup: '6' });
  for (const m of ['original', 'optical', 'quantum', 'deepspace', 'cyan', 'golden', 'magenta', 'championship']) {
    await p.evaluate((m) => {
      window.__synapse.set({ mode: m });
      window.__synapse.advance(4, 1 / 30);
      window.__synapse.render();
    }, m);
    const px = await pixelStats(p);
    check(`mode ${m}: visible, not blown out`, px.mean > 0.02 && px.white < 0.03, `mean ${px.mean.toFixed(3)} white ${(px.white * 100).toFixed(2)} %`);
  }
  // transition continuity: one frame into a switch must look close to the previous frame
  const jump = await p.evaluate(() => {
    const S = window.__synapse;
    S.set({ mode: 'original' });
    S.advance(6, 1 / 30);
    const mean = () => {
      S.render();
      const src = document.getElementById('synapse');
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 90;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(src, 0, 0, 160, 90);
      const d = x.getImageData(0, 0, 160, 90).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4;
      return [r / n, g / n, b / n];
    };
    const a = mean();
    S.set({ mode: 'golden' });
    S.step(1 / 60);
    const b = mean();
    return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  });
  check('mode switch is gradual (≤ 3/255 mean change in one frame)', jump <= 3, jump.toFixed(2));
});

await test('events: resonance, cascade, reconstruction (no aggressive flash)', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1920x1080', warmup: '20', quality: 'championship' });
  let peakWhite = 0;
  let peakMean = 0;
  let base = null;
  for (let i = 0; i < 24; i++) {
    await p.evaluate((i) => {
      const S = window.__synapse;
      if (i === 0) S.trigger('resonance');
      S.advance(0.5, 1 / 60);
      S.render();
    }, i);
    const px = await pixelStats(p);
    if (i === 0) base = px.mean;
    peakWhite = Math.max(peakWhite, px.white);
    peakMean = Math.max(peakMean, px.mean);
  }
  const log = await p.evaluate(() => window.__synapse.stats().log);
  check('resonance logged', log.some((l) => l.includes('RESONANCE')), log.join(' / '));
  check('resonance peak: < 4 % of pixels near white', peakWhite < 0.04, `${(peakWhite * 100).toFixed(2)} %`);
  check('resonance peak: mean luminance rises < 2.2×', peakMean / base < 2.2, `${(peakMean / base).toFixed(2)}×`);
  const ev = await p.evaluate(() => {
    const S = window.__synapse;
    S.advance(10, 1 / 30);
    S.trigger('cascade');
    S.advance(2, 1 / 60);
    const a = S.stats().photons;
    S.trigger('reconstruction');
    S.advance(4.5, 1 / 60);
    S.render();
    return { photons: a, log: S.stats().log };
  });
  check('cascade produces photons', ev.photons > 0, ev.photons);
  check('cascade + reconstruction logged', ev.log.some((l) => /CASCADE/i.test(l)) && ev.log.some((l) => /RECONSTRUCT/i.test(l)), ev.log.join(' / '));
});

await test('WebGL context loss and recovery', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1280x720', warmup: '10' });
  await p.evaluate(() => window.__synapse.render());
  const before = await pixelStats(p);
  const lost = await p.evaluate(
    () =>
      new Promise((res) => {
        const c = document.getElementById('synapse');
        c.addEventListener('webglcontextlost', () => res(true), { once: true });
        const ext = window.__synapse.loseContext();
        if (!ext) res(false);
        setTimeout(() => res(false), 5000);
      }),
  );
  check('context lost event received', lost);
  const restored = await p.evaluate(
    () =>
      new Promise((res) => {
        const c = document.getElementById('synapse');
        c.addEventListener('webglcontextrestored', () => res(true), { once: true });
        setTimeout(() => window.__synapse.restoreContext(), 300);
        setTimeout(() => res(false), 8000);
      }),
  );
  check('context restored event received', restored);
  await p.evaluate(() => {
    const S = window.__synapse;
    S.advance(2, 1 / 30);
    S.render();
  });
  const after = await pixelStats(p);
  check('renders again after recovery', after.mean > before.mean * 0.6 && after.lit > 0.02, `before ${before.mean.toFixed(3)} after ${after.mean.toFixed(3)}`);
});

await test('long run: 72 simulated minutes across the 4096 s clock wrap', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1280x720', quality: 'ultra', eventFrequency: '3' });
  const samples = await p.evaluate(() => {
    const S = window.__synapse;
    const out = [];
    for (let k = 0; k < 18; k++) {
      S.advance(240, 0.1); // also checks large-ish, frame-rate independent steps
      const st = S.stats();
      out.push({ now: st.now, photons: st.photons, scheduled: st.scheduled, waves: st.waves, dropped: st.dropped, mem: st.memory });
    }
    S.render();
    return out;
  });
  const px = await pixelStats(p);
  const last = samples[samples.length - 1];
  check('simulated time passed the wrap period', last.now > 4096 + 60, last.now.toFixed(0));
  check('photon pool bounded', samples.every((s) => s.photons <= 1024), Math.max(...samples.map((s) => s.photons)));
  check('event queue bounded (< 4,000)', samples.every((s) => s.scheduled < 4000), Math.max(...samples.map((s) => s.scheduled)));
  check('wave slots bounded (≤ 16)', samples.every((s) => s.waves <= 16), Math.max(...samples.map((s) => s.waves)));
  check('GPU resources constant', samples.every((s) => s.mem.geometries === samples[0].mem.geometries && s.mem.textures === samples[0].mem.textures), JSON.stringify(last.mem));
  check('flow continues after the wrap (photons in flight)', samples.slice(-4).every((s) => s.photons > 0), samples.slice(-4).map((s) => s.photons).join(','));
  check('renders after 72 min', px.mean > 0.03, px.mean.toFixed(3));
});

await test('determinism (same seed → same state and image)', async (t, check) => {
  // Bit-exact image comparison on a preset without MSAA: multisampled resolves on this
  // ANGLE/D3D11 driver differ in ~0.02 % of bytes even between two renders of one frame.
  const run = async () => {
    const p = await t.open({ capture: '1', size: '960x540', warmup: '30', seed: '4242', quality: 'balanced' });
    await p.evaluate(() => window.__synapse.render());
    const st = await p.evaluate(() => {
      const s = window.__synapse.stats();
      return { photons: s.photons, scheduled: s.scheduled, waves: s.waves, log: s.log };
    });
    const px = await pixelStats(p);
    await p.close();
    return { st, px };
  };
  const a = await run();
  const b = await run();
  check('identical simulation state', JSON.stringify(a.st) === JSON.stringify(b.st), `${JSON.stringify(a.st)} vs ${JSON.stringify(b.st)}`);
  check('identical image', a.px.hash === b.px.hash, `${a.px.hash} vs ${b.px.hash}`);
});

await test('audio reactivity (WE audio listener)', async (t, check) => {
  const p = await t.open(
    { capture: '1', size: '960x540', audio: '1' },
    { beforeLoad: () => { window.wallpaperRegisterAudioListener = (cb) => { window.__weAudio = cb; }; } },
  );
  const r = await p.evaluate(() => {
    const S = window.__synapse;
    const registered = typeof window.__weAudio === 'function';
    const samples = new Array(128).fill(0).map((_, i) => ((i % 64) < 8 ? 0.9 : 0.15));
    for (let i = 0; i < 40; i++) {
      window.__weAudio(samples);
      S.step(1 / 60);
    }
    const a = S.app.audio;
    const lit = { bass: a.bass, mid: a.mid, level: a.level };
    for (let i = 0; i < 90; i++) S.step(1 / 60); // stale → decays
    return { registered, lit, after: S.app.audio.level };
  });
  check('listener registered', r.registered);
  check('bass reacts', r.lit.bass > 0.2, JSON.stringify(r.lit));
  check('decays when audio stops', r.after < r.lit.level * 0.5, r.after.toFixed(3));
});

await test('no GPU leaks across world rebuilds', async (t, check) => {
  const p = await t.open({ capture: '1', size: '1280x720' });
  const mem = await p.evaluate(() => {
    const S = window.__synapse;
    const out = [];
    for (let i = 1; i <= 6; i++) {
      S.set({ seed: 100 + i, fiberCount: i % 2 ? 144 : 192 });
      S.step(1 / 60);
      S.render();
      out.push({ ...S.stats().memory, programs: S.stats().programs });
    }
    return out;
  });
  const a = mem[1];
  const z = mem[mem.length - 1];
  check('geometries stable', a.geometries === z.geometries, `${a.geometries} → ${z.geometries}`);
  check('textures stable', a.textures === z.textures, `${a.textures} → ${z.textures}`);
  check('programs stable', a.programs === z.programs, `${a.programs} → ${z.programs}`);
});

await browser.close();
fs.mkdirSync('tests/results', { recursive: true });
const summary = { date: new Date().toISOString(), base: BASE, passed: results.filter((r) => r.ok).length, total: results.length, results };
fs.writeFileSync('tests/results/latest.json', JSON.stringify(summary, null, 2));
console.log(`\n${summary.passed}/${summary.total} test groups passed · ${results.reduce((n, r) => n + r.checks.length, 0)} checks`);
process.exit(summary.passed === summary.total ? 0 : 1);
