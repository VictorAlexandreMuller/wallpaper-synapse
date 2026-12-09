// Temporal QA: renders N consecutive frames (fixed step) and tiles a crop of each into one
// image, to check motion continuity (photon travel, flips, waves) without a video player.
//   node scripts/filmstrip.mjs <out.jpg> [--frames 6] [--step 0.2] [--crop x,y,w,h] [--size 1920x1080]
//                              [--shot balanced] [--warmup 30] [--base dist]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser, GPU_ARGS } from './browser-path.mjs';

const out = process.argv[2];
const args = Object.fromEntries(
  process.argv.slice(3).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
    return acc;
  }, []),
);
const [W, H] = (args.size ?? '1920x1080').split('x').map(Number);
const N = Number(args.frames ?? 6);
const STEP = Number(args.step ?? 0.2);
const crop = (args.crop ?? `0,0,${W},${H}`).split(',').map(Number);
let BASE = args.base ?? 'dist';
if (BASE === 'dist') BASE = pathToFileURL(path.resolve('dist/index.html')).href;

const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: GPU_ARGS, defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage();
const q = new URLSearchParams({ capture: '1', size: `${W}x${H}`, quality: 'championship', seed: String(args.seed ?? 7), warmup: String(args.warmup ?? 30), shot: args.shot ?? 'balanced' });
await page.goto(`${BASE}?${q}`);
await page.waitForFunction('window.__synapseReady === true');
const data = await page.evaluate(
  ({ N, STEP, crop }) => {
    const S = window.__synapse;
    const src = document.getElementById('synapse');
    const [cx, cy, cw, ch] = crop;
    const tile = Math.min(cw, 900);
    const th = Math.round((ch / cw) * tile);
    const cols = N > 4 ? 2 : 1;
    const rows = Math.ceil(N / cols);
    const c = document.createElement('canvas');
    c.width = cols * tile + (cols - 1) * 6;
    c.height = rows * th + (rows - 1) * 6;
    const x = c.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < N; i++) {
      if (i > 0) S.advance(STEP, Math.min(STEP, 1 / 60));
      S.render();
      const px = (i % cols) * (tile + 6);
      const py = Math.floor(i / cols) * (th + 6);
      x.drawImage(src, cx, cy, cw, ch, px, py, tile, th);
      x.font = '600 16px Consolas, monospace';
      x.fillStyle = '#bfe6ff';
      x.fillText(`t + ${(i * STEP).toFixed(2)} s`, px + 10, py + 22);
    }
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  },
  { N, STEP, crop },
);
fs.writeFileSync(out, Buffer.from(data, 'base64'));
await browser.close();
console.log(`✓ ${out}`);
