using Synapse.Desktop.Core;
using static Synapse.Desktop.Native.Win32;

namespace Synapse.Desktop.Desktop;

internal enum AttachMode
{
    /// <summary>Windows 11 24H2 and later: Progman → { SHELLDLL_DefView, WorkerW }. Our window goes inside that WorkerW.</summary>
    ProgmanWorkerW,
    /// <summary>Windows 10 / Windows 11 before 24H2: a top-level WorkerW behind the one that hosts SHELLDLL_DefView.</summary>
    LegacyWorkerW,
    /// <summary>Fallback: a direct child of Progman, inserted just below SHELLDLL_DefView in z-order.</summary>
    ProgmanDirect,
}

/// <summary>The window that wallpaper windows are parented to, plus the shell windows around it.</summary>
internal sealed record DesktopTarget(nint Parent, nint Progman, nint DefView, AttachMode Mode)
{
    public bool StillValid() =>
        IsWindow(Parent) && IsWindow(Progman) && FindWindow("Progman", null) == Progman;
}

/// <summary>
/// Puts windows behind the desktop icons. This relies on the shell's Progman window reacting to the
/// message 0x052C by creating a WorkerW behind SHELLDLL_DefView — an undocumented mechanism used by
/// every live-wallpaper application. Three layouts are handled (see AttachMode); every step is
/// verified and the caller re-runs Locate/Attach when Explorer restarts or the layout changes.
/// </summary>
internal static class DesktopHost
{
    private const uint SpawnWorkerW = 0x052C;

    public static DesktopTarget? Locate()
    {
        nint progman = FindWindow("Progman", null);
        if (progman == 0) return null;

        // Ask Progman for the WorkerW behind the icons (no-op if it already exists).
        SendMessageTimeout(progman, SpawnWorkerW, 0xD, 0x1, SMTO_NORMAL | SMTO_ABORTIFHUNG, 1000, out _);
        SendMessageTimeout(progman, SpawnWorkerW, 0, 0, SMTO_NORMAL | SMTO_ABORTIFHUNG, 1000, out _);

        // 24H2+: WorkerW is a child of Progman, below SHELLDLL_DefView.
        nint defViewInProgman = FindWindowEx(progman, 0, "SHELLDLL_DefView", null);
        nint childWorker = FindWindowEx(progman, 0, "WorkerW", null);
        if (defViewInProgman != 0 && childWorker != 0)
            return new DesktopTarget(childWorker, progman, defViewInProgman, AttachMode.ProgmanWorkerW);

        // Legacy: find the top-level window hosting SHELLDLL_DefView; the WorkerW right after it is ours.
        nint workerw = 0, defView = 0;
        EnumWindows((top, _) =>
        {
            nint dv = FindWindowEx(top, 0, "SHELLDLL_DefView", null);
            if (dv != 0)
            {
                defView = dv;
                workerw = FindWindowEx(0, top, "WorkerW", null);
            }
            return true;
        }, 0);
        if (workerw != 0) return new DesktopTarget(workerw, progman, defView, AttachMode.LegacyWorkerW);

        if (defViewInProgman != 0) return new DesktopTarget(progman, progman, defViewInProgman, AttachMode.ProgmanDirect);
        return null;
    }

    /// <summary>Converts a screen rectangle into the parent's client coordinates.</summary>
    public static Rectangle ToParentClient(DesktopTarget t, Rectangle screen)
    {
        var p = new POINT(screen.X, screen.Y);
        ScreenToClient(t.Parent, ref p);
        return new Rectangle(p.X, p.Y, screen.Width, screen.Height);
    }

    /// <summary>Positions (and shows) a wallpaper window that is already a child of the target.</summary>
    public static bool Place(nint hwnd, DesktopTarget t, Rectangle screen)
    {
        var r = ToParentClient(t, screen);
        nint after = t.Mode == AttachMode.ProgmanDirect ? t.DefView : HWND_TOP;
        bool ok = SetWindowPos(hwnd, after, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        if (t.Mode != AttachMode.ProgmanDirect && !IsWindowVisible(t.Parent))
        {
            // The WorkerW may start hidden when no wallpaper app ever used it.
            ShowWindow(t.Parent, SW_SHOWNA);
            Log.Info("desktop: WorkerW was hidden, shown without activation");
        }
        return ok;
    }

    /// <summary>Re-parents an existing window (used when Explorer replaced its WorkerW).</summary>
    public static bool Reparent(nint hwnd, DesktopTarget t, Rectangle screen)
    {
        nint style = GetWindowLongPtr(hwnd, GWL_STYLE);
        nint newStyle = (style & ~(nint)WS_POPUP) | WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN;
        SetWindowLongPtr(hwnd, GWL_STYLE, newStyle);
        SetParent(hwnd, t.Parent);
        return GetParent(hwnd) == t.Parent && Place(hwnd, t, screen);
    }

    public static bool IsAttached(nint hwnd, DesktopTarget t) => IsWindow(hwnd) && GetParent(hwnd) == t.Parent && t.StillValid();

    /// <summary>Asks Explorer to repaint the desktop background once our windows are gone.</summary>
    public static void RepaintDesktop(DesktopTarget? t)
    {
        nint w = t?.Parent ?? FindWindow("Progman", null);
        if (w != 0) RedrawWindow(w, 0, 0, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW | RDW_FRAME);
    }

    /// <summary>Verification data for logs and the self-test: ancestry, z-order relative to the icons, visibility.</summary>
    public static Dictionary<string, object?> Describe(nint hwnd, DesktopTarget t)
    {
        var chain = new List<string>();
        for (nint h = hwnd; h != 0; h = GetParent(h))
        {
            chain.Add($"{ClassName(h)}[{ProcessName(h)}]");
            if (chain.Count > 8) break;
        }
        // Is our container below SHELLDLL_DefView? Walk the z-order of the DefView's siblings.
        nint container = t.Mode == AttachMode.ProgmanDirect ? hwnd : t.Parent;
        nint defViewHost = GetParent(t.DefView) == 0 ? t.DefView : GetParent(t.DefView);
        bool containerBelowIcons = false;
        string zOrder = "";
        if (t.Mode == AttachMode.LegacyWorkerW)
        {
            // top-level windows: the DefView host must come before (above) our WorkerW
            for (nint h = GetWindow(defViewHost, GW_HWNDNEXT); h != 0; h = GetWindow(h, GW_HWNDNEXT))
                if (h == container) { containerBelowIcons = true; break; }
            zOrder = "top-level WorkerW after the DefView host";
        }
        else
        {
            var order = new List<string>();
            int iDef = -1, iCont = -1, i = 0;
            for (nint h = GetWindow(t.Progman, GW_CHILD); h != 0 && i < 64; h = GetWindow(h, GW_HWNDNEXT), i++)
            {
                if (h == t.DefView) iDef = i;
                if (h == container) iCont = i;
                order.Add(ClassName(h));
            }
            containerBelowIcons = iDef >= 0 && iCont > iDef;
            zOrder = string.Join(" > ", order);
        }
        int siblingIndex = 0, siblings = 0;
        for (nint h = GetWindow(t.Parent, GW_CHILD); h != 0 && siblings < 64; h = GetWindow(h, GW_HWNDNEXT), siblings++)
            if (h == hwnd) siblingIndex = siblings;
        GetWindowRect(hwnd, out RECT wr);
        return new Dictionary<string, object?>
        {
            ["mode"] = t.Mode.ToString(),
            ["ancestry"] = chain,
            ["parentIsTarget"] = GetParent(hwnd) == t.Parent,
            ["windowVisible"] = IsWindowVisible(hwnd),
            ["parentVisible"] = IsWindowVisible(t.Parent),
            ["progmanChildrenTopToBottom"] = zOrder,
            ["containerBelowDesktopIcons"] = containerBelowIcons,
            ["indexAmongSiblings"] = $"{siblingIndex} of {siblings} (0 = topmost)",
            ["siblingProcesses"] = Siblings(t.Parent),
            ["screenRect"] = new[] { wr.Left, wr.Top, wr.Width, wr.Height },
            ["cloaked"] = IsCloaked(hwnd),
        };
    }

    private static List<string> Siblings(nint parent)
    {
        var list = new List<string>();
        int i = 0;
        for (nint h = GetWindow(parent, GW_CHILD); h != 0 && i < 32; h = GetWindow(h, GW_HWNDNEXT), i++)
            list.Add($"{ClassName(h)}[{ProcessName(h)}]");
        return list;
    }
}
