# SYNAPSE standalone (exe/) — notes for coding agents

Native Windows 10/11 host for the SYNAPSE web wallpaper: C# / .NET 10 / WinForms + WebView2, renders the
**unmodified** web build behind the desktop icons. User docs (Portuguese): `README.md`, `BUILD.md`,
`docs/DECISIONS.md`, `docs/LIMITATIONS.md`, `docs/TEST_REPORT.md`.

## Ground rules

- All exe-specific work stays inside `exe/`. The final binary must be `exe/publish/SynapseWallpaper.exe`.
- **Never modify the web project to suit the exe.** The exe embeds `dist/` as-is; host-specific behaviour
  goes in `src/SynapseWallpaper/Web/host-bridge.js` (WE API emulation) or C#. The WE project must keep working.
- **World Championship never gets a lower internal resolution** — not on battery, not with the user's own
  "Economia de energia" toggle (the web build would scale it to 75 %): the host sends `powersaving=false` + 30 fps. `DesiredFor()` in `SynapseApplication.cs` enforces it; the self-test checks it.
- Don't claim a test passed unless it ran. Not-executed items are listed in `docs/LIMITATIONS.md`.
- Don't use `SPI_SETDESKWALLPAPER` (it changes the user's wallpaper settings); repaint with `RedrawWindow`.
- Tests that disturb the user's session (Explorer restart, lock, sleep, display changes) need permission.

## Build / test

- `powershell -ExecutionPolicy Bypass -File exe\scripts\build.ps1 [-SkipWeb]` → `npm run build` + `dotnet publish`
  (Release, win-x64, self-contained, single file, compressed). .NET SDK 10.0.404 is installed machine-wide.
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
