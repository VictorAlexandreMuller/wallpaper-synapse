// Performance benchmark on the real GPU (local Chrome via puppeteer-core).
//
//   node scripts/bench.mjs [--base dist|URL] [--frames 240] [--sizes 1920x1080,2560x1440,3840x2160]
//                          [--presets eco,balanced,ultra,championship]
//
// Method: capture mode (manual stepping). For each frame: step(1/60) + render(), then a
// 1-pixel readPixels forces the GPU to finish → "frame" = full CPU+GPU cost of one frame with
// NO CPU/GPU overlap (a conservative upper bound of the real, pipelined frame time).
// "cpu" = JavaScript time of step + render submission only. Adaptive resolution is disabled
// in capture mode, so every preset is measured at its nominal internal resolution.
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
let BASE = args.base ?? 'dist';
if (BASE === 'dist') BASE = pathToFileURL(path.resolve('dist/index.html')).href;
const FRAMES = Number(args.frames ?? 240);
const SIZES = (args.sizes ?? '1920x1080,2560x1440,3840x2160').split(',');
const PRESETS = (args.presets ?? 'eco,balanced,ultra,championship').split(',');

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  args: GPU_ARGS,
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  protocolTimeout: 900000,
});

const rows = [];
let gpu = '';
for (const size of SIZES) {
  for (const preset of PRESETS) {
    const page = await browser.newPage();
    const q = new URLSearchParams({ capture: '1', size, quality: preset, seed: '7', warmup: '25', camera: 'cinematic' });
    await page.goto(`${BASE}${BASE.includes('?') ? '&' : '?'}${q}`, { waitUntil: 'load' });
    await page.waitForFunction('window.__synapseReady === true');
    const r = await page.evaluate(async (N) => {
      const S = window.__synapse;
      const gl = S.app.renderer.getContext();
      const px = new Uint8Array(4);
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let i = 0; i < 40; i++) {
        S.step(1 / 60);
        S.render();
        sync();
      }
      const frame = [];
      const cpu = [];
      let calls = 0;
      for (let i = 0; i < N; i++) {
        const t0 = performance.now();
        S.step(1 / 60);
        S.render();
        const t1 = performance.now();
        sync();
        const t2 = performance.now();
        frame.push(t2 - t0);
        cpu.push(t1 - t0);
        // count draw calls of all passes of one frame
        if (i === 0) {
          const info = S.app.renderer.info;
          info.autoReset = false;
          info.reset();
          S.render();
          calls = info.render.calls;
          info.autoReset = true;
          sync();
        }
      }
      const st = S.stats();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      return { frame, cpu, calls, st, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '' };
    }, FRAMES);
    gpu = r.gpu;
    const sorted = (a) => [...a].sort((x, y) => x - y);
    const pct = (a, p) => sorted(a)[Math.min(a.length - 1, Math.floor(p * a.length))];
    const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    const row = {
      size,
      preset,
      internal: r.st.internal.join('×'),
      fibers: r.st.fibers,
      glyphs: r.st.glyphs,
      drawCalls: r.calls,
      frameAvg: avg(r.frame),
      frameP50: pct(r.frame, 0.5),
      frameP95: pct(r.frame, 0.95),
      frameP99: pct(r.frame, 0.99),
      cpuAvg: avg(r.cpu),
      fpsAvg: 1000 / avg(r.frame),
    };
    rows.push(row);
    console.log(
      `${size.padEnd(10)} ${preset.padEnd(13)} internal ${row.internal.padEnd(10)} frame avg ${row.frameAvg.toFixed(2).padStart(6)} ms  p95 ${row.frameP95.toFixed(2).padStart(6)}  p99 ${row.frameP99.toFixed(2).padStart(6)}  cpu ${row.cpuAvg.toFixed(2).padStart(5)} ms  ≈${row.fpsAvg.toFixed(0).padStart(4)} fps  calls ${row.drawCalls}`,
    );
    await page.close();
  }
}
await browser.close();
fs.mkdirSync('tests/results', { recursive: true });
fs.writeFileSync('tests/results/bench.json', JSON.stringify({ date: new Date().toISOString(), gpu, frames: FRAMES, base: BASE, rows }, null, 2));
console.log(`\nGPU: ${gpu}`);
