using System.Diagnostics;
using System.Text.Json;
using Synapse.Desktop.Core;
using Synapse.Desktop.SystemIntegration;

namespace Synapse.Desktop;

/// <summary>
/// `SynapseWallpaper.exe --selftest &lt;dir&gt; [--seconds N] [--force4k] [--preset id] [--monitor id] [--check-autostart]`
/// Runs the real app on the real desktop with isolated settings (dir\data), verifies it, writes
/// dir\selftest-report.json plus one PNG per monitor (what the WebView2 renders), then exits
/// (code 0 = every check passed, 1 = a check failed).
/// </summary>
internal sealed class SelfTest
{
    private readonly SynapseApplication _app;
    private readonly CommandLine _cmd;
    private readonly string _dir;
    private readonly List<Dictionary<string, object?>> _checks = new();
    private readonly Dictionary<string, object?> _report = new();
    private bool _ok = true;

    public SelfTest(SynapseApplication app, CommandLine cmd)
    {
        _app = app;
        _cmd = cmd;
        _dir = Path.GetFullPath(cmd.SelfTestDir!);
    }

    private void Check(string name, bool pass, object? detail = null)
    {
        _ok &= pass;
        _checks.Add(new() { ["check"] = name, ["pass"] = pass, ["detail"] = detail });
        Log.Info($"selftest {(pass ? "PASS" : "FAIL")}: {name} — {JsonSerializer.Serialize(detail)}");
    }

    private static async Task<bool> WaitUntil(Func<bool> cond, double seconds)
    {
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed.TotalSeconds < seconds)
        {
            if (cond()) return true;
            await Task.Delay(200);
        }
        return cond();
    }

    public async Task RunAsync()
    {
        var total = Stopwatch.StartNew();
        Directory.CreateDirectory(_dir);
        try
        {
            _report["startedAt"] = DateTime.Now.ToString("s");
            _report["machine"] = new { os = Environment.OSVersion.VersionString, cores = Environment.ProcessorCount };
            _report["exe"] = AutoStart.ExePath;
            bool ready = await WaitUntil(() => _app.Surfaces.Count > 0 && _app.Surfaces.All(s => s.Ready), 90);
            _report["startupSeconds"] = Math.Round(total.Elapsed.TotalSeconds, 2);
            _report["settingsWarmupMs"] = _app.WarmupMs;
            _report["secondsFromProcessStartToReady"] = Math.Round((DateTime.Now - Process.GetCurrentProcess().StartTime).TotalSeconds, 2);
            _report["webview2"] = _app.WebEnvironment?.BrowserVersionString;
            _report["browserArguments"] = SynapseApplication.BrowserArguments;
            _report["settings"] = new { _app.Settings.Monitor, _app.Settings.FpsLimit, _app.Settings.RenderResolution, preset = _app.Settings.Preset };
            Check("wallpaper surfaces started and pages ready", ready, $"{_app.Surfaces.Count} surface(s) in {total.Elapsed.TotalSeconds:0.0} s");
            if (!ready) return;

            // ── behind the desktop icons ──
            foreach (var s in _app.Surfaces)
            {
                var d = s.Describe();
                bool behind = d.TryGetValue("parentIsTarget", out var a) && a is true
                    && d.TryGetValue("containerBelowDesktopIcons", out var b) && b is true
                    && d.TryGetValue("windowVisible", out var c) && c is true
                    && d.TryGetValue("parentVisible", out var e) && e is true
                    && d.TryGetValue("cloaked", out var f) && f is false;
                Check($"monitor {s.Monitor.Index}: window parented behind SHELLDLL_DefView (desktop icons)", behind, d);
            }

            // ── let it run, then look at what it renders ──
            // running phase: fps + memory sampled along the way (a long --seconds makes it a soak test)
            var soak = new List<object>();
            var soakFps = new List<double>();
            var soakPriv = new List<double>();
            var soakSw = Stopwatch.StartNew();
            int step = Math.Clamp(_cmd.SelfTestSeconds / 20, 3, 30);
            while (soakSw.Elapsed.TotalSeconds < _cmd.SelfTestSeconds)
            {
                await Task.Delay(TimeSpan.FromSeconds(Math.Min(step, Math.Max(0.5, _cmd.SelfTestSeconds - soakSw.Elapsed.TotalSeconds))));
                var st0 = await _app.Surfaces[0].StatsAsync();
                double f = st0?.GetProperty("fps").GetDouble() ?? 0;
                var (ws, priv) = TreeMemoryMB();
                soakFps.Add(f);
                soakPriv.Add(priv);
                string heap = await _app.Surfaces[0].EvalAsync("performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 : -1");
                string gl = await _app.Surfaces[0].EvalAsync("JSON.stringify(__synapse.app.renderer.info.memory)");
                soak.Add(new { t = Math.Round(soakSw.Elapsed.TotalSeconds), fps = Math.Round(f, 1), workingSetMB = ws, privateMB = priv, byKind = MemoryByKind(), jsHeapMB = heap, three = JsonSerializer.Deserialize<string>(gl), adaptive = st0?.GetProperty("adaptiveScale").GetDouble() });
            }
            _report["runningPhase"] = soak;
            if (soakFps.Count >= 4)
            {
                int q = Math.Max(1, soakPriv.Count / 4);
                double early = soakPriv.Take(q).Average(), late = soakPriv.Skip(soakPriv.Count - q).Average();
                Check($"stability over {_cmd.SelfTestSeconds} s: frame rate holds and memory does not grow", soakFps.Min() >= _app.Surfaces[0].Fps * 0.9 && late <= early * 1.15 + 40,
                    new { fpsMin = Math.Round(soakFps.Min(), 1), fpsMax = Math.Round(soakFps.Max(), 1), privateMBEarly = Math.Round(early), privateMBLate = Math.Round(late), samples = soakFps.Count });
            }
            var surfaces = new List<object>();
            foreach (var s in _app.Surfaces)
            {
                var st = await s.StatsAsync();
                string png = Path.Combine(_dir, $"monitor{s.Monitor.Index}.png");
                bool captured = await s.CaptureAsync(png);
                int[]? pngSize = null;
                if (captured) using (var img = Image.FromFile(png)) pngSize = [img.Width, img.Height];
                var expected = s.ForcedSize() is { } fs ? new[] { fs.w, fs.h } : new[] { s.Monitor.Bounds.Width, s.Monitor.Bounds.Height };
                int[] output = st is { } o ? [o.GetProperty("output")[0].GetInt32(), o.GetProperty("output")[1].GetInt32()] : [0, 0];
                int[] internalRes = st is { } i ? [i.GetProperty("internal")[0].GetInt32(), i.GetProperty("internal")[1].GetInt32()] : [0, 0];
                double fps = st?.GetProperty("fps").GetDouble() ?? 0;
                string quality = st?.GetProperty("quality").GetString() ?? "";
                int photons = st?.GetProperty("photons").GetInt32() ?? 0;
                int glyphs = st?.GetProperty("glyphs").GetInt32() ?? 0;
                int fibers = st?.GetProperty("fibers").GetInt32() ?? 0;
                string renderer = s.Renderer ?? "";
                int n = s.Monitor.Index;
                Check($"monitor {n}: WebGL 2 on the hardware GPU", renderer.Length > 0 && !renderer.Contains("SwiftShader", StringComparison.OrdinalIgnoreCase) && !renderer.Contains("Basic Render", StringComparison.OrdinalIgnoreCase), renderer);
                Check($"monitor {n}: render output = {expected[0]}×{expected[1]}", output[0] == expected[0] && output[1] == expected[1], new { output, @internal = internalRes, quality });
                if (quality == "championship") Check($"monitor {n}: World Championship keeps the native internal resolution", internalRes[0] == output[0] && internalRes[1] == output[1], internalRes);
                Check($"monitor {n}: animating (fps > 0, photons in flight, glyphs, fibres)", fps > 5 && photons > 0 && glyphs >= 2000 && fibers >= 90, new { fps = Math.Round(fps, 1), photons, glyphs, fibers });
                Check($"monitor {n}: frame rate follows the limit ({s.Fps} fps)", fps <= s.Fps * 1.1 + 1 && fps >= Math.Min(s.Fps, 60) * 0.8, Math.Round(fps, 1));
                Check($"monitor {n}: capture of the WebView2 output", captured && pngSize != null, new { png = Path.GetFileName(png), size = pngSize });
                Check($"monitor {n}: no console errors", s.ConsoleErrors == 0, s.ConsoleLog);
                surfaces.Add(new { monitor = s.Monitor.Label, desktop = s.Describe(), stats = st, renderer, s.Vendor, png = Path.GetFileName(png), pngSize });
            }
            _report["surfaces"] = surfaces;

            // ── resource usage while running ──
            _report["resourcesRunning"] = await MeasureAsync(5);

            // ── manual pause / resume ──
            var first = _app.Surfaces[0];
            _app.SetManualPause(true);
            await Task.Delay(1500);
            double p1 = await NowAsync(first);
            await Task.Delay(1500);
            double p2 = await NowAsync(first);
            Check("pause freezes the simulation", p1 > 0 && Math.Abs(p2 - p1) < 1e-6, new { p1, p2 });
            _report["resourcesPaused"] = await MeasureAsync(4);
            _app.SetManualPause(false);
            await Task.Delay(2000);
            double p3 = await NowAsync(first);
            Check("resume continues without a time jump", p3 > p2 + 0.5 && p3 < p2 + 4, new { p2, p3 });

            // ── deep pause (what fullscreen apps / lock / display-off trigger): hidden + suspended ──
            _app.TestDeepPause = true;
            _app.ApplyState();
            await Task.Delay(6000);
            var deep = await MeasureAsync(4);
            _report["resourcesDeepPause"] = deep;
            Check("deep pause hides the pages", _app.Surfaces.All(s => s.Hidden), _app.Surfaces.Select(s => s.StateReason).ToList());
            _app.TestDeepPause = false;
            _app.ApplyState();
            await Task.Delay(3000);
            double d1 = await NowAsync(first);
            await Task.Delay(1500);
            double d2 = await NowAsync(first);
            Check("wallpaper resumes after deep pause", d2 > d1 + 0.5, new { d1, d2 });

            _report["activityMonitor"] = new { desktopFocused = _app.Activity.DesktopFocused, foreground = _app.Activity.ForegroundDescription, power = _app.Activity.Power.ToString(), cover = Monitors.GetAll().Select(m => new { m.Label, cover = _app.Activity.CoverFor(m).ToString() }) };

            // ── battery / Windows energy saver policy ("saver"): World Championship keeps its native internal
            //    resolution and only caps the frame rate; other presets switch to power saving ──
            {
                string policyBefore = _app.Settings.BatteryPolicy;
                _app.Settings.BatteryPolicy = "saver";
                _app.TestSavingPower = true;
                _app.ApplyState();
                await Task.Delay(4000);
                var bs = await _app.Surfaces[0].StatsAsync();
                int[] outRes = bs is { } o1 ? [o1.GetProperty("output")[0].GetInt32(), o1.GetProperty("output")[1].GetInt32()] : [0, 0];
                int[] inRes = bs is { } o2 ? [o2.GetProperty("internal")[0].GetInt32(), o2.GetProperty("internal")[1].GetInt32()] : [0, 0];
                double bfps = bs?.GetProperty("fps").GetDouble() ?? 0;
                string q = bs?.GetProperty("quality").GetString() ?? "";
                bool ok = q == "championship"
                    ? inRes[0] == outRes[0] && inRes[1] == outRes[1] && bfps is > 25 and < 33
                    : inRes[0] < outRes[0] && bfps is > 25 and < 33;
                Check(q == "championship" ? "energy saver + World Championship: native internal resolution kept, only fps capped (30)" : "energy saver: power saving applied (30 fps, reduced internal resolution)", ok,
                    new { quality = q, output = outRes, @internal = inRes, fps = Math.Round(bfps, 1), reason = _app.Surfaces[0].StateReason });
                _app.TestSavingPower = false;
                _app.Settings.BatteryPolicy = policyBefore;
                _app.ApplyState();
                await Task.Delay(2500);
            }

            // ── manual "Economia de energia" (tray / settings, the WE 'powersaving' property): lighter mode on
            //    ECO/BALANCED/ULTRA; on World Championship only a 30 fps cap. Turning it off restores the preset ──
            {
                async Task<(string q, int[] o, int[] i, double f)> ResAsync()
                {
                    var j = await _app.Surfaces[0].StatsAsync();
                    if (j is not { } v) return ("", [0, 0], [0, 0], 0);
                    return (v.GetProperty("quality").GetString() ?? "",
                        [v.GetProperty("output")[0].GetInt32(), v.GetProperty("output")[1].GetInt32()],
                        [v.GetProperty("internal")[0].GetInt32(), v.GetProperty("internal")[1].GetInt32()],
                        v.GetProperty("fps").GetDouble());
                }
                var before = await ResAsync();
                _app.SetProp("powersaving", true);
                await Task.Delay(4000);
                var on = await ResAsync();
                bool wc = on.q == "championship";
                bool okOn = on.f is > 25 and < 33 && (wc ? on.i[0] == on.o[0] && on.i[1] == on.o[1] : on.i[0] < before.i[0]);
                Check(wc ? "manual power saving + World Championship: native internal resolution kept, only fps capped (30)"
                         : "manual power saving: 30 fps and reduced internal resolution", okOn,
                    new { quality = on.q, output = on.o, internalBefore = before.i, @internal = on.i, fps = Math.Round(on.f, 1), reason = _app.Surfaces[0].StateReason });
                _app.SetProp("powersaving", false);
                await Task.Delay(4000);
                var off = await ResAsync();
                Check("power saving off restores the preset (internal resolution and fps)",
                    off.i[0] == before.i[0] && off.i[1] == before.i[1] && off.f > before.f * 0.9,
                    new { internalBefore = before.i, internalAfter = off.i, fpsBefore = Math.Round(before.f, 1), fpsAfter = Math.Round(off.f, 1) });
            }

            // ── offline ──
            Check("offline: no request left the app", _app.Content.BlockedRequests == 0, new { blocked = _app.Content.BlockedRequests, last = _app.Content.LastBlockedUrl });

            // ── settings persistence (isolated settings file of this test) ──
            _app.SetProp("bloom", 150);
            _app.SetFpsLimit(_app.Settings.FpsLimit);
            await Task.Delay(1200); // debounced save
            using (var doc = JsonDocument.Parse(File.ReadAllText(_app.Paths.SettingsFile)))
            {
                double saved = doc.RootElement.GetProperty("Props").GetProperty("bloom").GetDouble();
                Check("settings are written to disk", saved == 150, _app.Paths.SettingsFile);
            }
            _app.SetProp("bloom", 100);

            // ── recovery: destroy the host window the way an Explorer crash does (its WorkerW and our child die) ──
            {
                int n = _app.Surfaces.Count, rebuildsBefore = _app.Rebuilds;
                var victim = _app.Surfaces[0];
                var sw = Stopwatch.StartNew();
                bool destroyed = Native.Win32.DestroyWindow(victim.Hwnd);
                bool rebuilt = await WaitUntil(() => _app.Rebuilds > rebuildsBefore && _app.Surfaces.Count == n && _app.Surfaces.All(s => s.Ready && !s.IsBroken), 45);
                bool attached = rebuilt && _app.Surfaces.All(s => s.Describe().TryGetValue("containerBelowDesktopIcons", out var v) && v is true);
                Check("recovery: wallpaper rebuilt automatically after its window was destroyed", destroyed && rebuilt && attached,
                    new { destroyed, rebuilt, attachedBehindIcons = attached, seconds = Math.Round(sw.Elapsed.TotalSeconds, 1), victim.BrokenReason });
                await Task.Delay(1500);
            }

            // ── starting paused (e.g. under a maximized window): a real frame is drawn, then frozen; the
            //    paused page parks its frame loop (no wake-ups at the display refresh rate) ──
            {
                int rebuildsBefore = _app.Rebuilds;
                _app.SetManualPause(true);
                _app.RestartWallpaper("self-test: start paused");
                bool rebuilt = await WaitUntil(() => _app.Rebuilds > rebuildsBefore && _app.Surfaces.All(s => s.Ready), 45);
                await Task.Delay(2500);
                var s0 = _app.Surfaces[0];
                double a = await NowAsync(s0);
                await Task.Delay(1500);
                double b = await NowAsync(s0);
                string png = Path.Combine(_dir, "start-paused.png");
                bool captured = await s0.CaptureAsync(png);
                double bright = captured ? BrightFraction(png) : 0;
                Check("start paused: first frame drawn, then frozen", rebuilt && a > 0 && a == b && bright > 0.005, new { now1 = a, now2 = b, brightPixelFraction = Math.Round(bright, 4), png = "start-paused.png" });
                _app.SetManualPause(false);
                await Task.Delay(2000);
                double c = await NowAsync(s0);
                Check("start paused: resumes when unpaused", c > b + 0.5, new { before = b, after = c });
            }

            if (_cmd.SelfTestFullscreen) await FullscreenCheckAsync();
            if (_cmd.SelfTestSettings) await SettingsCheckAsync();

            // ── start with Windows (HKCU Run), restored to its previous state afterwards ──
            if (_cmd.SelfTestAutoStart)
            {
                string? before = AutoStart.RegisteredCommand();
                AutoStart.Set(true);
                string? on = AutoStart.RegisteredCommand();
                Check("autostart: HKCU Run value written", on == AutoStart.Command && AutoStart.IsEnabled, on);
                AutoStart.Set(false);
                string? off = AutoStart.RegisteredCommand();
                Check("autostart: HKCU Run value removed", off == null && !AutoStart.IsEnabled, off);
                if (before != null)
                {
                    using var run = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true);
                    run.SetValue(AutoStart.ValueName, before);
                }
                _report["autostartRestoredTo"] = before;
            }
        }
        catch (Exception ex)
        {
            Check("self-test ran without exceptions", false, ex.ToString());
        }
        finally
        {
            _report["checks"] = _checks;
            _report["passed"] = _checks.Count(c => c["pass"] is true);
            _report["failed"] = _checks.Count(c => c["pass"] is false);
            _report["durationSeconds"] = Math.Round(total.Elapsed.TotalSeconds, 1);
            _report["log"] = Log.CurrentFile;
            File.WriteAllText(Path.Combine(_dir, "selftest-report.json"), JsonSerializer.Serialize(_report, new JsonSerializerOptions { WriteIndented = true }));
            Log.Info($"selftest finished: {(_ok ? "ALL PASSED" : "FAILURES")} ({_report["passed"]} passed, {_report["failed"]} failed)");
            _app.ExitCode = _ok ? 0 : 1;
            _app.Shutdown();
        }
    }

    /// <summary>A borderless window covering one monitor stands in for a fullscreen game: that monitor must
    /// go into deep pause (hidden + suspended) while the other monitors keep animating.</summary>
    private async Task FullscreenCheckAsync()
    {
        var target = _app.Surfaces.OrderBy(s => s.Monitor.Primary ? 1 : 0).First(); // prefer a secondary monitor
        var others = _app.Surfaces.Where(s => s != target).ToList();
        _app.Settings.PauseOnFullscreen = true;
        _app.Settings.PauseOnMaximized = false;
        using var cover = new Form
        {
            FormBorderStyle = FormBorderStyle.None,
            StartPosition = FormStartPosition.Manual,
            Bounds = target.Monitor.Bounds,
            BackColor = Color.FromArgb(2, 10, 40),
            ShowInTaskbar = false,
            Text = "SYNAPSE self-test — tela cheia simulada",
        };
        cover.Controls.Add(new Label { Dock = DockStyle.Fill, ForeColor = Color.FromArgb(143, 168, 216), TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 16), Text = "SYNAPSE — teste de pausa em tela cheia (alguns segundos)" });
        cover.Show();
        _app.Activity.Poll();
        bool paused = await WaitUntil(() => target.Hidden, 6);
        string reason = target.StateReason;
        bool othersRunning = others.All(s => !s.Hidden && !s.Paused);
        await Task.Delay(1000);
        double otherA = others.Count > 0 ? await NowAsync(others[0]) : 0;
        await Task.Delay(1000);
        double otherB = others.Count > 0 ? await NowAsync(others[0]) : 1;
        cover.Close();
        _app.Activity.Poll();
        bool resumed = await WaitUntil(() => !target.Hidden && !target.Paused, 6);
        await Task.Delay(2500);
        double t1 = await NowAsync(target);
        await Task.Delay(1000);
        double t2 = await NowAsync(target);
        _app.Settings.PauseOnFullscreen = false;
        _app.ApplyState();
        Check($"fullscreen window on monitor {target.Monitor.Index}: that monitor pauses (deep pause)", paused, reason);
        if (others.Count > 0) Check("fullscreen: the other monitors keep animating", othersRunning && otherB > otherA, new { otherA, otherB });
        Check("fullscreen closed: wallpaper resumes", resumed && t2 > t1, new { t1, t2 });
    }

    /// <summary>Opens the real settings window, captures each section and drives one control end to end
    /// (page → host → wallpaper).</summary>
    private async Task SettingsCheckAsync()
    {
        var fpsBefore = await SampleFpsAsync(4);
        var openSw = Stopwatch.StartNew();
        _app.OpenSettings();
        long openSyncMs = openSw.ElapsedMilliseconds;
        var w = _app.OpenSettingsWindow;
        bool ready = w != null && await WaitUntil(() => w!.PageReady, 30);
        Check("settings window opens and receives the state", ready, w?.Text);
        if (!ready || w == null) return;
        await Task.Delay(2000);
        // the 240-interval buffer now spans window creation + page load
        long dumpMs = openSw.ElapsedMilliseconds;
        var opening = JsonSerializer.Deserialize<double[]>(await IntervalsAsync()) ?? [];
        // when (ms after OpenSettings) each long frame ended, counting back from the dump
        var stalls = new List<object>();
        double tail = 0;
        for (int i = opening.Length - 1; i >= 0; i--)
        {
            if (opening[i] > 25) stalls.Add(new { endedAtMs = Math.Round(dumpMs - tail), lengthMs = opening[i] });
            tail += opening[i];
        }
        _report["settingsOpening"] = new { openSyncMs, timeline = w.Timeline.Select(t => new { t.step, t.ms }).ToList(), stalls };
        double worstOpening = opening.Length > 0 ? opening.Max() : 0;
        int slowOpening = opening.Count(x => x > 25);
        await Task.Delay(1500);
        var fpsWithSettings = await SampleFpsAsync(4);
        var steady = JsonSerializer.Deserialize<double[]>(await IntervalsAsync()) ?? [];
        string sections = await w.EvalAsync("JSON.stringify([...document.querySelectorAll('#nav button')].map(b => b.dataset.id))");
        var ids = JsonSerializer.Deserialize<string[]>(JsonSerializer.Deserialize<string>(sections) ?? "[]") ?? [];
        var shots = new List<object>();
        foreach (string id in ids)
        {
            await w.EvalAsync($"document.querySelector('#nav button[data-id=\"{id}\"]').click()");
            await Task.Delay(id == "visual" ? 1200 : 700);
            string file = Path.Combine(_dir, $"settings-{id}.png");
            bool ok = await w.CaptureAsync(file);
            string info = await w.EvalAsync("JSON.stringify({controls: document.querySelectorAll('.row, .card-pick').length, title: document.getElementById('title').textContent})");
            shots.Add(new { id, png = ok ? Path.GetFileName(file) : null, info = JsonSerializer.Deserialize<string>(info) });
        }
        _report["settingsSections"] = shots;
        Check("settings: every section renders", ids.Length >= 8 && shots.Count == ids.Length, shots);

        // FPS limit 30 through the page, as a click would do it
        int before = _app.Settings.FpsLimit;
        await w.EvalAsync("document.querySelector('#nav button[data-id=\"performance\"]').click()");
        await Task.Delay(500);
        await w.EvalAsync("[...document.querySelectorAll('.seg[aria-label=\"Limite de FPS\"] button')].find(b => b.dataset.value === '30').click()");
        bool applied = await WaitUntil(() => _app.Settings.FpsLimit == 30 && _app.Surfaces.All(s => s.Fps == 30), 5);
        await Task.Delay(3500);
        var st = await _app.Surfaces[0].StatsAsync();
        double fps = st?.GetProperty("fps").GetDouble() ?? 0;
        Check("settings: FPS limit changed in the page reaches the wallpaper", applied && fps is > 25 and < 33, new { limit = _app.Settings.FpsLimit, measuredFps = Math.Round(fps, 1) });
        await w.EvalAsync($"[...document.querySelectorAll('.seg[aria-label=\"Limite de FPS\"] button')].find(b => b.dataset.value === '{before}').click()");
        await WaitUntil(() => _app.Settings.FpsLimit == before, 5);

        string errors = await w.EvalAsync("JSON.stringify(window.__errors)");
        Check("settings: no script errors", JsonSerializer.Deserialize<string>(errors) == "[]", JsonSerializer.Deserialize<string>(errors));
        w.Close();
        await Task.Delay(800);
        var fpsAfter = await SampleFpsAsync(4);
        _report["fpsAroundSettingsWindow"] = new { before = fpsBefore, open = fpsWithSettings, closed = fpsAfter, openingIntervalsMs = opening, steadyIntervalsMs = steady };
        Check("settings window open: wallpaper keeps its frame rate (steady state, last 240 frames)", steady.Length > 100 && steady.Max() < 25, new { maxIntervalMs = steady.Length > 0 ? steady.Max() : 0, frames = steady.Length });
        Check("settings window opening: wallpaper hitch below 250 ms", worstOpening < 250, new { worstIntervalMs = worstOpening, framesOver25ms = slowOpening });
        Check("settings window closes and is released", _app.OpenSettingsWindow == null, null);
    }

    /// <summary>Working set / private MB per process kind (host, Browser, Gpu, Renderer…), summed.</summary>
    private Dictionary<string, string> MemoryByKind()
    {
        var acc = new Dictionary<string, (long ws, long priv)>();
        void Add(string kind, int pid)
        {
            try
            {
                using var p = Process.GetProcessById(pid);
                var cur = acc.TryGetValue(kind, out var v) ? v : (0, 0);
                acc[kind] = (cur.ws + p.WorkingSet64, cur.priv + p.PrivateMemorySize64);
            }
            catch { }
        }
        Add("host", Environment.ProcessId);
        try { if (_app.WebEnvironment != null) foreach (var p in _app.WebEnvironment.GetProcessInfos()) Add(p.Kind.ToString(), p.ProcessId); } catch { }
        return acc.ToDictionary(kv => kv.Key, kv => $"{kv.Value.ws / 1048576} / {kv.Value.priv / 1048576}");
    }

    /// <summary>Working set and private memory (MB) of this process and its WebView2 processes.</summary>
    private (double ws, double priv) TreeMemoryMB()
    {
        var pids = new List<int> { Environment.ProcessId };
        try { if (_app.WebEnvironment != null) foreach (var p in _app.WebEnvironment.GetProcessInfos()) pids.Add(p.ProcessId); } catch { }
        long ws = 0, priv = 0;
        foreach (int pid in pids)
            try { using var p = Process.GetProcessById(pid); ws += p.WorkingSet64; priv += p.PrivateMemorySize64; } catch { }
        return (Math.Round(ws / 1048576.0), Math.Round(priv / 1048576.0));
    }

    /// <summary>Fraction of pixels brighter than luminance 80 (grid sample). The empty page (#000a28) has
    /// none; the scene has fibres, photons and glyphs.</summary>
    private static double BrightFraction(string png)
    {
        using var bmp = new Bitmap(png);
        double sum = 0;
        int n = 0;
        for (int y = 0; y < bmp.Height; y += 12)
            for (int x = 0; x < bmp.Width; x += 12)
            {
                var c = bmp.GetPixel(x, y);
                if (0.2126 * c.R + 0.7152 * c.G + 0.0722 * c.B > 80) sum++;
                n++;
            }
        return n == 0 ? 0 : sum / n;
    }

    /// <summary>Last 240 presented-frame intervals (ms) of the first surface.</summary>
    private async Task<string> IntervalsAsync()
    {
        string r = await _app.Surfaces[0].EvalAsync("JSON.stringify(__synapse.app.perf.intervals.map(x => Math.round(x * 10) / 10))");
        return JsonSerializer.Deserialize<string>(r) ?? "";
    }

    /// <summary>Per monitor: [min, mean] of the page-reported fps, polled every 500 ms.</summary>
    private async Task<Dictionary<string, double[]>> SampleFpsAsync(int seconds)
    {
        var samples = new Dictionary<string, List<double>>();
        for (int i = 0; i < seconds * 2; i++)
        {
            foreach (var s in _app.Surfaces)
            {
                var st = await s.StatsAsync();
                if (st == null) continue;
                string k = $"monitor{s.Monitor.Index}";
                if (!samples.TryGetValue(k, out var l)) samples[k] = l = new();
                l.Add(st.Value.GetProperty("fps").GetDouble());
            }
            await Task.Delay(500);
        }
        return samples.ToDictionary(kv => kv.Key, kv => new[] { Math.Round(kv.Value.Min(), 1), Math.Round(kv.Value.Average(), 1) });
    }

    private static async Task<double> NowAsync(Wallpaper.WallpaperSurface s)
    {
        var st = await s.StatsAsync();
        return st?.GetProperty("now").GetDouble() ?? -1;
    }

    /// <summary>CPU (% of the whole machine) and memory of this process and every WebView2 process.</summary>
    private async Task<object> MeasureAsync(int seconds)
    {
        var pids = new List<(int pid, string kind)> { (Environment.ProcessId, "host (SynapseWallpaper.exe)") };
        try
        {
            if (_app.WebEnvironment != null)
                foreach (var p in _app.WebEnvironment.GetProcessInfos()) pids.Add((p.ProcessId, p.Kind.ToString()));
        }
        catch { }
        var before = new Dictionary<int, TimeSpan>();
        foreach (var (pid, _) in pids)
            try { using var p = Process.GetProcessById(pid); before[pid] = p.TotalProcessorTime; } catch { }
        var sw = Stopwatch.StartNew();
        await Task.Delay(seconds * 1000);
        double wall = sw.Elapsed.TotalSeconds;
        var rows = new List<object>();
        double cpuTotal = 0;
        long wsTotal = 0, privTotal = 0;
        foreach (var (pid, kind) in pids)
        {
            try
            {
                using var p = Process.GetProcessById(pid);
                p.Refresh();
                double cpu = before.TryGetValue(pid, out var t0) ? (p.TotalProcessorTime - t0).TotalSeconds / wall / Environment.ProcessorCount * 100 : 0;
                cpuTotal += cpu;
                wsTotal += p.WorkingSet64;
                privTotal += p.PrivateMemorySize64;
                rows.Add(new { pid, kind, cpuPercent = Math.Round(cpu, 2), workingSetMB = Math.Round(p.WorkingSet64 / 1048576.0, 1), privateMB = Math.Round(p.PrivateMemorySize64 / 1048576.0, 1) });
            }
            catch { }
        }
        return new
        {
            windowSeconds = Math.Round(wall, 1),
            cpuPercentOfMachine = Math.Round(cpuTotal, 2),
            workingSetMB = Math.Round(wsTotal / 1048576.0, 1),
            privateMB = Math.Round(privTotal / 1048576.0, 1),
            processes = rows,
        };
    }
}
