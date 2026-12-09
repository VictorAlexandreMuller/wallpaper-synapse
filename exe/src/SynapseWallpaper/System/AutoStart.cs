using Microsoft.Win32;
using Synapse.Desktop.Core;

namespace Synapse.Desktop.SystemIntegration;

/// <summary>
/// "Start with Windows" through HKCU\Software\Microsoft\Windows\CurrentVersion\Run — per user,
/// no administrator rights. Task Manager's own enable/disable switch (StartupApproved) is respected
/// when reading and reset only for our own entry when the user turns the option on here.
/// </summary>
internal static class AutoStart
{
    public const string ValueName = "SYNAPSE Wallpaper";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ApprovedKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

    public static string ExePath => Environment.ProcessPath ?? Application.ExecutablePath;
    public static string Command => $"\"{ExePath}\" --autostart";

    public static string? RegisteredCommand()
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey);
        return k?.GetValue(ValueName) as string;
    }

    /// <summary>True when Task Manager shows our entry as "Disabled".</summary>
    public static bool DisabledInTaskManager()
    {
        using var k = Registry.CurrentUser.OpenSubKey(ApprovedKey);
        return k?.GetValue(ValueName) is byte[] { Length: > 0 } b && (b[0] & 1) == 1;
    }

    public static bool IsEnabled => RegisteredCommand() != null && !DisabledInTaskManager();

    public static void Set(bool enabled)
    {
        using (var run = Registry.CurrentUser.CreateSubKey(RunKey, true))
        {
            if (enabled) run.SetValue(ValueName, Command, RegistryValueKind.String);
            else if (run.GetValue(ValueName) != null) run.DeleteValue(ValueName, false);
        }
        using (var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey, true))
        {
            if (approved?.GetValue(ValueName) != null) approved.DeleteValue(ValueName, false);
        }
        Log.Info($"autostart {(enabled ? "enabled: " + Command : "disabled")}");
    }

    /// <summary>Keeps the registered path valid if the exe was moved since the option was turned on.</summary>
    public static void RepairPathIfNeeded()
    {
        var cmd = RegisteredCommand();
        if (cmd != null && !string.Equals(cmd, Command, StringComparison.OrdinalIgnoreCase))
        {
            Log.Info($"autostart path updated (was {cmd})");
            using var run = Registry.CurrentUser.CreateSubKey(RunKey, true);
            run.SetValue(ValueName, Command, RegistryValueKind.String);
        }
    }
}
