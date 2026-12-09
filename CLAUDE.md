# SYNAPSE — notes for coding agents

Procedural 4K web wallpaper for Wallpaper Engine (TypeScript + Three.js r187 + GLSL, Vite).
User-facing docs are in Portuguese under `docs/`; code and comments are in English.

- State, decisions and how to resume: `docs/CHECKPOINTS.md`. Unverified items: `docs/LIMITATIONS.md`.
- Build: `npm run build` (tsc → vite IIFE bundle → `scripts/package-wallpaper.mjs` writes and validates `dist/`).
- Tests: `npm test` runs `tests/run-tests.mjs` against `dist/` over `file://` on the real GPU via the
  locally installed Chrome (puppeteer-core; never download a browser). Rebuild before testing.
- Visual checks: `npm run capture -- --set review` (1080p JPEG previews in `screenshots/review/`),
  compare with `references/` (never modify or redistribute the references).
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
- Installer: `exe\packaging\windows\build-installer.ps1` (Inno Setup) → `exe/installer/windows/SYNAPSE_Setup.exe`
  (per user, no UAC; autostart on by default, desktop shortcut off by default; git-ignored, published as a
  GitHub Release asset).
- The exe embeds `dist/` unmodified. Never change the web build for the exe's sake: host behaviour lives in
  `exe/src/SynapseWallpaper/Web/host-bridge.js` (emulated WE API) and the C# code.
- Web changes reach the exe only after a rebuild; the settings UI is generated from `properties.json`, so new
  WE properties show up there automatically. The debug API the exe relies on: `window.__synapseReady`,
  `__synapse.stats()` (`fps`, `output`, `internal`, `quality`, `photons`, `glyphs`, `fibers`, `now`, …),
  `__synapse.trigger(name)`, `__synapse.app.perf.intervals`, `__synapse.app.now` — keep them stable.
- Real-desktop validation: `exe\publish\SynapseWallpaper.exe --selftest exe\test-results\<name> --check-all`.
