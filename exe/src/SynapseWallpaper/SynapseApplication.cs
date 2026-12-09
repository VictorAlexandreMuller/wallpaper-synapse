using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Synapse.Desktop.Core;
using Synapse.Desktop.Desktop;
using Synapse.Desktop.Media;
using Synapse.Desktop.SystemIntegration;
using Synapse.Desktop.UI;
using Synapse.Desktop.Wallpaper;

namespace Synapse.Desktop;

/// <summary>
/// Owns everything: settings, the shared WebView2 environment, one wallpaper surface per selected
/// monitor, the tray, power/fullscreen/session handling and recovery (Explorer restart, display
/// changes, sleep, renderer/GPU/browser process failures).
/// </summary>
internal sealed class SynapseApplication : ApplicationContext
{
    public const string BrowserArguments =
        "--disable-features=CalculateNativeWinOcclusion --force_high_performance_gpu --disable-background-networking --no-first-run";

    private readonly CommandLine _cmd;
    private readonly AppPaths _paths;
    private readonly PropertySchema _schema;
    private readonly WebContent _content;
    private readonly SettingsStore _store;
    private readonly SynchronizationContext _ui;
    private readonly ControlWindow _control;
    private readonly ActivityMonitor _activity;
    private readonly DesktopInput _input;
    private readonly LoopbackAudio _audio = new();
    private readonly TrayController _tray;
    private readonly System.Windows.Forms.Timer _watchdog = new() { Interval = 2000 };
    private readonly System.Windows.Forms.Timer _rebuildTimer = new();
    private readonly List<WallpaperSurface> _surfaces = new();
    private readonly List<DateTime> _rebuildHistory = new();
    private CoreWebView2Environment? _env;
    private DesktopTarget? _target;
    private SettingsWindow? _settingsWindow;
    /// <summary>First launch / new WebView2 runtime: the pages load hidden while the settings warm-up runs.</summary>
    private bool _holdHidden;
    private bool _sessionLocked, _displayOff, _suspended, _shuttingDown, _building, _rebuildQueued, _envBroken;
    private int _watchdogTicks;
    private string _rebuildReason = "";

    public bool ManualPause { get; private set; }
    /// <summary>Self-test hook: forces the deep pause used for fullscreen apps / lock / display off.</summary>
    public bool TestDeepPause { get; set; }
    /// <summary>Self-test hook: behave as if on battery / Windows energy saver.</summary>
    public bool TestSavingPower { get; set; }
    public int ExitCode { get; set; }
    public AppSettings Settings => _store.Current;
    public IReadOnlyList<WallpaperSurface> Surfaces => _surfaces;
    public CoreWebView2Environment? WebEnvironment => _env;
    public WebContent Content => _content;
    public AppPaths Paths => _paths;
    public ActivityMonitor Activity => _activity;
    public DesktopTarget? Target => _target;
    public int Rebuilds { get; private set; }
    public event Action? SurfacesReady;
    public SettingsWindow? OpenSettingsWindow => _settingsWindow is { IsDisposed: false } w ? w : null;

    public SynapseApplication(CommandLine cmd, AppPaths paths)
    {
        _cmd = cmd;
        _paths = paths;
        _ui = SynchronizationContext.Current ?? throw new InvalidOperationException("UI synchronization context missing");
        _content = new WebContent(cmd.WebDir);
        _schema = new PropertySchema(_content.Text("/settings/properties.json"));
        _store = new SettingsStore(paths.SettingsFile, _schema, persist: true);
        if (cmd.Preset != null && _schema.Validate("preset", JsonSerializer.SerializeToElement(cmd.Preset)) is { } p) Settings.Props["preset"] = p;
        if (cmd.Force4K) Settings.RenderResolution = "4k";
        if (cmd.SelfTestDir != null)
        {
            // measurements must not depend on what the user has open: no automatic pauses during the test
            Settings.PauseOnFullscreen = false;
            Settings.PauseOnMaximized = false;
            Settings.BackgroundFps = 0;
            Settings.BatteryPolicy = "none";
        }

        _control = new ControlWindow();
        _activity = new ActivityMonitor(OwnWindows);
        _input = new DesktopInput(_ui);
        _tray = new TrayController(this);

        _control.ExplorerRestarted += () => ScheduleRebuild("Explorer restarted", 2500);
        _control.DisplayChanged += () => ScheduleDisplayCheck();
        _control.SessionLockChanged += locked => { _sessionLocked = locked; Log.Info($"session {(locked ? "locked" : "unlocked")}"); ApplyState(); };
        _control.DisplayPowerChanged += on => { _displayOff = !on; Log.Info($"display {(on ? "on" : "off")}"); ApplyState(); };
        _control.PowerSourceChanged += () => _activity.Poll();
        _control.Suspending += () => { _suspended = true; ApplyState(); };
        _control.Resumed += () => { _suspended = false; ApplyState(); ScheduleRebuildCheckAfterResume(); };
        _control.Command += OnCommand;
        _control.SessionEnding += () => Shutdown();
        _activity.Changed += ApplyState;

        _input.CursorMoved += pt => SurfaceAt(pt)?.Pointer("move", pt.X, pt.Y);
        _input.DesktopClick += pt => SurfaceAt(pt)?.Pointer("down", pt.X, pt.Y);
        _input.DesktopDoubleClick += pt => SurfaceAt(pt)?.Pointer("dbl", pt.X, pt.Y);
        _audio.Spectrum += OnSpectrum;

        _watchdog.Tick += (_, _) => Watchdog();
        _rebuildTimer.Tick += async (_, _) => { _rebuildTimer.Stop(); await BuildSurfacesAsync(_rebuildReason); };

        _ui.Post(async _ => await StartAsync(), null);
    }

    private IEnumerable<nint> OwnWindows()
    {
        foreach (var s in _surfaces) if (s.Hwnd != 0) yield return s.Hwnd;
        if (_settingsWindow is { IsDisposed: false } w && w.IsHandleCreated) yield return w.Handle;
        yield return _control.Handle;
    }

    // ═════════════════════════════ startup / shutdown ═════════════════════════════

    private async Task StartAsync()
    {
        try
        {
            if (_cmd.AutoStart) await WaitForShellAsync();
            if (_cmd.SelfTestDir == null && _cmd.DataRoot == null) AutoStart.RepairPathIfNeeded();
            await CreateEnvironmentAsync();
            // the warm-up runs in parallel with the wallpaper pages loading; they are revealed when it is done
            Task warmup = Settings.Enabled ? WarmUpSettingsPageAsync() : Task.CompletedTask;
            _holdHidden = !warmup.IsCompleted;
            _activity.Start();
            _watchdog.Start();
            if (Settings.Enabled) await BuildSurfacesAsync("startup");
            else _tray.Refresh();
            if (_holdHidden)
            {
                await warmup;
                _holdHidden = false;
                ApplyState();
            }

            if (!Settings.FirstRunShown && _cmd.SelfTestDir == null)
            {
                Settings.FirstRunShown = true;
                _store.Save();
                _tray.Balloon("SYNAPSE está ativo", "O wallpaper roda atrás dos ícones. Clique no ícone da bandeja para abrir as configurações.");
            }
            if (Process.GetProcessesByName("wallpaper64").Length + Process.GetProcessesByName("wallpaper32").Length > 0)
                Log.Warn("Wallpaper Engine is running: its wallpaper shares the same desktop layer.");
            if (_cmd.ShowSettings) OpenSettings();
            if (_cmd.SelfTestDir != null) _ = new SelfTest(this, _cmd).RunAsync();
        }
        catch (Exception ex)
        {
            Log.Error("startup failed", ex);
            if (_cmd.SelfTestDir == null)
                MessageBox.Show("O SYNAPSE não conseguiu iniciar:\n\n" + ex.Message + "\n\nDetalhes em: " + _paths.LogDir, "SYNAPSE", MessageBoxButtons.OK, MessageBoxIcon.Error);
            ExitCode = 3;
            Shutdown();
        }
    }

    /// <summary>At logon Explorer may not be ready yet: wait for the taskbar and the desktop window.</summary>
    private static async Task WaitForShellAsync()
    {
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed < TimeSpan.FromSeconds(120))
        {
            if (Native.Win32.FindWindow("Shell_TrayWnd", null) != 0 && Native.Win32.FindWindow("Progman", null) != 0) break;
            await Task.Delay(1000);
        }
        Log.Info($"autostart: shell ready after {sw.Elapsed.TotalSeconds:0.0} s");
        await Task.Delay(2500); // let the desktop settle (icons, wallpaper)
    }

    private async Task CreateEnvironmentAsync()
    {
        var options = new CoreWebView2EnvironmentOptions(BrowserArguments) { AreBrowserExtensionsEnabled = false };
        _env = await CoreWebView2Environment.CreateAsync(null, _paths.WebViewDataDir, options);
        _env.BrowserProcessExited += (_, e) => Log.Warn($"WebView2 browser process exited ({e.BrowserProcessExitKind})");
        _envBroken = false;
        Log.Info($"WebView2 runtime {_env.BrowserVersionString}, data {_paths.WebViewDataDir}");
    }

    public long WarmupMs { get; private set; } = -1;

    /// <summary>See <see cref="SettingsWindow"/> (warmup): done before any wallpaper is visible, so the
    /// one-time shader compilation stalls nothing the user can see.</summary>
    private async Task WarmUpSettingsPageAsync()
    {
        string marker = Path.Combine(_paths.WebViewDataDir, "synapse-warmup.txt");
        string version = _env!.BrowserVersionString;
        try { if (File.Exists(marker) && File.ReadAllText(marker).Trim() == version) return; } catch { }
        var sw = Stopwatch.StartNew();
        try
        {
            var w = new SettingsWindow(this, _content, _env, devTools: false, warmup: true);
            w.Show();
            await Task.WhenAny(w.WhenClosed, Task.Delay(20000));
            if (!w.IsDisposed) w.Close();
            File.WriteAllText(marker, version);
            WarmupMs = sw.ElapsedMilliseconds;
            Log.Info($"settings page pre-rendered (GPU shader cache warm-up) in {WarmupMs} ms: " + string.Join(", ", w.Timeline.Select(t => $"{t.step} {t.ms}")));
        }
        catch (Exception ex) { Log.Warn($"settings warm-up failed: {ex.Message}"); }
    }

    public void Shutdown()
    {
        if (_shuttingDown) return;
        _shuttingDown = true;
        var sw = Stopwatch.StartNew();
        Log.Info("shutting down");
        _watchdog.Stop();
        _rebuildTimer.Stop();
        _activity.Stop();
        try { _settingsWindow?.Close(); } catch { }
        _input.Dispose();
        _audio.Dispose();
        DisposeSurfaces(repaint: true);
        _tray.Dispose();
        _control.Dispose();
        _store.SaveNow();
        Log.Info($"shutdown complete in {sw.ElapsedMilliseconds} ms");
        ExitThread();
    }

    // ═════════════════════════════ surfaces ═════════════════════════════

    private List<MonitorInfo> SelectedMonitors()
    {
        var all = Monitors.GetAll();
        string sel = _cmd.Monitor ?? Settings.Monitor;
        if (sel.Equals("all", StringComparison.OrdinalIgnoreCase)) return all;
        if (sel.Equals("primary", StringComparison.OrdinalIgnoreCase)) return all.Where(m => m.Primary).Take(1).ToList();
        if (int.TryParse(sel, out int idx)) return all.Where(m => m.Index == idx).DefaultIfEmpty(all.First(m => m.Primary)).ToList();
        var match = all.FirstOrDefault(m => m.DeviceName.Equals(sel, StringComparison.OrdinalIgnoreCase));
        return match != null ? [match] : all.Where(m => m.Primary).Take(1).ToList();
    }

    private async Task BuildSurfacesAsync(string reason)
    {
        if (_shuttingDown || !Settings.Enabled) return;
        if (_building) { _rebuildQueued = true; return; }
        _building = true;
        try
        {
            Log.Info($"building surfaces ({reason})");
            DisposeSurfaces(repaint: false);
            if (_env == null || _envBroken) await CreateEnvironmentAsync();
            _target = DesktopHost.Locate();
            if (_target == null)
            {
                Log.Warn("desktop layer not found (Explorer not ready?) — retrying");
                ScheduleRebuild("desktop layer not found", 3000);
                return;
            }
            Log.Info($"desktop layer: {_target.Mode}, parent 0x{_target.Parent:X} [{Native.Win32.ClassName(_target.Parent)}]");
            bool force4K = Settings.RenderResolution == "4k";
            foreach (var m in SelectedMonitors())
            {
                var s = new WallpaperSurface(_env!, _content, m, _target, force4K, _cmd.DevTools);
                s.InitScript = () => BuildInitJson(s);
                s.Broken += OnSurfaceBroken;
                s.BecameReady += OnSurfaceReady;
                _surfaces.Add(s);
                try { await s.StartAsync(); }
                catch (Exception ex) { Log.Error($"surface on monitor {m.Index} failed to start", ex); }
                if (_shuttingDown) return;
            }
            Rebuilds++;
            ApplyState();
        }
        catch (Exception ex)
        {
            Log.Error("building surfaces failed", ex);
            _envBroken = true;
            ScheduleRebuild("build failed", 5000);
        }
        finally
        {
            _building = false;
            _tray.Refresh();
            _settingsWindow?.PushState();
            if (_rebuildQueued) { _rebuildQueued = false; ScheduleRebuild(_rebuildReason, 500); }
        }
    }

    private void DisposeSurfaces(bool repaint)
    {
        foreach (var s in _surfaces) s.Dispose();
        bool had = _surfaces.Count > 0;
        _surfaces.Clear();
        if (repaint && had) DesktopHost.RepaintDesktop(_target);
    }

    private void OnSurfaceReady(WallpaperSurface s)
    {
        s.ResetSentState(); // anything posted before the page listened is resent
        ApplyState();
        if (s.Renderer is { } r && (r.Contains("SwiftShader", StringComparison.OrdinalIgnoreCase) || r.Contains("Basic Render", StringComparison.OrdinalIgnoreCase)))
            _tray.Balloon("SYNAPSE sem aceleração de GPU", "O WebGL está rodando em software. Atualize o driver de vídeo.", ToolTipIcon.Warning);
        if (_surfaces.All(x => x.Ready)) SurfacesReady?.Invoke();
    }

    private void OnSurfaceBroken(WallpaperSurface s)
    {
        if (s.BrokenReason == "browser process exited") _envBroken = true;
        ScheduleRebuild("surface broken: " + s.BrokenReason, 1500);
    }

    public void ScheduleRebuild(string reason, int delayMs)
    {
        if (_shuttingDown) return;
        _rebuildHistory.Add(DateTime.UtcNow);
        _rebuildHistory.RemoveAll(t => t < DateTime.UtcNow.AddMinutes(-2));
        if (_rebuildHistory.Count > 8)
        {
            delayMs = Math.Max(delayMs, 30000); // back off when something keeps failing
            if (_rebuildHistory.Count == 9) _tray.Balloon("SYNAPSE", "O wallpaper está se recuperando de falhas repetidas. Veja o log nas configurações.", ToolTipIcon.Warning);
        }
        _rebuildReason = reason;
        _rebuildTimer.Stop();
        _rebuildTimer.Interval = Math.Max(100, delayMs);
        _rebuildTimer.Start();
    }

    private void ScheduleDisplayCheck()
    {
        var t = new System.Windows.Forms.Timer { Interval = 1200 };
        t.Tick += (_, _) =>
        {
            t.Dispose();
            if (_shuttingDown || !Settings.Enabled) return;
            var wanted = SelectedMonitors();
            bool sameSet = wanted.Count == _surfaces.Count && wanted.All(w => _surfaces.Any(s => s.Monitor.DeviceName == w.DeviceName));
            if (!sameSet || _target == null || !_target.StillValid()) { ScheduleRebuild("display configuration changed", 200); return; }
            foreach (var s in _surfaces)
            {
                var m = wanted.First(w => w.DeviceName == s.Monitor.DeviceName);
                if (m != s.Monitor) { Log.Info($"monitor {m.Index} changed: {m.Bounds} @{m.Dpi} dpi"); s.UpdateMonitor(m); }
            }
        };
        t.Start();
    }

    private void ScheduleRebuildCheckAfterResume()
    {
        var t = new System.Windows.Forms.Timer { Interval = 3000 };
        t.Tick += async (_, _) =>
        {
            t.Dispose();
            if (_shuttingDown || !Settings.Enabled) return;
            Watchdog();
            foreach (var s in _surfaces.ToList()) await s.CheckAliveAsync();
        };
        t.Start();
    }

    /// <summary>Every 2 s: are our windows still behind the icons of the current Explorer?</summary>
    private void Watchdog()
    {
        if (_shuttingDown || !Settings.Enabled || _building || _rebuildTimer.Enabled) return;
        _watchdogTicks++;
        if (_surfaces.Count == 0) { ScheduleRebuild("no wallpaper surface", 500); return; }
        if (_target == null || !_target.StillValid()) { ScheduleRebuild("desktop layer changed (Explorer restarted?)", 1500); return; }
        var current = _target;
        if (_watchdogTicks % 5 == 0)
        {
            var located = DesktopHost.Locate();
            if (located != null && located.Parent != _target.Parent) { current = located; _target = located; }
        }
        foreach (var s in _surfaces)
            if (!s.CheckAttachment(current)) { ScheduleRebuild("surface detached", 500); return; }
    }

    private WallpaperSurface? SurfaceAt(Point pt) =>
        _surfaces.FirstOrDefault(s => !s.Hidden && s.Ready && s.Monitor.Bounds.Contains(pt));

    // ═════════════════════════════ state ═════════════════════════════

    private sealed record Desired(Dictionary<string, JsonElement> Props, int Fps, bool Paused, bool Hidden, string Why);

    private Desired DesiredFor(WallpaperSurface s)
    {
        var st = Settings;
        var power = _activity.Power;
        bool policyActive = (power.SavingPower || TestSavingPower) && st.BatteryPolicy != "none";
        var why = new List<string>();
        bool globalDeep = false;
        if (TestDeepPause) { globalDeep = true; why.Add("teste de pausa profunda"); }
        if (_holdHidden) { globalDeep = true; why.Add("preparando (primeira execução)"); }
        if (_sessionLocked && st.PauseOnLock) { globalDeep = true; why.Add("sessão bloqueada"); }
        if (_displayOff) { globalDeep = true; why.Add("tela desligada"); }
        if (_suspended) { globalDeep = true; why.Add("suspensão"); }
        if (policyActive && st.BatteryPolicy == "pause") { globalDeep = true; why.Add("bateria"); }
        var cover = _activity.CoverFor(s.Monitor);
        bool hidden = globalDeep;
        if (cover == Cover.Fullscreen && st.PauseOnFullscreen) { hidden = true; why.Add("app em tela cheia"); }
        bool paused = hidden || ManualPause;
        if (ManualPause) why.Add("pausa manual");
        if (cover == Cover.Maximized && st.PauseOnMaximized) { paused = true; why.Add("janela maximizada"); }

        int fps = st.FpsLimit;
        if (st.BackgroundFps > 0 && !_activity.DesktopFocused) { fps = Math.Min(fps, st.BackgroundFps); why.Add($"segundo plano ({st.BackgroundFps} fps)"); }
        bool saver = policyActive && st.BatteryPolicy == "saver";
        var props = new Dictionary<string, JsonElement>(st.Props);
        bool championship = st.Preset == "championship" || (props.TryGetValue("visualmode", out var vm) && vm.GetString() == "championship");
        // World Championship never has its internal resolution reduced. The web build's power saving scales
        // the internal resolution to 75 % on every preset, so on World Championship the user's own
        // "Economia de energia" toggle becomes a 30 fps cap only — the same rule as the battery policy below.
        if (championship && props.TryGetValue("powersaving", out var ps) && ps.ValueKind == JsonValueKind.True)
        {
            props["powersaving"] = JsonSerializer.SerializeToElement(false);
            fps = Math.Min(fps, 30);
            why.Add("economia de energia (WORLD CHAMPIONSHIP: só FPS)");
        }
        if (saver)
        {
            fps = Math.Min(fps, 30);
            if (!championship) props["powersaving"] = JsonSerializer.SerializeToElement(true);
            why.Add(power.OnBattery ? "bateria (economia)" : "economia de energia do Windows");
        }
        return new Desired(props, fps, paused, hidden, string.Join(", ", why));
    }

    private string BuildInitJson(WallpaperSurface s)
    {
        var d = DesiredFor(s);
        var props = d.Props.ToDictionary(kv => kv.Key, kv => new { value = kv.Value });
        return JsonSerializer.Serialize(new { props, fps = d.Fps, paused = d.Paused });
    }

    public void ApplyState()
    {
        if (_shuttingDown) return;
        foreach (var s in _surfaces)
        {
            var d = DesiredFor(s);
            s.SetHidden(d.Hidden, suspend: !_holdHidden);
            s.SetPaused(d.Paused);
            s.SetFps(d.Fps);
            s.SetProps(d.Props);
            string state = (d.Hidden ? "deep pause" : d.Paused ? "paused" : "running") + $" @{d.Fps} fps" + (d.Why.Length > 0 ? " — " + d.Why : "");
            if (state != s.StateLogged) { Log.Info($"[{s.Monitor.Index}] {state}"); s.StateLogged = state; }
            s.StateReason = d.Why;
        }
        bool anyRunning = _surfaces.Any(s => !s.Hidden && !s.Paused);
        _input.SetCursorTracking(anyRunning);
        _input.SetClickTracking(anyRunning && Settings.PropBool("interactivity"));
        if (anyRunning && Settings.PropBool("audioreactivity")) _audio.Start();
        else if (_audio.Running) _audio.Stop();
        _tray.Refresh();
    }

    private void OnSpectrum(float[] v)
    {
        var sb = new StringBuilder("{\"t\":\"audio\",\"v\":[", 1100);
        for (int i = 0; i < v.Length; i++)
        {
            if (i > 0) sb.Append(',');
            sb.Append(v[i].ToString("0.###", CultureInfo.InvariantCulture));
        }
        sb.Append("]}");
        string json = sb.ToString();
        _ui.Post(_ =>
        {
            foreach (var s in _surfaces) if (!s.Hidden && !s.Paused && s.Ready) s.PostRaw(json);
        }, null);
    }

    // ═════════════════════════════ actions (tray + settings) ═════════════════════════════

    private void OnCommand(IpcCommand cmd)
    {
        Log.Info($"command from another instance: {cmd}");
        switch (cmd)
        {
            case IpcCommand.ShowSettings: OpenSettings(); break;
            case IpcCommand.Exit: Shutdown(); break;
            case IpcCommand.Reload: RestartWallpaper("command"); break;
            case IpcCommand.TogglePause: SetManualPause(!ManualPause); break;
        }
    }

    public void OpenSettings()
    {
        if (_shuttingDown || _env == null) return;
        if (_settingsWindow is { IsDisposed: false }) { _settingsWindow.BringToFrontSafe(); return; }
        _settingsWindow = new SettingsWindow(this, _content, _env, _cmd.DevTools);
        _settingsWindow.FormClosed += (_, _) => _settingsWindow = null;
        _settingsWindow.Show();
        _settingsWindow.Activate();
    }

    public void SetEnabled(bool on)
    {
        Settings.Enabled = on;
        _store.Save();
        if (on) ScheduleRebuild("enabled", 50);
        else { DisposeSurfaces(repaint: true); ApplyState(); }
        AfterChange();
    }

    public void SetManualPause(bool paused)
    {
        ManualPause = paused;
        ApplyState();
        AfterChange();
    }

    public void RestartWallpaper(string why) => ScheduleRebuild("restart requested (" + why + ")", 50);

    public void SetMonitor(string monitor)
    {
        Settings.Monitor = monitor;
        _store.Save();
        ScheduleRebuild("monitor selection", 50);
        AfterChange();
    }

    public void SetFpsLimit(int fps)
    {
        if (!AppSettings.FpsChoices.Contains(fps)) return;
        Settings.FpsLimit = fps;
        _store.Save();
        ApplyState();
        AfterChange();
    }

    public void SetProp(string key, object value)
    {
        var el = value is JsonElement je ? je : JsonSerializer.SerializeToElement(value);
        var valid = _schema.Validate(key, el);
        if (valid == null) { Log.Warn($"rejected value for {key}: {el}"); return; }
        Settings.Props[key] = valid.Value;
        _store.Save();
        ApplyState();
        AfterChange();
    }

    public void SetAutoStart(bool on)
    {
        try { AutoStart.Set(on); }
        catch (Exception ex) { Log.Error("autostart change failed", ex); _tray.Balloon("SYNAPSE", "Não foi possível alterar a inicialização automática: " + ex.Message, ToolTipIcon.Error); }
        AfterChange();
    }

    private void SetAppOption(string key, JsonElement v)
    {
        var s = Settings;
        bool rebuild = false;
        switch (key)
        {
            case "enabled": SetEnabled(v.GetBoolean()); return;
            case "paused": SetManualPause(v.GetBoolean()); return;
            case "monitor": SetMonitor(v.GetString() ?? "all"); return;
            case "fpsLimit": SetFpsLimit(v.GetInt32()); return;
            case "autoStart": SetAutoStart(v.GetBoolean()); return;
            case "renderResolution":
                string r = v.GetString() ?? "native";
                if (r is not ("native" or "4k") || r == s.RenderResolution) return;
                s.RenderResolution = r;
                rebuild = true;
                break;
            case "pauseOnFullscreen": s.PauseOnFullscreen = v.GetBoolean(); break;
            case "pauseOnMaximized": s.PauseOnMaximized = v.GetBoolean(); break;
            case "pauseOnLock": s.PauseOnLock = v.GetBoolean(); break;
            case "batteryPolicy":
                string b = v.GetString() ?? "saver";
                if (b is "none" or "saver" or "pause") s.BatteryPolicy = b;
                break;
            case "backgroundFps":
                int bf = v.GetInt32();
                if (AppSettings.BackgroundFpsChoices.Contains(bf)) s.BackgroundFps = bf;
                break;
            default: return;
        }
        _store.Save();
        if (rebuild) ScheduleRebuild("render resolution", 50);
        else ApplyState();
        AfterChange();
    }

    private void AfterChange()
    {
        _tray.Refresh();
        _settingsWindow?.PushState();
    }

    public void HandleSettingsMessage(JsonElement m)
    {
        switch (m.GetProperty("t").GetString())
        {
            case "prop": SetProp(m.GetProperty("key").GetString()!, m.GetProperty("value").Clone()); break;
            case "app": SetAppOption(m.GetProperty("key").GetString()!, m.GetProperty("value").Clone()); break;
            case "action":
                switch (m.GetProperty("name").GetString())
                {
                    case "restart": RestartWallpaper("settings"); break;
                    case "reset":
                        _store.ResetToDefaults();
                        ScheduleRebuild("defaults restored", 50);
                        AfterChange();
                        break;
                    case "openLogs": Process.Start(new ProcessStartInfo(_paths.LogDir) { UseShellExecute = true }); break;
                    case "openSettingsFolder": Process.Start(new ProcessStartInfo(_paths.SettingsDir) { UseShellExecute = true }); break;
                    case "resonance":
                    case "cascade":
                    case "reconstruction":
                        string ev = m.GetProperty("name").GetString()!;
                        foreach (var s in _surfaces) s.PostRaw($"{{\"t\":\"trigger\",\"v\":\"{ev}\"}}");
                        break;
                    case "exit": Shutdown(); break;
                }
                break;
        }
    }

    public string BuildStateJson()
    {
        var s = Settings;
        var monitors = Monitors.GetAll().Select(m => new { id = m.DeviceName, label = m.Label, primary = m.Primary, w = m.Bounds.Width, h = m.Bounds.Height, dpi = m.Dpi });
        var state = new
        {
            t = "state",
            schema = JsonDocument.Parse(_schema.RawJson).RootElement,
            props = s.Props,
            app = new
            {
                enabled = s.Enabled,
                paused = ManualPause,
                monitor = s.Monitor,
                fpsLimit = s.FpsLimit,
                renderResolution = s.RenderResolution,
                pauseOnFullscreen = s.PauseOnFullscreen,
                pauseOnMaximized = s.PauseOnMaximized,
                pauseOnLock = s.PauseOnLock,
                batteryPolicy = s.BatteryPolicy,
                backgroundFps = s.BackgroundFps,
                autoStart = AutoStart.IsEnabled,
                autoStartDisabledInTaskManager = AutoStart.RegisteredCommand() != null && AutoStart.DisabledInTaskManager(),
            },
            monitors,
            info = new
            {
                version = Application.ProductVersion.Split('+')[0],
                webview2 = _env?.BrowserVersionString,
                gpu = _surfaces.FirstOrDefault(x => x.Renderer != null)?.Renderer,
                attachMode = _target?.Mode.ToString(),
                settingsFile = _paths.SettingsFile,
                logDir = _paths.LogDir,
                exePath = AutoStart.ExePath,
                weRunning = Process.GetProcessesByName("wallpaper64").Length + Process.GetProcessesByName("wallpaper32").Length > 0,
            },
        };
        return JsonSerializer.Serialize(state);
    }

    public async Task<string> BuildStatusJsonAsync()
    {
        var list = new List<object>();
        foreach (var s in _surfaces)
        {
            var st = await s.StatsAsync();
            list.Add(new
            {
                monitor = s.Monitor.Index,
                label = s.Monitor.Label,
                ready = s.Ready,
                hidden = s.Hidden,
                paused = s.Paused,
                fpsLimit = s.Fps,
                reason = s.StateReason,
                stats = st,
            });
        }
        var p = _activity.Power;
        return JsonSerializer.Serialize(new
        {
            t = "status",
            enabled = Settings.Enabled,
            surfaces = list,
            power = new { battery = p.OnBattery, saver = p.EnergySaver, percent = p.BatteryPercent },
            audio = _audio.Running ? _audio.Status : "desligado",
            desktopFocused = _activity.DesktopFocused,
        });
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !_shuttingDown) Shutdown();
        base.Dispose(disposing);
    }
}
