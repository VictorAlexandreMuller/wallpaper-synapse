using System.Diagnostics;
using System.Text;

namespace Synapse.Desktop.Core;

/// <summary>Where the app keeps its files. Everything is per user; nothing needs admin rights.</summary>
internal sealed class AppPaths
{
    public string SettingsDir { get; }
    public string SettingsFile => Path.Combine(SettingsDir, "settings.json");
    public string LocalDir { get; }
    public string LogDir => Path.Combine(LocalDir, "logs");
    public string WebViewDataDir => Path.Combine(LocalDir, "WebView2");

    public AppPaths(string? overrideRoot)
    {
        if (!string.IsNullOrEmpty(overrideRoot))
        {
            SettingsDir = Path.Combine(overrideRoot, "settings");
            LocalDir = Path.Combine(overrideRoot, "local");
        }
        else
        {
            SettingsDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "SYNAPSE");
            LocalDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SYNAPSE");
        }
        Directory.CreateDirectory(SettingsDir);
        Directory.CreateDirectory(LogDir);
        Directory.CreateDirectory(WebViewDataDir);
    }
}

/// <summary>Small thread-safe rolling file log (one file per day, 7 days kept).</summary>
internal static class Log
{
    private static readonly object Gate = new();
    private static string? _file;
    public static string? CurrentFile => _file;

    public static void Init(string dir)
    {
        try
        {
            Directory.CreateDirectory(dir);
            _file = Path.Combine(dir, $"synapse-{DateTime.Now:yyyyMMdd}.log");
            foreach (var old in Directory.GetFiles(dir, "synapse-*.log"))
                if (File.GetLastWriteTime(old) < DateTime.Now.AddDays(-7)) File.Delete(old);
        }
        catch { _file = null; }
    }

    public static void Info(string msg) => Write("INFO", msg);
    public static void Warn(string msg) => Write("WARN", msg);
    public static void Error(string msg, Exception? ex = null) => Write("ERROR", ex == null ? msg : $"{msg}: {ex}");

    private static void Write(string level, string msg)
    {
        var line = $"{DateTime.Now:HH:mm:ss.fff} [{level}] {msg}";
        Debug.WriteLine(line);
        if (_file == null) return;
        lock (Gate)
        {
            // Shared write: a second instance (IPC, --exit) may log to the same file at the same moment.
            byte[] bytes = Encoding.UTF8.GetBytes(line + Environment.NewLine);
            for (int attempt = 0; attempt < 4; attempt++)
            {
                try
                {
                    using var fs = new FileStream(_file, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
                    fs.Write(bytes);
                    return;
                }
                catch (IOException) { Thread.Sleep(5); }
                catch { return; /* never crash on logging */ }
            }
        }
    }
}

/// <summary>Command line of SynapseWallpaper.exe (see exe/README.md).</summary>
internal sealed class CommandLine
{
    public bool AutoStart { get; private set; }
    public bool ShowSettings { get; private set; }
    public bool Exit { get; private set; }
    public string? SelfTestDir { get; private set; }
    public int SelfTestSeconds { get; private set; } = 20;
    public bool SelfTestAutoStart { get; private set; }
    public bool SelfTestSettings { get; private set; }
    public bool SelfTestFullscreen { get; private set; }
    public bool Force4K { get; private set; }
    public string? Preset { get; private set; }
    public string? Monitor { get; private set; }
    public string? DataRoot { get; private set; }
    public string? WebDir { get; private set; }
    public bool DevTools { get; private set; }

    public static CommandLine Parse(string[] args)
    {
        var c = new CommandLine();
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i].ToLowerInvariant();
            string? Next() => i + 1 < args.Length ? args[++i] : null;
            switch (a)
            {
                case "--autostart": c.AutoStart = true; break;
                case "--settings": c.ShowSettings = true; break;
                case "--exit": c.Exit = true; break;
                case "--selftest": c.SelfTestDir = Next(); break;
                case "--seconds": if (int.TryParse(Next(), out int s)) c.SelfTestSeconds = Math.Clamp(s, 3, 3600); break;
                case "--check-autostart": c.SelfTestAutoStart = true; break;
                case "--check-settings": c.SelfTestSettings = true; break;
                case "--check-fullscreen": c.SelfTestFullscreen = true; break;
                case "--check-all": c.SelfTestAutoStart = c.SelfTestSettings = c.SelfTestFullscreen = true; break;
                case "--force4k": c.Force4K = true; break;
                case "--preset": c.Preset = Next(); break;
                case "--monitor": c.Monitor = Next(); break;
                case "--data": c.DataRoot = Next(); break;
                case "--web": c.WebDir = Next(); break;
                case "--devtools": c.DevTools = true; break;
            }
        }
        if (c.SelfTestDir != null && c.DataRoot == null) c.DataRoot = Path.Combine(c.SelfTestDir, "data");
        return c;
    }
}

/// <summary>One physical display, in physical pixels (the process is per-monitor DPI aware v2).</summary>
internal sealed record MonitorInfo(int Index, string DeviceName, Rectangle Bounds, Rectangle WorkArea, bool Primary, int Dpi)
{
    public double Scale => Dpi / 96.0;
    public string Label => $"Monitor {Index}{(Primary ? " (principal)" : "")} — {Bounds.Width}×{Bounds.Height}";
}

internal static class Monitors
{
    public static List<MonitorInfo> GetAll()
    {
        var raw = new List<(string dev, Rectangle b, Rectangle w, bool primary, int dpi)>();
        Native.Win32.EnumDisplayMonitors(0, 0, (nint h, nint hdc, ref Native.Win32.RECT r, nint d) =>
        {
            var mi = new Native.Win32.MONITORINFOEX { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<Native.Win32.MONITORINFOEX>() };
            if (Native.Win32.GetMonitorInfo(h, ref mi))
            {
                int dpi = 96;
                if (Native.Win32.GetDpiForMonitor(h, Native.Win32.MDT_EFFECTIVE_DPI, out uint dx, out _) == 0 && dx > 0) dpi = (int)dx;
                raw.Add((mi.szDevice, mi.rcMonitor.ToRectangle(), mi.rcWork.ToRectangle(), (mi.dwFlags & 1) != 0, dpi));
            }
            return true;
        }, 0);
        return raw
            .OrderByDescending(m => m.primary).ThenBy(m => m.b.X).ThenBy(m => m.b.Y)
            .Select((m, i) => new MonitorInfo(i + 1, m.dev, m.b, m.w, m.primary, m.dpi))
            .ToList();
    }
}
