using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Synapse.Desktop.Core;
using Synapse.Desktop.Desktop;
using static Synapse.Desktop.Native.Win32;

namespace Synapse.Desktop.Wallpaper;

/// <summary>Child window behind the desktop icons that hosts one WebView2 controller.</summary>
internal sealed class HostWindow : NativeWindow
{
    private static readonly Color Background = Color.FromArgb(0, 10, 40);
    public event Action? DestroyedExternally;
    public bool Closing { get; set; }

    public HostWindow(nint parent, Rectangle clientRect)
    {
        CreateHandle(new CreateParams
        {
            Caption = "SYNAPSE Wallpaper",
            Style = WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
            ExStyle = WS_EX_NOACTIVATE,
            Parent = parent,
            X = clientRect.X,
            Y = clientRect.Y,
            Width = clientRect.Width,
            Height = clientRect.Height,
        });
    }

    protected override void WndProc(ref Message m)
    {
        switch (m.Msg)
        {
            case WM_ERASEBKGND:
                try { using var g = Graphics.FromHdc(m.WParam); g.Clear(Background); } catch { }
                m.Result = 1;
                return;
            case WM_MOUSEACTIVATE:
                m.Result = MA_NOACTIVATE;
                return;
            case WM_NCDESTROY:
                base.WndProc(ref m);
                if (!Closing) DestroyedExternally?.Invoke();
                return;
        }
        base.WndProc(ref m);
    }
}

/// <summary>
/// One wallpaper instance on one monitor: host window + WebView2 running the unmodified web build.
/// The host talks to the page only through the Wallpaper Engine web API (applyUserProperties,
/// applyGeneralProperties, setPaused, audio listener), emulated by Web/host-bridge.js.
/// All members must be used on the UI thread.
/// </summary>
internal sealed class WallpaperSurface : IDisposable
{
    private readonly CoreWebView2Environment _env;
    private readonly WebContent _content;
    private readonly bool _devTools;
    private HostWindow? _window;
    private CoreWebView2Controller? _controller;
    private string? _initScriptId;
    private readonly Dictionary<string, string> _sentProps = new();
    private int? _sentFps;
    private bool? _sentPaused;
    private bool _hidden;
    private System.Windows.Forms.Timer? _suspendTimer;
    private readonly List<DateTime> _renderFailures = new();
    private bool _disposed;

    public MonitorInfo Monitor { get; private set; }
    public DesktopTarget Target { get; private set; }
    public bool Force4K { get; private set; }
    public bool Ready { get; private set; }
    public bool IsBroken { get; private set; }
    public string? BrokenReason { get; private set; }
    public string? Renderer { get; private set; }
    public string? Vendor { get; private set; }
    public bool Hidden => _hidden;
    public bool Paused => _sentPaused == true;
    public int Fps => _sentFps ?? 0;
    public int ConsoleErrors { get; private set; }
    public List<string> ConsoleLog { get; } = new();
    public nint Hwnd => _window?.Handle ?? 0;
    public CoreWebView2? Web => _controller?.CoreWebView2;
    public CoreWebView2Controller? Controller => _controller;
    public Func<string>? InitScript { get; set; }
    /// <summary>Human-readable reason for the current paused/limited state (settings UI).</summary>
    /// <summary>WebView2 profile shared by every page of the app (wallpapers and settings).</summary>
    public const string ProfileName = "synapse";
    public string StateReason { get; set; } = "";
    internal string? StateLogged { get; set; }

    public event Action<WallpaperSurface>? BecameReady;
    public event Action<WallpaperSurface>? Broken;

    public WallpaperSurface(CoreWebView2Environment env, WebContent content, MonitorInfo monitor, DesktopTarget target, bool force4K, bool devTools)
    {
        _env = env;
        _content = content;
        Monitor = monitor;
        Target = target;
        Force4K = force4K;
        _devTools = devTools;
    }

    /// <summary>Render size passed to the page: native, or 3840 px on the long side (supersampled).</summary>
    public (int w, int h)? ForcedSize()
    {
        if (!Force4K) return null;
        int w = Monitor.Bounds.Width, h = Monitor.Bounds.Height;
        double k = 3840.0 / Math.Max(w, h);
        if (k <= 1.0) return null;
        return ((int)Math.Round(w * k / 2) * 2, (int)Math.Round(h * k / 2) * 2);
    }

    private string Url()
    {
        var size = ForcedSize();
        return size is { } s ? $"{WebContent.WallpaperUrl}?size={s.w}x{s.h}" : WebContent.WallpaperUrl;
    }

    public async Task StartAsync()
    {
        var client = DesktopHost.ToParentClient(Target, Monitor.Bounds);
        _window = new HostWindow(Target.Parent, client);
        _window.DestroyedExternally += () => MarkBroken("host window destroyed (Explorer restarted?)");
        DesktopHost.Place(_window.Handle, Target, Monitor.Bounds);

        var options = _env.CreateCoreWebView2ControllerOptions();
        options.ProfileName = ProfileName;
        _controller = await _env.CreateCoreWebView2ControllerAsync(_window.Handle, options);
        if (_disposed) { _controller.Close(); return; }

        _controller.BoundsMode = CoreWebView2BoundsMode.UseRawPixels;
        _controller.ShouldDetectMonitorScaleChanges = false;
        _controller.RasterizationScale = Monitor.Scale;
        _controller.Bounds = new Rectangle(0, 0, Monitor.Bounds.Width, Monitor.Bounds.Height);
        _controller.DefaultBackgroundColor = Color.FromArgb(255, 0, 10, 40);
        _controller.AllowExternalDrop = false;
        _controller.IsVisible = true;

        var web = _controller.CoreWebView2;
        ConfigureSettings(web.Settings, _devTools);
        WebContent.Register(web);
        web.WebResourceRequested += (_, e) => _content.Handle(_env, e);
        web.NavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith(WebContent.Origin + "/wallpaper/", StringComparison.Ordinal))
            {
                e.Cancel = true;
                Log.Warn($"[{Monitor.Index}] navigation blocked: {e.Uri}");
            }
        };
        web.NewWindowRequested += (_, e) => e.Handled = true;
        web.NavigationCompleted += (_, e) =>
        {
            if (!e.IsSuccess) Log.Warn($"[{Monitor.Index}] navigation failed: {e.WebErrorStatus}");
        };
        web.ProcessFailed += OnProcessFailed;
        web.WebMessageReceived += OnWebMessage;
        await web.AddScriptToExecuteOnDocumentCreatedAsync(_content.Text("/host-bridge.js"));
        await CaptureConsoleAsync(web);
        await RefreshInitScriptAsync();
        web.Navigate(Url());
        Log.Info($"[{Monitor.Index}] surface started {Monitor.Bounds.Width}×{Monitor.Bounds.Height} @{Monitor.Scale:0.##}x, {Url()}");
    }

    public static void ConfigureSettings(CoreWebView2Settings s, bool devTools)
    {
        s.AreDefaultContextMenusEnabled = false;
        s.AreDevToolsEnabled = devTools;
        s.IsStatusBarEnabled = false;
        s.IsZoomControlEnabled = false;
        s.AreBrowserAcceleratorKeysEnabled = devTools;
        s.IsBuiltInErrorPageEnabled = false;
        s.IsPinchZoomEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.AreDefaultScriptDialogsEnabled = false;
        s.AreHostObjectsAllowed = false;
        s.IsWebMessageEnabled = true;
        try { s.IsReputationCheckingRequired = false; } catch { /* older runtime */ }
    }

    private async Task CaptureConsoleAsync(CoreWebView2 web)
    {
        try
        {
            await web.CallDevToolsProtocolMethodAsync("Runtime.enable", "{}");
            web.GetDevToolsProtocolEventReceiver("Runtime.consoleAPICalled").DevToolsProtocolEventReceived += (_, e) =>
            {
                using var d = JsonDocument.Parse(e.ParameterObjectAsJson);
                string type = d.RootElement.GetProperty("type").GetString() ?? "";
                if (type is not ("error" or "warning" or "assert")) return;
                string text = string.Join(" ", d.RootElement.GetProperty("args").EnumerateArray()
                    .Select(a => a.TryGetProperty("value", out var v) ? v.ToString() : a.TryGetProperty("description", out var ds) ? ds.GetString() : ""));
                RecordConsole($"console.{type}: {text}");
            };
            web.GetDevToolsProtocolEventReceiver("Runtime.exceptionThrown").DevToolsProtocolEventReceived += (_, e) =>
            {
                using var d = JsonDocument.Parse(e.ParameterObjectAsJson);
                var det = d.RootElement.GetProperty("exceptionDetails");
                string text = det.TryGetProperty("exception", out var ex) && ex.TryGetProperty("description", out var ds) ? ds.GetString() ?? "" : det.GetProperty("text").GetString() ?? "";
                RecordConsole("exception: " + text);
            };
        }
        catch (Exception ex) { Log.Warn($"console capture unavailable: {ex.Message}"); }
    }

    private void RecordConsole(string line)
    {
        ConsoleErrors++;
        if (ConsoleLog.Count < 50) ConsoleLog.Add(line);
        Log.Warn($"[{Monitor.Index}] {line}");
    }

    /// <summary>Initial properties are handed to the page before its script runs (no double world build).</summary>
    private async Task RefreshInitScriptAsync()
    {
        var web = Web;
        if (web == null || InitScript == null) return;
        if (_initScriptId != null) web.RemoveScriptToExecuteOnDocumentCreated(_initScriptId);
        string init = InitScript();
        _initScriptId = await web.AddScriptToExecuteOnDocumentCreatedAsync($"window.__SYNAPSE_INIT__ = {init};");
        // what the page will receive at load counts as sent
        _sentProps.Clear();
        using var d = JsonDocument.Parse(init);
        if (d.RootElement.TryGetProperty("props", out var props))
            foreach (var p in props.EnumerateObject()) _sentProps[p.Name] = p.Value.GetProperty("value").GetRawText();
        if (d.RootElement.TryGetProperty("fps", out var f)) _sentFps = f.GetInt32();
        if (d.RootElement.TryGetProperty("paused", out var pz)) _sentPaused = pz.GetBoolean();
    }

    public async Task ReloadAsync()
    {
        if (Web == null) return;
        Ready = false;
        await RefreshInitScriptAsync();
        Web.Navigate(Url());
        Log.Info($"[{Monitor.Index}] reload");
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(WebContent.Origin + "/", StringComparison.Ordinal)) return;
        try
        {
            using var d = JsonDocument.Parse(e.WebMessageAsJson);
            var root = d.RootElement;
            switch (root.GetProperty("t").GetString())
            {
                case "ready":
                    Ready = true;
                    Renderer = root.TryGetProperty("renderer", out var r) ? r.GetString() : null;
                    Vendor = root.TryGetProperty("vendor", out var v) ? v.GetString() : null;
                    Log.Info($"[{Monitor.Index}] wallpaper ready — WebGL: {Renderer} ({Vendor}), page {root.GetProperty("w")}×{root.GetProperty("h")} css @ dpr {root.GetProperty("dpr")}");
                    BecameReady?.Invoke(this);
                    break;
                case "error":
                    RecordConsole("page error: " + root.GetProperty("msg").GetString());
                    break;
            }
        }
        catch (Exception ex) { Log.Warn($"bad web message: {ex.Message}"); }
    }

    private void OnProcessFailed(object? sender, CoreWebView2ProcessFailedEventArgs e)
    {
        Log.Warn($"[{Monitor.Index}] WebView2 process failed: {e.ProcessFailedKind} ({e.Reason}, exit {e.ExitCode})");
        switch (e.ProcessFailedKind)
        {
            case CoreWebView2ProcessFailedKind.BrowserProcessExited:
                MarkBroken("browser process exited");
                break;
            case CoreWebView2ProcessFailedKind.RenderProcessExited:
            case CoreWebView2ProcessFailedKind.RenderProcessUnresponsive:
            case CoreWebView2ProcessFailedKind.FrameRenderProcessExited:
                _renderFailures.Add(DateTime.UtcNow);
                _renderFailures.RemoveAll(t => t < DateTime.UtcNow.AddMinutes(-2));
                if (_renderFailures.Count > 3) MarkBroken("renderer keeps failing");
                else _ = ReloadAsync();
                break;
            case CoreWebView2ProcessFailedKind.GpuProcessExited:
                // Chromium restarts the GPU process; the page restores its WebGL context itself.
                // Verify a few seconds later that frames are flowing again, else reload.
                _ = VerifyAliveLaterAsync();
                break;
        }
    }

    private async Task VerifyAliveLaterAsync()
    {
        await Task.Delay(4000);
        await CheckAliveAsync();
    }

    /// <summary>Reloads the page when it should be animating but its clock stopped (e.g. after sleep or a GPU reset).</summary>
    public async Task CheckAliveAsync()
    {
        if (_disposed || Web == null || !Ready) return;
        var a = await StatsAsync();
        await Task.Delay(1500);
        var b = await StatsAsync();
        double na = a?.GetProperty("now").GetDouble() ?? -1, nb = b?.GetProperty("now").GetDouble() ?? -1;
        if (!_hidden && _sentPaused != true && (nb <= na || nb < 0))
        {
            Log.Warn($"[{Monitor.Index}] wallpaper clock stopped → reload");
            await ReloadAsync();
        }
    }

    private void MarkBroken(string reason)
    {
        if (IsBroken || _disposed) return;
        IsBroken = true;
        BrokenReason = reason;
        Log.Warn($"[{Monitor.Index}] surface broken: {reason}");
        Broken?.Invoke(this);
    }

    // ───────────────────────── host → page ─────────────────────────

    private void Post(string json)
    {
        try { Web?.PostWebMessageAsJson(json); } catch (Exception ex) { Log.Warn($"post failed: {ex.Message}"); }
    }

    /// <summary>Sends only the properties whose value changed (same shape as Wallpaper Engine).</summary>
    public void SetProps(IReadOnlyDictionary<string, JsonElement> props)
    {
        var changed = new Dictionary<string, object>();
        foreach (var (k, v) in props)
        {
            string raw = v.GetRawText();
            if (_sentProps.TryGetValue(k, out var old) && old == raw) continue;
            _sentProps[k] = raw;
            changed[k] = new { value = v };
        }
        if (changed.Count == 0) return;
        Post(JsonSerializer.Serialize(new { t = "props", v = changed }));
    }

    public void SetFps(int fps)
    {
        if (_sentFps == fps) return;
        _sentFps = fps;
        Post($"{{\"t\":\"fps\",\"v\":{fps}}}");
    }

    public void SetPaused(bool paused)
    {
        if (_sentPaused == paused) return;
        _sentPaused = paused;
        Post($"{{\"t\":\"pause\",\"v\":{(paused ? "true" : "false")}}}");
    }

    /// <summary>Deep pause: page hidden (no frames, no compositing) and renderer suspended after a few seconds.</summary>
    /// <param name="suspend">false: only stop drawing (the page keeps loading/booting), no renderer suspension.</param>
    public void SetHidden(bool hidden, bool suspend = true)
    {
        if (_controller == null || _hidden == hidden) return;
        _hidden = hidden;
        _suspendTimer?.Dispose();
        _suspendTimer = null;
        var web = Web;
        if (hidden && !suspend)
        {
            _controller.IsVisible = false;
        }
        else if (hidden)
        {
            _controller.IsVisible = false;
            TrySetMemoryLevel(web, CoreWebView2MemoryUsageTargetLevel.Low);
            _suspendTimer = new System.Windows.Forms.Timer { Interval = 3000 };
            _suspendTimer.Tick += async (_, _) =>
            {
                _suspendTimer?.Dispose();
                _suspendTimer = null;
                if (!_hidden || Web == null) return;
                try
                {
                    bool ok = await Web.TrySuspendAsync();
                    Log.Info($"[{Monitor.Index}] renderer suspended: {ok}");
                }
                catch (Exception ex) { Log.Warn($"suspend failed: {ex.Message}"); }
            };
            _suspendTimer.Start();
        }
        else
        {
            TrySetMemoryLevel(web, CoreWebView2MemoryUsageTargetLevel.Normal);
            _controller.IsVisible = true; // resumes a suspended renderer
        }
        Log.Info($"[{Monitor.Index}] {(hidden ? "hidden (deep pause)" : "visible")}");
    }

    private static void TrySetMemoryLevel(CoreWebView2? web, CoreWebView2MemoryUsageTargetLevel level)
    {
        try { if (web != null) web.MemoryUsageTargetLevel = level; } catch { }
    }

    public void PostRaw(string json) => Post(json);

    /// <summary>Forget what was sent so the next ApplyState resends everything (page just (re)loaded).</summary>
    public void ResetSentState()
    {
        _sentProps.Clear();
        _sentFps = null;
        _sentPaused = null;
    }

    public void Pointer(string kind, int screenX, int screenY)
    {
        double x = (screenX - Monitor.Bounds.X) / Monitor.Scale, y = (screenY - Monitor.Bounds.Y) / Monitor.Scale;
        Post($"{{\"t\":\"{kind}\",\"x\":{x.ToString("0.#", System.Globalization.CultureInfo.InvariantCulture)},\"y\":{y.ToString("0.#", System.Globalization.CultureInfo.InvariantCulture)}}}");
    }

    public async Task<JsonElement?> StatsAsync()
    {
        if (Web == null || !Ready) return null;
        try
        {
            string r = await Web.ExecuteScriptAsync("window.__synapse ? JSON.stringify(window.__synapse.stats()) : null");
            if (r == "null") return null;
            string json = JsonSerializer.Deserialize<string>(r)!;
            return JsonDocument.Parse(json).RootElement.Clone();
        }
        catch { return null; }
    }

    public async Task<string> EvalAsync(string script)
    {
        if (Web == null) return "null";
        try { return await Web.ExecuteScriptAsync(script); } catch (Exception ex) { return JsonSerializer.Serialize(ex.Message); }
    }

    public async Task<bool> CaptureAsync(string file)
    {
        if (Web == null) return false;
        try
        {
            await using var fs = File.Create(file);
            await Web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
            return true;
        }
        catch (Exception ex) { Log.Warn($"capture failed: {ex.Message}"); return false; }
    }

    /// <summary>Keeps the window parented and sized; returns false when the surface must be rebuilt.</summary>
    public bool CheckAttachment(DesktopTarget current)
    {
        if (_window == null || IsBroken) return false;
        if (!IsWindow(_window.Handle)) { MarkBroken("window lost"); return false; }
        if (current.Parent != Target.Parent || GetParent(_window.Handle) != current.Parent)
        {
            Log.Warn($"[{Monitor.Index}] desktop target changed ({Target.Mode} → {current.Mode}), re-parenting");
            Target = current;
            if (!DesktopHost.Reparent(_window.Handle, current, Monitor.Bounds)) { MarkBroken("re-parent failed"); return false; }
        }
        return true;
    }

    public void UpdateMonitor(MonitorInfo m)
    {
        bool sizeChanged = m.Bounds.Size != Monitor.Bounds.Size;
        bool reload = Force4K && sizeChanged;
        Monitor = m;
        if (_window != null) DesktopHost.Place(_window.Handle, Target, m.Bounds);
        if (_controller != null)
        {
            _controller.RasterizationScale = m.Scale;
            _controller.Bounds = new Rectangle(0, 0, m.Bounds.Width, m.Bounds.Height);
        }
        if (reload) _ = ReloadAsync();
    }

    public Dictionary<string, object?> Describe()
    {
        var d = _window != null ? DesktopHost.Describe(_window.Handle, Target) : new Dictionary<string, object?>();
        d["monitor"] = Monitor.Label;
        d["monitorBounds"] = new[] { Monitor.Bounds.X, Monitor.Bounds.Y, Monitor.Bounds.Width, Monitor.Bounds.Height };
        d["dpiScale"] = Monitor.Scale;
        d["controllerBounds"] = _controller != null ? new[] { _controller.Bounds.Width, _controller.Bounds.Height } : null;
        d["rasterizationScale"] = _controller?.RasterizationScale;
        d["forcedRenderSize"] = ForcedSize() is { } s ? $"{s.w}x{s.h}" : "native";
        return d;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _suspendTimer?.Dispose();
        if (_window != null) _window.Closing = true;
        try { _controller?.Close(); } catch (Exception ex) { Log.Warn($"controller close: {ex.Message}"); }
        _controller = null;
        try { if (_window != null && IsWindow(_window.Handle)) _window.DestroyHandle(); } catch { }
        _window = null;
    }
}
