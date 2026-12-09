using System.Reflection;
using Synapse.Desktop.Core;
using Synapse.Desktop.SystemIntegration;

namespace Synapse.Desktop.UI;

/// <summary>System tray icon with the control menu (Portuguese UI).</summary>
internal sealed class TrayController : IDisposable
{
    private readonly SynapseApplication _app;
    private readonly NotifyIcon _icon;
    private readonly ContextMenuStrip _menu;
    private readonly ToolStripMenuItem _header, _enable, _pause, _restart, _settings, _monitor, _quality, _fps, _saver, _autostart, _exit;

    public static Icon LoadIcon(Size size)
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app/synapse.ico")!;
        return new Icon(s, size);
    }

    public TrayController(SynapseApplication app)
    {
        _app = app;
        _menu = new ContextMenuStrip
        {
            Renderer = new SynapseMenuRenderer(),
            ShowImageMargin = false,
            ShowCheckMargin = true,
            Font = new Font("Segoe UI", 9.5f),
        };
        _header = new ToolStripMenuItem("SYNAPSE") { Enabled = false, Font = new Font("Segoe UI Semibold", 9.5f) };
        _enable = Item("Ativar wallpaper", (_, _) => _app.SetEnabled(!_app.Settings.Enabled));
        _pause = Item("Pausar wallpaper", (_, _) => _app.SetManualPause(!_app.ManualPause));
        _restart = Item("Reiniciar wallpaper", (_, _) => _app.RestartWallpaper("menu"));
        _settings = Item("Configurações…", (_, _) => _app.OpenSettings());
        _settings.Font = new Font(_menu.Font, FontStyle.Bold);
        _monitor = new ToolStripMenuItem("Selecionar monitor");
        _quality = new ToolStripMenuItem("Qualidade gráfica");
        _fps = new ToolStripMenuItem("Limite de FPS");
        _saver = Item("Economia de energia", (_, _) => _app.SetProp("powersaving", !_app.Settings.PropBool("powersaving")));
        _autostart = Item("Iniciar automaticamente com o Windows", (_, _) => _app.SetAutoStart(!AutoStart.IsEnabled));
        _exit = Item("Sair", (_, _) => _app.Shutdown());

        foreach (var (label, id) in new[] { ("ECO", "eco"), ("BALANCED", "balanced"), ("ULTRA", "ultra"), ("WORLD CHAMPIONSHIP (4K nativo)", "championship") })
            _quality.DropDownItems.Add(Item(label, (_, _) => _app.SetProp("preset", id), tag: id));
        foreach (int f in AppSettings.FpsChoices)
            _fps.DropDownItems.Add(Item($"{f} FPS", (_, _) => _app.SetFpsLimit(f), tag: f));
        foreach (var dd in new[] { _monitor, _quality, _fps })
        {
            dd.DropDown.Renderer = _menu.Renderer;
            ((ToolStripDropDownMenu)dd.DropDown).ShowImageMargin = false;
            ((ToolStripDropDownMenu)dd.DropDown).ShowCheckMargin = true;
        }

        _menu.Items.AddRange(new ToolStripItem[]
        {
            _header, new ToolStripSeparator(),
            _enable, _pause, _restart, _settings, new ToolStripSeparator(),
            _monitor, _quality, _fps, _saver, _autostart, new ToolStripSeparator(),
            _exit,
        });
        _menu.Opening += (_, _) => Refresh();

        _icon = new NotifyIcon
        {
            Icon = LoadIcon(SystemInformation.SmallIconSize),
            Text = "SYNAPSE",
            ContextMenuStrip = _menu,
            Visible = true,
        };
        _icon.DoubleClick += (_, _) => _app.OpenSettings();
        _icon.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) _app.OpenSettings(); };
    }

    private static ToolStripMenuItem Item(string text, EventHandler onClick, object? tag = null)
    {
        var i = new ToolStripMenuItem(text) { Tag = tag };
        i.Click += onClick;
        return i;
    }

    public void Refresh()
    {
        var s = _app.Settings;
        int active = _app.Surfaces.Count;
        string state = !s.Enabled ? "desativado" : _app.ManualPause ? "pausado" : active == 0 ? "iniciando…" : $"ativo em {active} monitor{(active > 1 ? "es" : "")}";
        _header.Text = $"SYNAPSE — {state}";
        _enable.Checked = s.Enabled;
        _pause.Checked = _app.ManualPause;
        _pause.Enabled = s.Enabled;
        _restart.Enabled = s.Enabled;
        _saver.Checked = s.PropBool("powersaving");
        _autostart.Checked = AutoStart.IsEnabled;
        foreach (ToolStripMenuItem q in _quality.DropDownItems) q.Checked = (string?)q.Tag == s.Preset;
        foreach (ToolStripMenuItem f in _fps.DropDownItems) f.Checked = (int?)f.Tag == s.FpsLimit;

        _monitor.DropDownItems.Clear();
        _monitor.DropDownItems.Add(Item("Todos os monitores", (_, _) => _app.SetMonitor("all"), "all"));
        foreach (var m in Monitors.GetAll())
            _monitor.DropDownItems.Add(Item(m.Label, (_, _) => _app.SetMonitor(m.DeviceName), m.DeviceName));
        foreach (ToolStripMenuItem m in _monitor.DropDownItems)
            m.Checked = string.Equals((string?)m.Tag, s.Monitor, StringComparison.OrdinalIgnoreCase)
                || (s.Monitor == "primary" && Monitors.GetAll().FirstOrDefault(x => x.Primary)?.DeviceName == (string?)m.Tag);

        string tip = $"SYNAPSE — {state}";
        _icon.Text = tip.Length > 63 ? tip[..63] : tip;
    }

    public void Balloon(string title, string text, ToolTipIcon icon = ToolTipIcon.Info)
    {
        try { _icon.ShowBalloonTip(5000, title, text, icon); } catch { }
    }

    public void Dispose()
    {
        _icon.Visible = false;
        _icon.Dispose();
        _menu.Dispose();
    }
}

/// <summary>Dark menu in the wallpaper's palette (navy glass, cyan accent).</summary>
internal sealed class SynapseMenuRenderer : ToolStripProfessionalRenderer
{
    private static readonly Color Text = Color.FromArgb(226, 240, 255);
    private static readonly Color Dim = Color.FromArgb(96, 122, 170);

    public SynapseMenuRenderer() : base(new Palette()) { RoundedEdges = false; }

    protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
    {
        e.TextColor = e.Item.Enabled ? Text : (e.Item.Owner?.Items.IndexOf(e.Item) == 0 ? Color.FromArgb(120, 200, 255) : Dim);
        base.OnRenderItemText(e);
    }

    protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e)
    {
        e.ArrowColor = Text;
        base.OnRenderArrow(e);
    }

    protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e)
    {
        var r = e.ImageRectangle;
        r.Inflate(-2, -2);
        using var b = new SolidBrush(Color.FromArgb(25, 200, 255));
        var g = e.Graphics;
        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        int d = Math.Min(r.Width, r.Height) / 2;
        g.FillEllipse(b, r.X + r.Width / 2 - d / 2, r.Y + r.Height / 2 - d / 2, d, d);
    }

    private sealed class Palette : ProfessionalColorTable
    {
        private static readonly Color Bg = Color.FromArgb(6, 18, 56);
        private static readonly Color Hover = Color.FromArgb(20, 52, 128);
        private static readonly Color Border = Color.FromArgb(40, 90, 190);
        public override Color ToolStripDropDownBackground => Bg;
        public override Color ImageMarginGradientBegin => Bg;
        public override Color ImageMarginGradientMiddle => Bg;
        public override Color ImageMarginGradientEnd => Bg;
        public override Color MenuBorder => Border;
        public override Color MenuItemBorder => Color.FromArgb(25, 200, 255);
        public override Color MenuItemSelected => Hover;
        public override Color MenuItemSelectedGradientBegin => Hover;
        public override Color MenuItemSelectedGradientEnd => Hover;
        public override Color MenuItemPressedGradientBegin => Hover;
        public override Color MenuItemPressedGradientEnd => Hover;
        public override Color SeparatorDark => Color.FromArgb(30, 60, 130);
        public override Color SeparatorLight => Bg;
        public override Color CheckBackground => Bg;
        public override Color CheckSelectedBackground => Hover;
        public override Color CheckPressedBackground => Hover;
    }
}
