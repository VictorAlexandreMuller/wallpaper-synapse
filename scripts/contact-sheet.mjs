// Builds a labelled contact sheet from preview JPEGs (headless Chrome canvas, no extra deps).
//   node scripts/contact-sheet.mjs <out.jpg> <cols> <img1> [img2 ...]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser } from './browser-path.mjs';

const [, , out, colsArg, ...imgs] = process.argv;
const cols = Number(colsArg) || 2;
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--allow-file-access-from-files'] });
const page = await browser.newPage();
await page.goto(pathToFileURL(path.resolve(imgs[0])).href);
const data = await page.evaluate(
  async (urls, labels, cols) => {
    const ims = await Promise.all(
      urls.map(async (u) => {
        const im = new Image();
        im.src = u;
        await im.decode();
        return im;
      }),
    );
    const w = 800;
    const h = Math.round((ims[0].naturalHeight / ims[0].naturalWidth) * w);
    const gap = 8;
    const rows = Math.ceil(ims.length / cols);
    const c = document.createElement('canvas');
    c.width = cols * w + (cols + 1) * gap;
    c.height = rows * h + (rows + 1) * gap;
    const x = c.getContext('2d');
    x.fillStyle = '#01040f';
    x.fillRect(0, 0, c.width, c.height);
    ims.forEach((im, i) => {
      const cx = gap + (i % cols) * (w + gap);
      const cy = gap + Math.floor(i / cols) * (h + gap);
      x.drawImage(im, cx, cy, w, h);
      x.font = '600 18px Consolas, monospace';
      x.fillStyle = 'rgba(1,6,24,0.72)';
      const tw = x.measureText(labels[i]).width;
      x.fillRect(cx + 10, cy + 10, tw + 16, 28);
      x.fillStyle = '#bfe6ff';
      x.fillText(labels[i], cx + 18, cy + 30);
    });
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  },
  imgs.map((p) => pathToFileURL(path.resolve(p)).href),
  imgs.map((p) => path.basename(p).replace(/\.preview\.jpg$|\.jpg$/, '').replace(/^mode-|^synapse-4k-|^event-/, '').toUpperCase()),
  cols,
);
fs.writeFileSync(out, Buffer.from(data, 'base64'));
console.log(`✓ ${out}`);
await browser.close();
