// Renders the SYNAPSE app icon (SVG → PNG/BMP frames) with the locally installed Chrome and packs
// a multi-size Windows .ico. Small sizes use a simplified, thicker drawing so they stay legible
// in the system tray.
//   node exe/scripts/make-icon.mjs            → exe/assets/synapse.ico, icon-256.png, icon.svg
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../../scripts/browser-path.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../assets');
fs.mkdirSync(outDir, { recursive: true });

/** detail: 'full' (≥ 32 px) or 'small' (tray sizes). */
function svg(detail) {
  const small = detail === 'small';
  const sw = small ? 26 : 13;
  const ys = small ? [70, 128, 186] : [76, 128, 180];
  const x0 = small ? 34 : 40;
  const node = [small ? 196 : 172, 128];
  const glyphs = small
    ? ''
    : [
        [198, 92], [214, 92], [206, 108], [222, 116], [198, 128], [214, 136], [230, 132],
        [206, 150], [222, 158], [198, 166], [214, 172],
      ]
        .map(([x, y], i) => `<rect x="${x}" y="${y}" width="${i % 3 ? 5 : 9}" height="9" rx="2" fill="${i % 4 ? '#5aa8ff' : '#bfe6ff'}" opacity="${0.55 + (i % 3) * 0.15}"/>`)
        .join('');
  const curve = (y, c) =>
    `<path d="M${x0} ${y} C ${x0 + 70} ${y}, ${node[0] - 70} ${node[1] + (y - 128) * 0.35}, ${node[0]} ${node[1]}" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" fill="none"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <defs>
    <radialGradient id="bg" cx="58%" cy="45%" r="75%">
      <stop offset="0" stop-color="#123a9c"/><stop offset="0.55" stop-color="#06185a"/><stop offset="1" stop-color="#020a26"/>
    </radialGradient>
    <radialGradient id="core" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.35" stop-color="#d9f4ff"/><stop offset="1" stop-color="#3aa0ff" stop-opacity="0"/>
    </radialGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="${small ? 5 : 7}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="${small ? 44 : 54}" fill="url(#bg)"/>
  <rect x="8.5" y="8.5" width="239" height="239" rx="${small ? 44 : 54}" fill="none" stroke="#3d7bff" stroke-opacity="0.35" stroke-width="${small ? 6 : 3}"/>
  ${glyphs}
  <g filter="url(#glow)">
    ${curve(ys[0], '#19c8ff')}${curve(ys[1], '#ff3ba8')}${curve(ys[2], '#ffb648')}
  </g>
  <circle cx="${node[0]}" cy="${node[1]}" r="${small ? 44 : 40}" fill="url(#core)"/>
  <circle cx="${node[0]}" cy="${node[1]}" r="${small ? 20 : 14}" fill="#ffffff"/>
  ${ys.map((y) => `<circle cx="${x0}" cy="${y}" r="${small ? 15 : 9}" fill="#ffffff" opacity="0.92"/>`).join('')}
</svg>`;
}

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true });
const page = await browser.newPage();
const frames = [];
for (const s of sizes) {
  const markup = svg(s <= 24 ? 'small' : 'full');
  const res = await page.evaluate(
    async (m, size) => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + btoa(m);
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, size, size);
      const rgba = Array.from(g.getImageData(0, 0, size, size).data);
      return { png: c.toDataURL('image/png').split(',')[1], rgba };
    },
    markup,
    s,
  );
  frames.push({ size: s, png: Buffer.from(res.png, 'base64'), rgba: res.rgba });
}
await browser.close();

/** 32-bit BMP (DIB) icon frame: BITMAPINFOHEADER + bottom-up BGRA + 1-bpp AND mask. */
function bmpFrame(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4;
      const d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2];
      pixels[d + 1] = rgba[s + 1];
      pixels[d + 2] = rgba[s];
      pixels[d + 3] = rgba[s + 3];
    }
  }
  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size); // all zero: alpha channel decides
  return Buffer.concat([header, pixels, mask]);
}

const images = frames.map((f) => (f.size >= 256 ? f.png : bmpFrame(f.size, f.rgba)));
const dir = Buffer.alloc(6 + 16 * frames.length);
dir.writeUInt16LE(0, 0);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(frames.length, 4);
let offset = dir.length;
frames.forEach((f, i) => {
  const e = 6 + i * 16;
  dir.writeUInt8(f.size >= 256 ? 0 : f.size, e);
  dir.writeUInt8(f.size >= 256 ? 0 : f.size, e + 1);
  dir.writeUInt8(0, e + 2);
  dir.writeUInt8(0, e + 3);
  dir.writeUInt16LE(1, e + 4);
  dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(images[i].length, e + 8);
  dir.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
fs.writeFileSync(path.join(outDir, 'synapse.ico'), Buffer.concat([dir, ...images]));
fs.writeFileSync(path.join(outDir, 'icon-256.png'), frames.at(-1).png);
fs.writeFileSync(path.join(outDir, 'icon-32.png'), frames.find((f) => f.size === 32).png);
fs.writeFileSync(path.join(outDir, 'icon-16.png'), frames[0].png);
fs.writeFileSync(path.join(outDir, 'icon.svg'), svg('full'));
fs.writeFileSync(path.join(outDir, 'icon-small.svg'), svg('small'));
console.log(`✓ ${path.join(outDir, 'synapse.ico')}  (${sizes.join(', ')} px)`);
