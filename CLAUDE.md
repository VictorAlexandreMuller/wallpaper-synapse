# SYNAPSE — notes for coding agents

Procedural 4K web wallpaper for Wallpaper Engine (TypeScript + Three.js r187 + GLSL, Vite).
User-facing docs are in Portuguese under `docs/`; code and comments are in English.

- State, decisions and how to resume: `docs/CHECKPOINTS.md`. Unverified items: `docs/LIMITATIONS.md`.
- Build: `npm run build` (tsc → vite IIFE bundle → `scripts/package-wallpaper.mjs` writes and validates `dist/`).
- The test suite (`tests/`), capture/benchmark/video scripts and `screenshots/` were removed from git on the
  user's request (2026-12-09); they may still exist in a local copy (git-ignored). If present: `node
  tests/run-tests.mjs` (real GPU, local Chrome via puppeteer-core; never download a browser), `node
  scripts/capture.mjs --set review`. Never modify or redistribute `references/`.
- WE user properties live in `src/wallpaper-engine/properties.json` only; `project.json` is generated.
- Shader clock wraps every 4096 s: any new time-based shader frequency must be quantized (`quantizeHz`).
- All randomness must be seeded (`src/core/random.ts`); no `Math.random()` outside `randomSeed()`.
- The World Championship preset must never downscale its internal resolution.
- Do not write outside this folder (e.g. into the Wallpaper Engine install) without the user's permission.

## Standalone Windows app (`exe/`)

A native host (C# / .NET 10 / WinForms + WebView2) runs the same `dist/` behind the desktop icons without
Wallpaper Engine. Details and gotchas: **`exe/CLAUDE.md`**; user docs `exe/README.md`, `exe/BUILD.md`.
**Scope: Windows 10/11 only** — Linux and macOS distributions were dropped by the user; don't add them back.

- All exe work stays in `exe/`; the binary is `exe/publish/SynapseWallpaper.exe`
  (`powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1` = `npm run build` + `dotnet publish`, in the
  .NET SDK container when no local SDK). Version: `exe/VERSION`.
- Installer: `exe\packaging\windows\build-installer.ps1` (Inno Setup) → `SYNAPSE_Setup.exe`
  (per user, no UAC; autostart on by default, desktop shortcut off by default; committed at the repository root, also published as a
  GitHub Release asset).
- The exe embeds `dist/` unmodified. Never change the web build for the exe's sake: host behaviour lives in
  `exe/src/SynapseWallpaper/Web/host-bridge.js` (emulated WE API) and the C# code.
- Web changes reach the exe only after a rebuild; the settings UI is generated from `properties.json`, so new
  WE properties show up there automatically. The debug API the exe relies on: `window.__synapseReady`,
  `__synapse.stats()` (`fps`, `output`, `internal`, `quality`, `photons`, `glyphs`, `fibers`, `now`, …),
  `__synapse.trigger(name)`, `__synapse.app.perf.intervals`, `__synapse.app.now` — keep them stable.
- Real-desktop validation: `exe\publish\SynapseWallpaper.exe --selftest exe\test-results\<name> --check-all`.
