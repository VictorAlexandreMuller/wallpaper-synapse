// Records a REAL-TIME capture of the wallpaper to a video file with the browser's own
// MediaRecorder (no ffmpeg needed). Frames are rendered by the real engine on the GPU and
// paced on the wall clock, so the encoded timeline is real time.
//
//   node scripts/record.mjs [--size 3840x2160] [--fps 30] [--seconds 30] [--shot balanced|camera]
//                           [--mode original] [--out screenshots/synapse-4k.mp4] [--base dist]
//                           [--resonance 8]   (trigger a Quantum Resonance at that second)
//
// --shot camera  keeps the cinematic camera moving (otherwise one fixed shot).
// The container/codec is the first one the browser supports among H.264 MP4 / VP9 WebM / VP8 WebM;
// the file extension is corrected to match.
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
const [W, H] = (args.size ?? '3840x2160').split('x').map(Number);
const FPS = Number(args.fps ?? 30);
const SECONDS = Number(args.seconds ?? 30);
let BASE = args.base ?? 'dist';
if (BASE === 'dist') BASE = pathToFileURL(path.resolve('dist/index.html')).href;
let OUT = path.resolve(args.out ?? 'screenshots/synapse-4k.mp4');

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  args: [...GPU_ARGS, '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  protocolTimeout: 3600000,
});
const page = await browser.newPage();
const chunks = [];
await page.exposeFunction('__saveChunk', (b64) => chunks.push(Buffer.from(b64, 'base64')));
const q = new URLSearchParams({ capture: '1', size: `${W}x${H}`, quality: args.quality ?? 'championship', seed: String(args.seed ?? 7), warmup: '30', mode: args.mode ?? 'original' });
if (args.shot && args.shot !== 'camera') q.set('shot', args.shot);
if (args.shot === 'camera' || !args.shot) q.set('camera', 'showcase');
await page.goto(`${BASE}${BASE.includes('?') ? '&' : '?'}${q}`, { waitUntil: 'load' });
await page.waitForFunction('window.__synapseReady === true');

const info = await page.evaluate(
  async ({ fps, seconds, resonanceAt }) => {
    const S = window.__synapse;
    const canvas = document.getElementById('synapse');
    const types = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
    if (!mimeType) return { error: 'no MediaRecorder codec' };
    // compile every shader program and warm the encoder path before the clock starts
    for (let i = 0; i < 4; i++) {
      S.step(1 / fps);
      S.render();
    }
    const gl = S.app.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    const stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: canvas.width >= 3000 ? 60_000_000 : 24_000_000 });
    const pending = [];
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      pending.push(
        e.data.arrayBuffer().then((buf) => {
          let s = '';
          const u = new Uint8Array(buf);
          for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
          return window.__saveChunk(btoa(s));
        }),
      );
    };
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.start(1000);
    const frames = Math.round(fps * seconds);
    const dt = 1 / fps;
    const t0 = performance.now();
    let late = 0;
    let worst = 0;
    for (let i = 0; i < frames; i++) {
      const target = t0 + i * dt * 1000;
      const now = performance.now();
      if (now < target) await new Promise((r) => setTimeout(r, target - now));
      const f0 = performance.now();
      if (resonanceAt >= 0 && i === Math.round(resonanceAt * fps)) S.trigger('resonance');
      S.step(dt);
      S.render();
      track.requestFrame();
      const cost = performance.now() - f0;
      worst = Math.max(worst, cost);
      if (performance.now() - target > dt * 1000) late++;
    }
    rec.stop();
    await stopped;
    await Promise.all(pending);
    return { mimeType, frames, late, worstMs: worst, wallS: (performance.now() - t0) / 1000 };
  },
  { fps: FPS, seconds: SECONDS, resonanceAt: args.resonance !== undefined ? Number(args.resonance) : -1 },
);
await browser.close();
if (info.error) {
  console.error('✗', info.error);
  process.exit(1);
}
const ext = info.mimeType.startsWith('video/mp4') ? '.mp4' : '.webm';
OUT = OUT.replace(/\.(mp4|webm)$/i, '') + ext;
fs.writeFileSync(OUT, Buffer.concat(chunks));
console.log(`✓ ${OUT}  ${W}×${H} @ ${FPS} fps, ${SECONDS} s, ${info.mimeType}, ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`);
console.log(`  frames ${info.frames}, late ${info.late}, worst frame ${info.worstMs.toFixed(1)} ms, wall ${info.wallS.toFixed(1)} s`);
