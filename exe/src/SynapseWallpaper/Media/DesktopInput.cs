using System.Runtime.InteropServices;
using Synapse.Desktop.Core;
using static Synapse.Desktop.Native.Win32;

namespace Synapse.Desktop.Media;

/// <summary>
/// The wallpaper window sits behind the desktop icons and never receives input, which keeps every
/// Windows click and shortcut untouched. To keep the wallpaper's cursor parallax and click
/// interaction, the cursor position is polled (no hook) and, only while click interaction is on,
/// left clicks on an empty spot of the desktop are observed through a passive low-level mouse hook
/// (events are always passed on unchanged; keyboard is never observed).
/// </summary>
internal sealed class DesktopInput : IDisposable
{
    private readonly System.Windows.Forms.Timer _cursorTimer = new() { Interval = 33 };
    private readonly SynchronizationContext _ui;
    private LowLevelMouseProc? _proc;
    private nint _hook;
    private Point _last = new(int.MinValue, int.MinValue);
    private long _lastClickTick;
    private Point _lastClickPt;
    public event Action<Point>? CursorMoved;
    public event Action<Point>? DesktopClick;
    public event Action<Point>? DesktopDoubleClick;

    public DesktopInput(SynchronizationContext ui)
    {
        _ui = ui;
        _cursorTimer.Tick += (_, _) =>
        {
            if (!GetCursorPos(out var p)) return;
            var pt = new Point(p.X, p.Y);
            if (pt == _last) return;
            _last = pt;
            CursorMoved?.Invoke(pt);
        };
    }

    public void SetCursorTracking(bool on)
    {
        if (on && !_cursorTimer.Enabled) _cursorTimer.Start();
        else if (!on && _cursorTimer.Enabled) _cursorTimer.Stop();
    }

    public void SetClickTracking(bool on)
    {
        if (on && _hook == 0)
        {
            _proc = HookProc;
            _hook = SetWindowsHookEx(WH_MOUSE_LL, _proc, GetModuleHandle(null), 0);
            if (_hook == 0) Log.Warn($"mouse hook unavailable (error {Marshal.GetLastWin32Error()})");
            else Log.Info("desktop click forwarding on");
        }
        else if (!on && _hook != 0)
        {
            UnhookWindowsHookEx(_hook);
            _hook = 0;
            Log.Info("desktop click forwarding off");
        }
    }

    private nint HookProc(int nCode, nint wParam, nint lParam)
    {
        if (nCode >= 0 && wParam == WM_LBUTTONDOWN)
        {
            var info = Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
            var pt = new Point(info.pt.X, info.pt.Y);
            _ui.Post(_ => OnClick(pt), null); // never do work inside the hook
        }
        return CallNextHookEx(_hook, nCode, wParam, lParam);
    }

    private void OnClick(Point pt)
    {
        try
        {
            if (!IsEmptyDesktopAt(pt)) return;
            long now = Environment.TickCount64;
            bool dbl = now - _lastClickTick <= GetDoubleClickTime()
                && Math.Abs(pt.X - _lastClickPt.X) <= GetSystemMetrics(SM_CXDOUBLECLK)
                && Math.Abs(pt.Y - _lastClickPt.Y) <= GetSystemMetrics(SM_CYDOUBLECLK);
            _lastClickTick = dbl ? 0 : now;
            _lastClickPt = pt;
            DesktopClick?.Invoke(pt);
            if (dbl) DesktopDoubleClick?.Invoke(pt);
        }
        catch (Exception ex) { Log.Warn($"click forwarding: {ex.Message}"); }
    }

    /// <summary>True when the point is on the desktop icon view but not on an icon (MSAA hit test).</summary>
    private static bool IsEmptyDesktopAt(Point pt)
    {
        nint h = WindowFromPoint(new POINT(pt.X, pt.Y));
        if (h == 0 || ClassName(h) != "SysListView32" || ClassName(GetParent(h)) != "SHELLDLL_DefView") return false;
        try
        {
            if (AccessibleObjectFromPoint(new POINT(pt.X, pt.Y), out var acc, out object child) == 0 && acc != null)
            {
                object role = acc.get_accRole(child);
                Marshal.ReleaseComObject(acc);
                return role is not int r || r != ROLE_SYSTEM_LISTITEM;
            }
        }
        catch { }
        return true;
    }

    public void Dispose()
    {
        _cursorTimer.Dispose();
        SetClickTracking(false);
    }
}
