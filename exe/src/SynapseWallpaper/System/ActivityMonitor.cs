using Synapse.Desktop.Core;
using static Synapse.Desktop.Native.Win32;

namespace Synapse.Desktop.SystemIntegration;

internal enum Cover { None, Maximized, Fullscreen }

internal readonly record struct PowerInfo(bool OnBattery, bool EnergySaver, int BatteryPercent)
{
    public bool SavingPower => OnBattery || EnergySaver;
}

/// <summary>
/// Polls (every 750 ms, a few microseconds of work) what covers each monitor — a fullscreen app or
/// game, a maximized window — whether the desktop has the focus, and the power source.
/// Raises Changed only when something relevant changed.
/// </summary>
internal sealed class ActivityMonitor : IDisposable
{
    private static readonly HashSet<string> ShellClasses = new(StringComparer.Ordinal)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "SHELLDLL_DefView",
        "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow", "TopLevelWindowForOverflowXamlIsland",
        "NotifyIconOverflowWindow", "ForegroundStaging", "MultitaskingViewFrame", "TaskListThumbnailWnd",
    };

    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 750 };
    private readonly Func<IEnumerable<nint>> _ownWindows;
    private Dictionary<string, Cover> _cover = new();
    private string _signature = "";
    public bool DesktopFocused { get; private set; } = true;
    public PowerInfo Power { get; private set; }
    public string? ForegroundDescription { get; private set; }
    public event Action? Changed;

    public ActivityMonitor(Func<IEnumerable<nint>> ownWindows)
    {
        _ownWindows = ownWindows;
        _timer.Tick += (_, _) => Poll();
        Power = ReadPower();
    }

    public void Start() { Poll(); _timer.Start(); }
    public void Stop() => _timer.Stop();

    public Cover CoverFor(MonitorInfo m) => _cover.TryGetValue(m.DeviceName, out var c) ? c : Cover.None;

    public static PowerInfo ReadPower()
    {
        if (!GetSystemPowerStatus(out var s)) return new PowerInfo(false, false, 100);
        return new PowerInfo(s.ACLineStatus == 0, s.SystemStatusFlag == 1, s.BatteryLifePercent == 255 ? 100 : s.BatteryLifePercent);
    }

    public void Poll()
    {
        try
        {
            var monitors = Monitors.GetAll();
            var own = new HashSet<nint>(_ownWindows());
            var cover = monitors.ToDictionary(m => m.DeviceName, _ => Cover.None);
            nint fg = GetForegroundWindow();

            EnumWindows((h, _) =>
            {
                if (!IsWindowVisible(h) || IsIconic(h) || own.Contains(h)) return true;
                long ex = GetWindowLongPtr(h, GWL_EXSTYLE);
                if ((ex & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE)) != 0) return true;
                string cls = ClassName(h);
                if (ShellClasses.Contains(cls) || IsCloaked(h)) return true;
                var r = VisibleBounds(h);
                if (r.Width <= 0 || r.Height <= 0) return true;
                foreach (var m in monitors)
                {
                    var b = m.Bounds;
                    bool full = r.Left <= b.Left && r.Top <= b.Top && r.Right >= b.Right && r.Bottom >= b.Bottom;
                    if (full) { cover[m.DeviceName] = Cover.Fullscreen; continue; }
                    if (IsZoomed(h) && MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST) is var hm && SameMonitor(hm, m) && cover[m.DeviceName] == Cover.None)
                        cover[m.DeviceName] = Cover.Maximized;
                }
                return true;
            }, 0);

            // Exclusive-mode D3D games / presentation mode: the monitor of the foreground window is covered.
            if (SHQueryUserNotificationState(out int quns) == 0 && quns is QUNS_RUNNING_D3D_FULL_SCREEN or QUNS_PRESENTATION_MODE && fg != 0)
            {
                var fm = monitors.FirstOrDefault(m => SameMonitor(MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST), m));
                if (fm != null) cover[fm.DeviceName] = Cover.Fullscreen;
            }

            string fgClass = fg == 0 ? "" : ClassName(fg);
            DesktopFocused = fg == 0 || own.Contains(fg) || fgClass is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd";
            ForegroundDescription = fg == 0 ? "none" : $"{fgClass} [{ProcessName(fg)}]";
            Power = ReadPower();
            _cover = cover;

            string sig = string.Join(",", cover.Select(kv => kv.Key + "=" + kv.Value)) + $"|{DesktopFocused}|{Power}";
            if (sig != _signature)
            {
                _signature = sig;
                Changed?.Invoke();
            }
        }
        catch (Exception ex) { Log.Warn($"activity poll: {ex.Message}"); }
    }

    private static bool SameMonitor(nint hMonitor, MonitorInfo m)
    {
        var mi = new MONITORINFOEX { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<MONITORINFOEX>() };
        return GetMonitorInfo(hMonitor, ref mi) && mi.szDevice == m.DeviceName;
    }

    public void Dispose() => _timer.Dispose();
}
