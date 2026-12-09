using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Synapse.Desktop.Core;
using Synapse.Desktop.Wallpaper;

namespace Synapse.Desktop.UI;

/// <summary>Settings window: the UI is the embedded page web/settings/index.html, talking to the
/// app through WebView2 messages. It exists only while open (its renderer is released on close).</summary>
internal sealed class SettingsWindow : Form
{
    private readonly SynapseApplication _app;
    private readonly WebContent _content;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(2, 10, 40) };
    private readonly System.Windows.Forms.Timer _statusTimer = new() { Interval = 1000 };
    private bool _pageReady;
    /// <summary>Milestones of the opening (ms since construction), for diagnostics and the self-test.</summary>
    public readonly List<(string step, long ms)> Timeline = new();
    private readonly System.Diagnostics.Stopwatch _sinceCreated = System.Diagnostics.Stopwatch.StartNew();
    private void Mark(string step) => Timeline.Add((step, _sinceCreated.ElapsedMilliseconds));

    private readonly bool _warmup;
    private readonly TaskCompletionSource _closed = new(TaskCreationOptions.RunContinuationsAsynchronously);
    /// <summary>Completes when the window has closed (used by the warm-up).</summary>
    public Task WhenClosed => _closed.Task;

    /// <param name="warmup">Pre-render the page once in an off-screen, non-activating window and close:
    /// the first paint compiles the GPU shaders of the page (~1.4 s with a cold cache) in the WebView2 GPU
    /// process shared with the wallpaper, which would freeze the wallpaper the first time the user opens
    /// the settings. Done once per WebView2 runtime version, before the wallpaper is shown.</param>
    public SettingsWindow(SynapseApplication app, WebContent content, CoreWebView2Environment env, bool devTools, bool warmup = false)
    {
        _warmup = warmup;
        _app = app;
        _content = content;
        Text = "SYNAPSE — Configurações";
        Icon = TrayController.LoadIcon(new Size(32, 32));
        BackColor = Color.FromArgb(2, 10, 40);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.None;
        float k = DeviceDpi / 96f;
        var work = Screen.FromPoint(Cursor.Position).WorkingArea;
        Size = new Size(Math.Min((int)(1120 * k), work.Width - 40), Math.Min((int)(780 * k), work.Height - 40));
        MinimumSize = new Size((int)(860 * k), (int)(600 * k));
        if (warmup)
        {
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            var vs = SystemInformation.VirtualScreen;
            Location = new Point(vs.Left - Size.Width - 400, vs.Top);
        }
        Controls.Add(_web);
        _statusTimer.Tick += async (_, _) => { if (_pageReady && Visible) await PushStatusAsync(); };
        HandleCreated += (_, _) => Native.Win32.UseDarkTitleBar(Handle);
        Shown += (_, _) => Mark("shown");
        Load += async (_, _) => { Mark("load"); await InitAsync(env, devTools); };
        FormClosed += (_, _) => { _statusTimer.Dispose(); _web.Dispose(); _closed.TrySetResult(); };
    }

    private async Task InitAsync(CoreWebView2Environment env, bool devTools)
    {
        try
        {
            var opts = env.CreateCoreWebView2ControllerOptions();
            opts.ProfileName = WallpaperSurface.ProfileName; // same profile as the wallpaper: creating a second one stalls the shared browser process (~1 s of wallpaper hitches)
            await _web.EnsureCoreWebView2Async(env, opts);
            Mark("controller ready");
            var core = _web.CoreWebView2;
            core.NavigationCompleted += (_, _) => Mark("navigation completed");
            WallpaperSurface.ConfigureSettings(core.Settings, devTools);
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            WebContent.Register(core);
            core.WebResourceRequested += (_, e) => _content.Handle(env, e);
            core.NavigationStarting += (_, e) =>
            {
                if (!e.Uri.StartsWith(WebContent.Origin + "/settings/", StringComparison.Ordinal)) e.Cancel = true;
            };
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.WebMessageReceived += OnMessage;
            core.ProcessFailed += (_, e) =>
            {
                Log.Warn($"settings WebView2 process failed: {e.ProcessFailedKind}");
                if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) core.Reload();
            };
            core.Navigate(WebContent.SettingsUrl);
            Mark("navigate");
        }
        catch (Exception ex)
        {
            Log.Error("settings window failed", ex);
            MessageBox.Show(this, "Não foi possível abrir as configurações:\n" + ex.Message, "SYNAPSE", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(WebContent.Origin + "/settings/", StringComparison.Ordinal)) return;
        try
        {
            using var d = System.Text.Json.JsonDocument.Parse(e.WebMessageAsJson);
            var m = d.RootElement;
            string t = m.GetProperty("t").GetString() ?? "";
            if (t == "hello")
            {
                Mark("hello");
                _pageReady = true;
                PushState();
                _ = PushStatusAsync();
                _statusTimer.Start();
                if (_warmup) _ = WarmupSectionsAsync();
                return;
            }
            if (t == "close") { Close(); return; }
            _app.HandleSettingsMessage(m);
        }
        catch (Exception ex) { Log.Warn($"settings message: {ex.Message}"); }
    }

    public void PushState()
    {
        if (!_pageReady || _web.CoreWebView2 == null) return;
        try { _web.CoreWebView2.PostWebMessageAsJson(_app.BuildStateJson()); } catch { }
    }

    private async Task PushStatusAsync()
    {
        if (_web.CoreWebView2 == null) return;
        try { _web.CoreWebView2.PostWebMessageAsJson(await _app.BuildStatusJsonAsync()); } catch { }
    }

    protected override bool ShowWithoutActivation => _warmup;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            if (_warmup) cp.ExStyle |= Native.Win32.WS_EX_TOOLWINDOW | Native.Win32.WS_EX_NOACTIVATE;
            return cp;
        }
    }

    /// <summary>Visits every section once so all of the page's shaders are compiled, then closes.</summary>
    private async Task WarmupSectionsAsync()
    {
        try
        {
            await Task.Delay(500);
            string ids = await EvalAsync("JSON.stringify([...document.querySelectorAll('#nav button')].map(b => b.dataset.id))");
            foreach (string id in System.Text.Json.JsonSerializer.Deserialize<string[]>(System.Text.Json.JsonSerializer.Deserialize<string>(ids) ?? "[]") ?? [])
            {
                await EvalAsync($"document.querySelector('#nav button[data-id=\"{id}\"]').click()");
                Mark("section " + id);
                await Task.Delay(250);
            }
        }
        catch (Exception ex) { Log.Warn($"settings warm-up: {ex.Message}"); }
        finally { Close(); }
    }

    // ── self-test access ──
    public bool PageReady => _pageReady;

    public async Task<string> EvalAsync(string script) =>
        _web.CoreWebView2 == null ? "null" : await _web.CoreWebView2.ExecuteScriptAsync(script);

    public async Task<bool> CaptureAsync(string file)
    {
        if (_web.CoreWebView2 == null) return false;
        await using var fs = File.Create(file);
        await _web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
        return fs.Length > 0;
    }

    public void BringToFrontSafe()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Show();
        Activate();
        BringToFront();
    }
}
