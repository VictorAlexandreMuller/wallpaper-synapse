// Samples the reference image in headless Chrome and prints region averages and
// hue-bucketed bright-pixel means. Used once in Phase 01 to derive the palette.
// Usage: node scripts/extract-palette.mjs references/<image>
import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { findBrowser } from './browser-path.mjs';

const img = pathToFileURL(path.resolve(process.argv[2])).href;
const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  args: ['--allow-file-access-from-files'],
});
const page = await browser.newPage();
await page.goto(img);
const res = await page.evaluate(async (src) => {
  const im = new Image();
  im.src = src;
  await im.decode();
  const W = 1920, H = 1080;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(im, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const hex = (p) => '#' + p.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const avg = (x0, y0, x1, y1) => {
    let r = 0, gg = 0, b = 0, n = 0;
    for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y += 2)
      for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x += 2) {
        const i = (y * W + x) * 4; r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++;
      }
    return hex([r / n, gg / n, b / n]);
  };
  const bucket = (x0, y0, x1, y1) => {
    const buckets = {};
    for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y++)
      for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x++) {
        const i = (y * W + x) * 4;
        const r = d[i], gg = d[i + 1], b = d[i + 2];
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
        if (mx < 150) continue;
        const dd = mx - mn;
        let key;
        if (dd < 40) key = 'white';
        else {
          let h;
          if (mx === r) h = ((gg - b) / dd) % 6;
          else if (mx === gg) h = (b - r) / dd + 2;
          else h = (r - gg) / dd + 4;
          if (h < 0) h += 6;
          key = String(Math.floor((h * 60) / 20) * 20);
        }
        (buckets[key] ||= []).push([r, gg, b]);
      }
    const out = {};
    for (const k in buckets) {
      const arr = buckets[k];
      const m = arr.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((v) => v / arr.length);
      out[k] = { n: arr.length, mean: hex(m) };
    }
    return out;
  };
  return {
    corners: [avg(0, 0, 0.05, 0.05), avg(0.95, 0, 1, 0.05), avg(0, 0.95, 0.05, 1), avg(0.95, 0.95, 1, 1)],
    topCenter: avg(0.45, 0.02, 0.55, 0.08),
    bottomCenter: avg(0.45, 0.9, 0.55, 0.98),
    leftMid: avg(0.02, 0.42, 0.08, 0.48),
    behindMatrixTop: avg(0.6, 0.12, 0.75, 0.18),
    behindMatrix: avg(0.75, 0.45, 0.8, 0.5),
    farRight: avg(0.94, 0.45, 0.99, 0.55),
    centerGap: avg(0.25, 0.82, 0.35, 0.9),
    fibers: bucket(0.24, 0.2, 0.47, 0.8),
    matrix: bucket(0.52, 0.2, 0.9, 0.8),
    streams: bucket(0.02, 0.3, 0.23, 0.7),
    dots: bucket(0.48, 0.2, 0.52, 0.8),
  };
}, img);
console.log(JSON.stringify(res, null, 1));
await browser.close();
