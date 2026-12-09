// Real GPU captures of SYNAPSE through a local Chrome/Edge (puppeteer-core, no download).
//
//   node scripts/capture.mjs [--set review|release|events|modes] [--base URL] [--size 3840x2160]
//                            [--out screenshots] [--preview 1600] [--only name1,name2]
//
// --base defaults to the Vite dev server (http://localhost:5173/). For the production build
// pass --base dist  (resolved to file:///…/dist/index.html).
// Each shot: loads the page with ?capture=1 (manual stepping, preserveDrawingBuffer), pre-rolls
// the simulation, optionally triggers events, renders ONE frame and saves the full-size PNG
// plus a downscaled JPEG preview (for quick review / docs).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser, GPU_ARGS } from './browser-path.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
    return acc;
  }, []),
);
const SET = args.set ?? 'review';
const SIZE = (args.size ?? (SET === 'review' ? '1920x1080' : '3840x2160')).split('x').map(Number);
const OUT = path.resolve(args.out ?? (SET === 'review' ? 'screenshots/review' : 'screenshots'));
const PREVIEW_W = Number(args.preview ?? 1600);
let BASE = args.base ?? 'http://localhost:5173/';
if (BASE === 'dist') BASE = pathToFileURL(path.resolve('dist/index.html')).href;
const ONLY = args.only ? new Set(args.only.split(',')) : null;

/** name, url params, warm-up seconds, optional event trigger + seconds after it */
const SETS = {
  review: [
    { name: 'frontal', q: { shot: 'frontal' }, warmup: 30 },
    { name: 'perspective', q: { shot: 'perspective' }, warmup: 30 },
    { name: 'balanced', q: { shot: 'balanced' }, warmup: 30 },
  ],
  release: [
    { name: 'synapse-4k-frontal', q: { shot: 'frontal' }, warmup: 40 },
    { name: 'synapse-4k-perspective', q: { shot: 'perspective' }, warmup: 40 },
    { name: 'synapse-4k-balanced', q: { shot: 'balanced' }, warmup: 40 },
    { name: 'synapse-4k-elevated', q: { shot: 'elevated' }, warmup: 40 },
    { name: 'synapse-4k-lateral', q: { shot: 'lateral' }, warmup: 40 },
    { name: 'synapse-4k-panoramic', q: { shot: 'panoramic' }, warmup: 40 },
    { name: 'synapse-4k-low', q: { shot: 'low' }, warmup: 40 },
    { name: 'synapse-4k-intermediate', q: { shot: 'intermediate' }, warmup: 40 },
  ],
  events: [
    { name: 'event-resonance-converge', q: { shot: 'balanced' }, warmup: 30, trigger: 'resonance', after: 4.3 },
    { name: 'event-resonance-wave', q: { shot: 'balanced' }, warmup: 30, trigger: 'resonance', after: 6.2 },
    { name: 'event-cascade', q: { shot: 'balanced' }, warmup: 30, trigger: 'cascade', after: 1.4 },
    { name: 'event-reconstruction', q: { shot: 'perspective' }, warmup: 30, trigger: 'reconstruction', after: 1.6 },
  ],
  // presentation image (4K) + the Wallpaper Engine preview.jpg (1280×720, < 1 MB)
  preview: [
    { name: 'synapse-presentation', q: { shot: 'balanced' }, warmup: 44, extraJpg: { file: 'preview.jpg', width: 1280, quality: 0.86 } },
  ],
  modes: ['original', 'optical', 'quantum', 'deepspace', 'cyan', 'golden', 'magenta', 'championship'].map((m) => ({
    name: `mode-${m}`,
    q: { shot: 'balanced', mode: m },
    warmup: 30,
  })),
};

const shots = (SETS[SET] ?? []).filter((s) => !ONLY || ONLY.has(s.name));
if (!shots.length) {
  console.error(`No shots for set "${SET}".`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  args: [...GPU_ARGS, `--window-size=${SIZE[0]},${SIZE[1]}`],
  defaultViewport: { width: SIZE[0], height: SIZE[1], deviceScaleFactor: 1 },
  protocolTimeout: 600000,
});

const report = [];
try {
  for (const shot of shots) {
    const page = await browser.newPage();
    const logs = [];
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`);
    });
    page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
    const q = new URLSearchParams({
      capture: '1',
      size: `${SIZE[0]}x${SIZE[1]}`,
      seed: String(args.seed ?? 7),
      quality: args.quality ?? 'championship',
      warmup: String(shot.warmup),
      ...shot.q,
    });
    const url = `${BASE}${BASE.includes('?') ? '&' : '?'}${q}`;
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction('window.__synapseReady === true', { timeout: 120000 });
    const info = await page.evaluate(
      async ({ trigger, after }) => {
        const S = window.__synapse;
        if (trigger) {
          S.trigger(trigger);
          S.advance(after, 1 / 60);
        }
        S.render();
        // second frame: shader programs are compiled and caches are warm on this one
        S.step(1 / 60);
        S.render();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const gl = S.app.renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          stats: S.stats(),
          renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        };
      },
      { trigger: shot.trigger ?? null, after: shot.after ?? 0 },
    );
    const png = path.join(OUT, `${shot.name}.png`);
    const canvas = await page.$('#synapse');
    await canvas.screenshot({ path: png, type: 'png' });
    const jpgData = await page.evaluate((w) => {
      const src = document.getElementById('synapse');
      const h = Math.round((src.height / src.width) * w);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, w, h);
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    }, PREVIEW_W);
    const jpg = path.join(OUT, `${shot.name}.preview.jpg`);
    fs.writeFileSync(jpg, Buffer.from(jpgData, 'base64'));
    if (shot.extraJpg) {
      const { file, width, quality } = shot.extraJpg;
      const data = await page.evaluate(
        ({ w, qk }) => {
          const src = document.getElementById('synapse');
          const c = document.createElement('canvas');
          c.width = w;
          c.height = Math.round((src.height / src.width) * w);
          const ctx = c.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(src, 0, 0, c.width, c.height);
          return c.toDataURL('image/jpeg', qk).split(',')[1];
        },
        { w: width, qk: quality },
      );
      fs.writeFileSync(path.join(OUT, file), Buffer.from(data, 'base64'));
    }
    const ms = Date.now() - t0;
    report.push({ name: shot.name, png, ms, renderer: info.renderer, stats: info.stats, logs });
    console.log(`✓ ${shot.name}  ${SIZE[0]}×${SIZE[1]}  ${ms} ms  photons ${info.stats.photons}  glyphs ${info.stats.glyphs}  ${logs.length ? logs.length + ' console msgs' : ''}`);
    for (const l of logs.slice(0, 6)) console.log('   ', l.slice(0, 300));
    await page.close();
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, `capture-report-${SET}.json`), JSON.stringify({ size: SIZE, base: BASE, date: new Date().toISOString(), shots: report }, null, 2));
