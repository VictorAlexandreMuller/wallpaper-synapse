# SYNAPSE standalone (exe/) — notes for coding agents

Native Windows 10/11 host for the SYNAPSE web wallpaper: C# / .NET 10 / WinForms + WebView2, renders the
**unmodified** web build behind the desktop icons. User docs (Portuguese): `README.md`, `BUILD.md`,
`docs/DECISIONS.md`, `docs/LIMITATIONS.md`, `docs/TEST_REPORT.md`.

## Ground rules

- All exe-specific work stays inside `exe/`. The final binary must be `exe/publish/SynapseWallpaper.exe`; the
  installer `exe/installer/windows/SYNAPSE_Setup.exe` (git-ignored, shipped as a GitHub Release asset).
- **Never modify the web project to suit the exe.** The exe embeds `dist/` as-is; host-specific behaviour
  goes in `src/SynapseWallpaper/Web/host-bridge.js` (WE API emulation) or C#. The WE project must keep working.
- **World Championship never gets a lower internal resolution** — not on battery, not with the user's own
  "Economia de energia" toggle (the web build would scale it to 75 %): the host sends `powersaving=false` + 30 fps. `DesiredFor()` in `SynapseApplication.cs` enforces it; the self-test checks it.
- Don't claim a test passed unless it ran. Not-executed items are listed in `docs/LIMITATIONS.md`.
- Don't use `SPI_SETDESKWALLPAPER` (it changes the user's wallpaper settings); repaint with `RedrawWindow`.
- Tests that disturb the user's session (Explorer restart, lock, sleep, display changes) need permission.

## Scope

**Windows 10/11 x64 only.** Linux and macOS were explicitly dropped by the user (2026-12-09): do not add
hosts, packages or build paths for them, and keep the settings page / host-bridge Windows-only.

## Build / test

- `powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1 [-SkipWeb] [-Docker]` → `npm run build` +
  `dotnet publish` (Release, win-x64, self-contained, single file, compressed) into a staging folder, then
  `exe/publish/`. This machine has only the .NET 10 *runtime*: without an SDK the script publishes in the
  `mcr.microsoft.com/dotnet/sdk:10.0` container (`-p:EnableWindowsTargeting=true`; same icon, version and
  manifest resources).
- Version: single source **`exe/VERSION`** (read by the `.csproj` and by the installer script).
- Installer: `powershell -ExecutionPolicy Bypass -File exe\packaging\windows\build-installer.ps1 [-SkipApp]` →
  `exe/installer/windows/SYNAPSE_Setup.exe` (+ `.sha256`). Inno Setup 6.7.4 is installed per user in
  `%LOCALAPPDATA%\Programs\Inno Setup 6`. `synapse.iss` must stay UTF-8 **with BOM** (the script re-adds it).
  Per-user install (`PrivilegesRequired=lowest`, `/ALLUSERS` allowed), tasks `autostart` (checked) and
  `desktopicon` (unchecked), run-after-install checked. [Code] closes a running instance through the app's IPC
  (window `SYNAPSE.Desktop.Control`, message `SYNAPSE.Desktop.Command`, Exit = 2), writes exactly the Run value
  the app writes (`AutoStart.cs`), installs WebView2 with the embedded bootstrapper only if missing, syncs the
  task checkboxes with the current state on an update, and keeps the user's state on a silent update unless
  `/TASKS` or `/MERGETASKS` is given (CurPageChanged also runs in silent mode). Uninstall removes Run value,
  `%LOCALAPPDATA%\SYNAPSE` and asks (default No) before deleting `%APPDATA%\SYNAPSE`.
- Installer validation that disturbs nothing permanently: silent install → checks → uninstall, then restore
  the previous state (see `docs/TEST_REPORT.md` §10). The AppId GUID `3F6C2B9E-8A41-4C7D-9E25-6B1D0F4A7C53`
  must never change (upgrades and the Apps list depend on it).
- A running instance locks the exe: `exe\publish\SynapseWallpaper.exe --exit` before publishing.
- Self-test on the real desktop (isolated settings in `<dir>\data`, exit 0 = all passed):
  `SynapseWallpaper.exe --selftest exe\test-results\<name> --seconds 20 --check-all [--force4k --preset championship]`.
  It refuses (exit 4) while another instance runs. Each run uses a fresh WebView2 data folder → first-run timings.
- Normal-mode tests without touching the user's real settings: `--data exe\test-results\<name>\data`.

## Architecture (where things are)

| File | Role |
| --- | --- |
| `Program.cs` | Mutex `Local\SYNAPSE.Desktop.Wallpaper`, IPC to the running instance, WebView2 runtime check, exit codes 0/1/2/3/4 |
| `SynapseApplication.cs` | ApplicationContext: env, surfaces per monitor, `DesiredFor()` (pause/deep pause/fps/props per surface), watchdog (2 s), rebuild scheduling with back-off, warm-up, settings protocol (`HandleSettingsMessage`, `BuildStateJson`, `BuildStatusJsonAsync`) |
| `Desktop/DesktopHost.cs` | Finds the layer behind the icons: `ProgmanWorkerW` (24H2+) → `LegacyWorkerW` (0x052C) → `ProgmanDirect`; `Describe()` gives ancestry/z-order evidence |
| `Wallpaper/WallpaperSurface.cs` | Child `NativeWindow` in the layer + `CoreWebView2Controller`; init script `window.__SYNAPSE_INIT__`; diffed `props`/`fps`/`pause` messages; deep pause (`IsVisible=false` + `TrySuspendAsync` after 3 s); process-failure handling; capture/stats for tests |
| `Web/host-bridge.js` | Emulates `wallpaperPropertyListener` / `wallpaperRegisterAudioListener`; **parks `requestAnimationFrame` while paused**; draws the first frame before an initial pause; forwards mouse; reports `ready` + WebGL renderer |
| `Core/WebContent.cs` | Serves embedded `web/*` at `https://synapse.example/`; every other host → 403 (counted: offline proof) |
| `System/ControlWindow.cs` | Hidden window `SYNAPSE.Desktop.Control`: `TaskbarCreated`, display change, session lock, power (suspend/resume, display state, AC/DC, energy saver), registered msg `SYNAPSE.Desktop.Command` |
| `System/ActivityMonitor.cs` | 750 ms poll: fullscreen (geometry) / maximized per monitor, foreground, power |
| `System/AutoStart.cs` | `HKCU\...\Run` value `SYNAPSE Wallpaper` = `"<exe>" --autostart`; respects Task Manager `StartupApproved` |
| `Media/` | WASAPI loopback → 64+64 log bands; cursor polling + passive LL mouse hook (empty desktop only, MSAA hit test) |
| `UI/` | Tray (dark menu) and settings window (WebView2 page `Web/settings/`, generated from `properties.json`) |
| `SelfTest.cs` | All automated real-desktop checks; writes `selftest-report.json` + PNGs |

## Gotchas learned the hard way (measured, see docs/DECISIONS.md)

- Everything shares **one WebView2 browser + GPU process**. Anything another page renders competes with the
  wallpaper. The first paint of the settings page compiles Skia shaders and froze the wallpaper ~1.4 s →
  hence the one-time off-screen **warm-up** (marker `WebView2\synapse-warmup.txt` = runtime version), run in
  parallel with the wallpaper pages kept hidden (`_holdHidden`, hidden without suspension).
- Keep the settings page cheap: no `backdrop-filter`, no continuous animation.
- Settings page scrolling (fixed in 1.1.0): the `.app` grid row is `minmax(0, 1fr)` and the flex/grid children
  have `min-height: 0`, so long sections (Visual: every visual mode) scroll inside `.content` instead of being
  clipped. Scroll bars are styled with `::-webkit-scrollbar` only — setting `scrollbar-color`/`scrollbar-width`
  makes Chromium ignore those pseudo-elements.
- A paused page whose frame loop keeps calling `requestAnimationFrame` wakes renderer + GPU process at the
  display rate (179 Hz here): 1.7 % CPU idle. host-bridge parks the loop → 0.05 %.
- The page's `perf.fps` is an EMA (α 0.05): one 230 ms stall reads as "36 fps" for a second. Judge
  smoothness from `__synapse.app.perf.intervals` (last 240 frame intervals), as the self-test does.
- The web build re-sizes only when the preset changes, so a live `powersaving` toggle would cap the fps but
  keep the full internal resolution. host-bridge dispatches a synthetic `resize` when `powersaving` changes.
- Two processes logging at once: the log uses shared-write appends with retry (lines were lost before).
- PowerShell gotchas when inspecting windows: `$null` marshals to `""` (use `[NullString]::Value`); output
  inside an `EnumWindows` script-block callback is discarded; perf-counter paths are localized (pt-BR) →
  use the CIM classes `Win32_PerfFormattedData_GPUPerformanceCounters_*`.
- Wallpaper Engine runs on this machine and shares the same WorkerW; our windows go on top of its windows.

## Settings

`%APPDATA%\SYNAPSE\settings.json` (`AppSettings`: Enabled, Monitor, FpsLimit, RenderResolution native|4k,
PauseOnFullscreen/Maximized/Lock, BatteryPolicy none|saver|pause, BackgroundFps 0|30|15, FirstRunShown,
Props = WE property values validated against `properties.json`). Logs and WebView2 data:
`%LOCALAPPDATA%\SYNAPSE\`. Adding a WE property to `src/wallpaper-engine/properties.json` makes it appear
in the settings UI automatically (labels/hints in `Web/settings/settings.js` are optional).
