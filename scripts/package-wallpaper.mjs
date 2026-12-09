// Assembles the Wallpaper Engine–ready folder `dist/` after `vite build`:
//   dist/index.html            — classic deferred script (file:// safe inside WE's CEF)
//   dist/assets/synapse.js     — the single IIFE bundle produced by Vite (three.js inside)
//   dist/project.json          — WE "web" project, user properties generated from
//                                src/wallpaper-engine/properties.json (single source of truth)
//   dist/preview.jpg           — screenshots/preview.jpg (made by `npm run capture -- --set preview`)
//   dist/THIRD_PARTY_LICENSES.md
// Then validates the folder: no source maps, no dev files, no remote URLs, size report.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dist = path.join(root, 'dist');
const bundle = path.join(dist, 'assets', 'synapse.js');
const fail = (m) => {
  console.error('✗ ' + m);
  process.exit(1);
};
if (!fs.existsSync(bundle)) fail('dist/assets/synapse.js missing — run `vite build` first.');

// ── index.html ──
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const devTag = '<script type="module" src="/src/main.ts"></script>';
if (!html.includes(devTag)) fail('index.html: dev module tag not found.');
html = html.replace(devTag, '').replace('</head>', '    <script defer src="./assets/synapse.js"></script>\n  </head>');
html = html.replace(/\n\s*\n\s*<\/body>/, '\n  </body>');
fs.writeFileSync(path.join(dist, 'index.html'), html);

// ── project.json ──
const defs = JSON.parse(fs.readFileSync(path.join(root, 'src/wallpaper-engine/properties.json'), 'utf8'));
const properties = {
  schemecolor: { order: 0, text: 'ui_browse_properties_scheme_color', type: 'color', value: '0.086 0.408 0.910' },
};
let order = 100;
for (const d of defs) {
  // Group dividers are only used to organise properties.json; WE gets plain properties.
  if (d.type === 'divider') continue;
  const p = { order: order++, text: d.text, type: d.type };
  if (d.type === 'slider') {
    Object.assign(p, { min: d.min, max: d.max, value: d.value, editable: true, fraction: false });
  } else if (d.type === 'bool') {
    p.value = d.value;
  } else if (d.type === 'combo') {
    p.value = d.value;
    p.options = d.options.map(([label, value]) => ({ label, value }));
  } else {
    fail(`properties.json: unsupported type "${d.type}" for ${d.key}`);
  }
  if (d.condition) p.condition = d.condition;
  if (properties[d.key]) fail(`duplicate property key ${d.key}`);
  properties[d.key] = p;
}
const project = {
  contentrating: 'Everyone',
  description:
    'SYNAPSE — The Architecture of Intelligence. A real-time, fully procedural 4K wallpaper: three binary data streams split into breathing optical fibres, photons travel through a computational nexus and write a living quantum matrix of thousands of 0/1 characters on dark reflective glass. Rare Neural Cascades, Data Reconstructions and Quantum Resonance events. No video loop, fully offline.',
  file: 'index.html',
  general: { properties, supportsaudioprocessing: true },
  preview: 'preview.jpg',
  title: 'SYNAPSE — The Architecture of Intelligence',
  type: 'web',
};
fs.writeFileSync(path.join(dist, 'project.json'), JSON.stringify(project, null, 2));

// ── preview + licences ──
const preview = path.join(root, 'screenshots', 'preview.jpg');
if (fs.existsSync(preview)) fs.copyFileSync(preview, path.join(dist, 'preview.jpg'));
else console.warn('! screenshots/preview.jpg not found — run `npm run capture -- --set preview` and rebuild.');
fs.copyFileSync(path.join(root, 'THIRD_PARTY_LICENSES.md'), path.join(dist, 'THIRD_PARTY_LICENSES.md'));

// ── validation ──
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dist);
const allowed = new Set(['index.html', 'project.json', 'preview.jpg', 'THIRD_PARTY_LICENSES.md', 'assets/synapse.js']);
let total = 0;
for (const f of files) {
  const rel = path.relative(dist, f).replace(/\\/g, '/');
  if (!allowed.has(rel)) fail(`unexpected file in dist: ${rel}`);
  total += fs.statSync(f).size;
}
const js = fs.readFileSync(bundle, 'utf8');
if (/sourceMappingURL/.test(js)) fail('bundle references a source map');
const remote = js.match(/https?:\/\/[^\s"'`)]+/g) ?? [];
const fetched = remote.filter((u) => !/threejs\.org|w3\.org|khronos\.org|github\.com\/mrdoob/.test(u));
if (/\b(fetch|XMLHttpRequest|importScripts)\s*\(/.test(js.replace(/\/\*[\s\S]*?\*\//g, '')) && fetched.length)
  console.warn('! bundle mentions remote URLs:', fetched.slice(0, 5));
console.log('✓ dist/ ready for Wallpaper Engine');
for (const f of files.sort()) console.log(`   ${path.relative(dist, f).replace(/\\/g, '/').padEnd(26)} ${(fs.statSync(f).size / 1024).toFixed(1).padStart(8)} KB`);
console.log(`   total ${(total / 1024).toFixed(1)} KB · ${Object.keys(properties).length} user properties`);
