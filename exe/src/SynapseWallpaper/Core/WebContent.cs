using System.Reflection;
using Microsoft.Web.WebView2.Core;

namespace Synapse.Desktop.Core;

/// <summary>
/// Serves the wallpaper and settings UI from resources embedded in the .exe under a private origin
/// (https://synapse.example). Every other request is answered locally with 403, so the app never
/// touches the network: it works fully offline by construction.
/// </summary>
internal sealed class WebContent
{
    public const string Host = "synapse.example";
    public const string Origin = "https://" + Host;
    public const string WallpaperUrl = Origin + "/wallpaper/index.html";
    public const string SettingsUrl = Origin + "/settings/index.html";

    private readonly Dictionary<string, byte[]> _files = new(StringComparer.OrdinalIgnoreCase);
    private readonly string? _devDir;
    private int _blocked;
    public int BlockedRequests => _blocked;
    public string? LastBlockedUrl { get; private set; }

    public WebContent(string? devDir)
    {
        _devDir = devDir;
        var asm = Assembly.GetExecutingAssembly();
        foreach (var name in asm.GetManifestResourceNames())
        {
            if (!name.StartsWith("web/", StringComparison.Ordinal)) continue;
            using var s = asm.GetManifestResourceStream(name)!;
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            _files["/" + name["web/".Length..]] = ms.ToArray();
        }
        Log.Info($"web content: {_files.Count} embedded files{(devDir != null ? $", dev override {devDir}" : "")}");
    }

    public string Text(string path) => System.Text.Encoding.UTF8.GetString(Get(path) ?? []);

    public byte[]? Get(string path)
    {
        if (_devDir != null)
        {
            var full = Path.GetFullPath(Path.Combine(_devDir, path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar)));
            if (full.StartsWith(Path.GetFullPath(_devDir), StringComparison.OrdinalIgnoreCase) && File.Exists(full)) return File.ReadAllBytes(full);
        }
        return _files.TryGetValue(path, out var b) ? b : null;
    }

    public static void Register(CoreWebView2 web)
    {
        web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
    }

    public void Handle(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        Uri uri;
        try { uri = new Uri(e.Request.Uri); } catch { e.Response = env.CreateWebResourceResponse(null, 400, "Bad Request", ""); return; }
        if (uri.Scheme is "data" or "blob") return;
        if (!uri.Host.Equals(Host, StringComparison.OrdinalIgnoreCase))
        {
            Interlocked.Increment(ref _blocked);
            LastBlockedUrl = uri.GetLeftPart(UriPartial.Path);
            Log.Warn($"blocked external request: {LastBlockedUrl}");
            e.Response = env.CreateWebResourceResponse(null, 403, "Offline", "Content-Type: text/plain");
            return;
        }
        var bytes = Get(uri.AbsolutePath);
        if (bytes == null)
        {
            e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Content-Type: text/plain");
            return;
        }
        string headers = $"Content-Type: {Mime(uri.AbsolutePath)}\r\nCache-Control: no-store\r\nContent-Length: {bytes.Length}";
        e.Response = env.CreateWebResourceResponse(new MemoryStream(bytes, false), 200, "OK", headers);
    }

    private static string Mime(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".md" => "text/plain; charset=utf-8",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".svg" => "image/svg+xml",
        ".ico" => "image/x-icon",
        _ => "application/octet-stream",
    };
}
