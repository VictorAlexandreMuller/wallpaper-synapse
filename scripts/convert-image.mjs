// Converts an image the browser can decode (AVIF/WebP/...) to PNG or JPEG via headless Chrome.
// Usage: node scripts/convert-image.mjs <in> <out.png|out.jpg> [maxWidth] [crop x,y,w,h in source px]
import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { findBrowser } from './browser-path.mjs';

const [, , inPath, outPath, maxW = '0', cropArg = ''] = process.argv;
const crop = cropArg ? cropArg.split(',').map(Number) : null;
const src = pathToFileURL(path.resolve(inPath)).href;
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--allow-file-access-from-files'] });
const page = await browser.newPage();
await page.goto(src);
const mime = outPath.endsWith('.png') ? 'image/png' : 'image/jpeg';
const dataUrl = await page.evaluate(async (s, mw, m, cr) => {
  const im = new Image();
  im.src = s;
  await im.decode();
  const [sx, sy, sw, sh] = cr ?? [0, 0, im.naturalWidth, im.naturalHeight];
  const scale = mw > 0 ? Math.min(1, mw / sw) : 1;
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return { url: c.toDataURL(m, 0.92), w: im.naturalWidth, h: im.naturalHeight };
}, src, Number(maxW), mime, crop);
fs.writeFileSync(outPath, Buffer.from(dataUrl.url.split(',')[1], 'base64'));
console.log(`source ${dataUrl.w}x${dataUrl.h} -> ${outPath}`);
await browser.close();
