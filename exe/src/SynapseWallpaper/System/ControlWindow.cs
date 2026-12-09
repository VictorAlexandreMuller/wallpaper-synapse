using System.Runtime.InteropServices;
using Synapse.Desktop.Core;
using static Synapse.Desktop.Native.Win32;

namespace Synapse.Desktop.SystemIntegration;

internal enum IpcCommand { ShowSettings = 1, Exit = 2, Reload = 3, TogglePause = 4 }

/// <summary>
/// Hidden top-level window (never shown, tool window) that receives the system broadcasts a
/// wallpaper needs: Explorer restart (TaskbarCreated), display changes, power and session events,
/// plus commands from a second instance of the exe.
/// </summary>
internal sealed class ControlWindow : NativeWindow, IDisposable
{
    public const string Title = "SYNAPSE.Desktop.Control";
    private static readonly uint WmTaskbarCreated = RegisterWindowMessage("TaskbarCreated");
    public static readonly uint WmCommand = RegisterWindowMessage("SYNAPSE.Desktop.Command");
    private readonly List<nint> _powerNotifications = new();

    public event Action? ExplorerRestarted;
    public event Action? DisplayChanged;
    public event Action<bool>? SessionLockChanged;
    public event Action<bool>? DisplayPowerChanged;
    public event Action? PowerSourceChanged;
    public event Action? Suspending;
    public event Action? Resumed;
    public event Action<IpcCommand>? Command;
    public event Action? SessionEnding;

    public ControlWindow()
    {
        CreateHandle(new CreateParams
        {
            Caption = Title,
            Style = WS_POPUP,
            ExStyle = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            X = -32000,
            Y = -32000,
            Width = 1,
            Height = 1,
        });
        WTSRegisterSessionNotification(Handle, NOTIFY_FOR_THIS_SESSION);
        foreach (var g in new[] { GUID_CONSOLE_DISPLAY_STATE, GUID_ACDC_POWER_SOURCE, GUID_POWER_SAVING_STATUS })
        {
            var guid = g;
            nint h = RegisterPowerSettingNotification(Handle, ref guid, DEVICE_NOTIFY_WINDOW_HANDLE);
            if (h != 0) _powerNotifications.Add(h);
        }
    }

    /// <summary>Sends a command to the instance that is already running. Returns false if none was found.</summary>
    public static bool SendToRunningInstance(IpcCommand cmd)
    {
        nint h = FindWindow(null, Title);
        return h != 0 && PostMessage(h, WmCommand, (nint)cmd, 0);
    }

    protected override void WndProc(ref Message m)
    {
        try
        {
            if (m.Msg == (int)WmTaskbarCreated) { Log.Info("TaskbarCreated: Explorer (re)started"); ExplorerRestarted?.Invoke(); }
            else if (m.Msg == (int)WmCommand) Command?.Invoke((IpcCommand)(int)m.WParam);
            else switch (m.Msg)
            {
                case WM_DISPLAYCHANGE:
                    DisplayChanged?.Invoke();
                    break;
                case WM_SETTINGCHANGE:
                    // work area / DPI / taskbar changes also arrive here
                    if (m.WParam == 0x002F /* SPI_SETWORKAREA */) DisplayChanged?.Invoke();
                    break;
                case WM_WTSSESSION_CHANGE:
                    int code = (int)m.WParam;
                    if (code == WTS_SESSION_LOCK) SessionLockChanged?.Invoke(true);
                    else if (code == WTS_SESSION_UNLOCK) SessionLockChanged?.Invoke(false);
                    else if (code == WTS_CONSOLE_DISCONNECT) SessionLockChanged?.Invoke(true);
                    else if (code == WTS_CONSOLE_CONNECT) SessionLockChanged?.Invoke(false);
                    break;
                case WM_POWERBROADCAST:
                    HandlePower(m.WParam, m.LParam);
                    m.Result = 1;
                    return;
                case WM_QUERYENDSESSION:
                    m.Result = 1;
                    return;
                case WM_ENDSESSION:
                    if (m.WParam != 0) SessionEnding?.Invoke();
                    break;
            }
        }
        catch (Exception ex) { Log.Error("control window message", ex); }
        base.WndProc(ref m);
    }

    private void HandlePower(nint wParam, nint lParam)
    {
        switch ((int)wParam)
        {
            case PBT_APMSUSPEND:
                Log.Info("power: suspending");
                Suspending?.Invoke();
                break;
            case PBT_APMRESUMEAUTOMATIC:
            case PBT_APMRESUMESUSPEND:
                Log.Info("power: resumed");
                Resumed?.Invoke();
                break;
            case PBT_APMPOWERSTATUSCHANGE:
                PowerSourceChanged?.Invoke();
                break;
            case PBT_POWERSETTINGCHANGE:
                var guid = Marshal.PtrToStructure<Guid>(lParam);
                int len = Marshal.ReadInt32(lParam, 16);
                int data = len >= 4 ? Marshal.ReadInt32(lParam, 20) : 0;
                if (guid == GUID_CONSOLE_DISPLAY_STATE) DisplayPowerChanged?.Invoke(data != 0); // 0 off, 1 on, 2 dimmed
                else PowerSourceChanged?.Invoke();
                break;
        }
    }

    public void Dispose()
    {
        foreach (var h in _powerNotifications) UnregisterPowerSettingNotification(h);
        _powerNotifications.Clear();
        if (Handle != 0)
        {
            WTSUnRegisterSessionNotification(Handle);
            DestroyHandle();
        }
    }
}
