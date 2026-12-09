using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Synapse.Desktop.Core;
using Synapse.Desktop.SystemIntegration;

namespace Synapse.Desktop;

internal static class Program
{
    /// <summary>Per-session single-instance lock.</summary>
    private const string MutexName = @"Local\SYNAPSE.Desktop.Wallpaper";
    private const string WebView2DownloadPage = "https://developer.microsoft.com/microsoft-edge/webview2/";

    /// <returns>0 ok · 1 self-test failed · 2 another instance was running · 3 cannot start · 4 self-test refused</returns>
    [STAThread]
    private static int Main(string[] args)
    {
        var cmd = CommandLine.Parse(args);
        var paths = new AppPaths(cmd.DataRoot);
        Log.Init(paths.LogDir);
        Log.Info($"SYNAPSE {Application.ProductVersion.Split('+')[0]} start [{string.Join(' ', args)}] pid {Environment.ProcessId}, {RuntimeInformation.OSDescription}, {RuntimeInformation.FrameworkDescription}");

        using var mutex = new Mutex(true, MutexName, out bool first);
        if (!first)
        {
            if (cmd.SelfTestDir != null) { Log.Warn("self-test refused: SYNAPSE is already running"); return 4; }
            var command = cmd.Exit ? IpcCommand.Exit : IpcCommand.ShowSettings;
            bool sent = !cmd.AutoStart && ControlWindow.SendToRunningInstance(command);
            Log.Info($"already running → {(cmd.AutoStart ? "autostart ignored" : command + (sent ? " sent" : " not delivered"))}");
            return 2;
        }
        try
        {
            if (cmd.Exit) { Log.Info("--exit: no instance running"); return 0; }

            ApplicationConfiguration.Initialize();
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (_, e) => Log.Error("UI thread exception", e.Exception);
            AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("fatal exception", e.ExceptionObject as Exception);
            TaskScheduler.UnobservedTaskException += (_, e) => { Log.Error("unobserved task exception", e.Exception); e.SetObserved(); };

            string? runtime = WebView2RuntimeVersion();
            if (runtime == null)
            {
                Log.Error("Microsoft Edge WebView2 Runtime not found");
                if (cmd.SelfTestDir == null)
                {
                    var answer = MessageBox.Show(
                        "O SYNAPSE usa o Microsoft Edge WebView2 Runtime para renderizar o wallpaper, e ele não foi encontrado neste computador.\n\n" +
                        "Ele já vem instalado no Windows 11 e no Windows 10 atualizado. Deseja abrir a página oficial de download da Microsoft?",
                        "SYNAPSE — WebView2 Runtime necessário", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                    if (answer == DialogResult.Yes) Process.Start(new ProcessStartInfo(WebView2DownloadPage) { UseShellExecute = true });
                }
                return 3;
            }
            Log.Info($"WebView2 Runtime {runtime}");

            SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
            using var app = new SynapseApplication(cmd, paths);
            Application.Run(app);
            Log.Info($"exit {app.ExitCode}");
            return app.ExitCode;
        }
        finally
        {
            mutex.ReleaseMutex();
        }
    }

    private static string? WebView2RuntimeVersion()
    {
        try { return CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (Exception ex) { Log.Warn($"WebView2 runtime check: {ex.GetType().Name}: {ex.Message}"); return null; }
    }
}
