// Locates a locally installed Chromium-based browser for puppeteer-core.
// No browser is downloaded: the dev tools reuse Chrome or Edge already on the machine.
import fs from 'node:fs';

const CANDIDATES = [
  process.env.SYNAPSE_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

export function findBrowser() {
  for (const p of CANDIDATES) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  throw new Error('No Chrome/Edge found. Set SYNAPSE_BROWSER to a Chromium executable.');
}

// Flags that keep the real GPU in headless mode on Windows (ANGLE/D3D11).
export const GPU_ARGS = [
  '--use-angle=d3d11',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--enable-gpu-rasterization',
  '--disable-gpu-vsync',
  '--disable-frame-rate-limit',
  '--allow-file-access-from-files',
];
