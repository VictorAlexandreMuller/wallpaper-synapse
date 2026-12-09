using System.Text.Json;
using System.Text.Json.Serialization;

namespace Synapse.Desktop.Core;

/// <summary>One user property of the wallpaper, read from properties.json — the same file that
/// generates the Wallpaper Engine project.json, so both versions expose identical settings.</summary>
internal sealed record PropDef(string Key, string Type, string Text, JsonElement Default, double Min, double Max,
    IReadOnlyList<(string Label, string Value)> Options);

internal sealed class PropertySchema
{
    public IReadOnlyList<PropDef> Props { get; }
    public string RawJson { get; }
    private readonly Dictionary<string, PropDef> _byKey;

    public PropertySchema(string json)
    {
        RawJson = json;
        var list = new List<PropDef>();
        using var doc = JsonDocument.Parse(json);
        foreach (var e in doc.RootElement.EnumerateArray())
        {
            string type = e.GetProperty("type").GetString() ?? "";
            if (type == "divider" || !e.TryGetProperty("setting", out _)) continue;
            var opts = new List<(string, string)>();
            if (e.TryGetProperty("options", out var o))
                foreach (var pair in o.EnumerateArray())
                    opts.Add((pair[0].GetString() ?? "", pair[1].GetString() ?? ""));
            list.Add(new PropDef(
                e.GetProperty("key").GetString()!,
                type,
                e.TryGetProperty("text", out var t) ? t.GetString() ?? "" : "",
                e.GetProperty("value").Clone(),
                e.TryGetProperty("min", out var mn) ? mn.GetDouble() : 0,
                e.TryGetProperty("max", out var mx) ? mx.GetDouble() : 0,
                opts));
        }
        Props = list;
        _byKey = list.ToDictionary(p => p.Key);
    }

    public PropDef? Get(string key) => _byKey.TryGetValue(key, out var d) ? d : null;

    /// <summary>Returns a valid value for the property, or null when the value cannot be accepted.</summary>
    public JsonElement? Validate(string key, JsonElement value)
    {
        var def = Get(key);
        if (def == null) return null;
        switch (def.Type)
        {
            case "slider":
                double n;
                if (value.ValueKind == JsonValueKind.Number) n = value.GetDouble();
                else if (value.ValueKind == JsonValueKind.String && double.TryParse(value.GetString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var p)) n = p;
                else return null;
                if (double.IsNaN(n)) return null;
                return JsonSerializer.SerializeToElement(Math.Round(Math.Clamp(n, def.Min, def.Max)));
            case "bool":
                if (value.ValueKind is JsonValueKind.True or JsonValueKind.False) return value.Clone();
                if (value.ValueKind == JsonValueKind.String) return JsonSerializer.SerializeToElement(value.GetString() == "true");
                return null;
            case "combo":
                string s = value.ValueKind == JsonValueKind.String ? value.GetString()! : value.ToString();
                return def.Options.Any(o => o.Value == s) ? JsonSerializer.SerializeToElement(s) : null;
            default:
                return null;
        }
    }
}

/// <summary>User settings, persisted as JSON in %APPDATA%\SYNAPSE\settings.json.</summary>
internal sealed class AppSettings
{
    public int Version { get; set; } = 1;
    /// <summary>Wallpaper active (windows created) or not.</summary>
    public bool Enabled { get; set; } = true;
    /// <summary>"all", "primary" or a monitor device name (\\.\DISPLAY2).</summary>
    public string Monitor { get; set; } = "all";
    public int FpsLimit { get; set; } = 60;
    /// <summary>"native" (monitor resolution) or "4k" (3840 px wide internal render, supersampled).</summary>
    public string RenderResolution { get; set; } = "native";
    public bool PauseOnFullscreen { get; set; } = true;
    public bool PauseOnMaximized { get; set; } = true;
    public bool PauseOnLock { get; set; } = true;
    /// <summary>On battery / Windows energy saver: "none", "saver" (lighter rendering) or "pause".</summary>
    public string BatteryPolicy { get; set; } = "saver";
    /// <summary>FPS cap while another application has the focus: 0 = off, 30 or 15.</summary>
    public int BackgroundFps { get; set; }
    public bool FirstRunShown { get; set; }
    /// <summary>Wallpaper user properties, keyed like Wallpaper Engine (properties.json keys).</summary>
    public Dictionary<string, JsonElement> Props { get; set; } = new();

    public static readonly int[] FpsChoices = [15, 30, 60, 120, 144];
    public static readonly int[] BackgroundFpsChoices = [0, 30, 15];

    [JsonIgnore] public string Preset => Props.TryGetValue("preset", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "ultra";

    public bool PropBool(string key) => Props.TryGetValue(key, out var v) && v.ValueKind == JsonValueKind.True;

    public void Normalize(PropertySchema schema)
    {
        if (!FpsChoices.Contains(FpsLimit)) FpsLimit = 60;
        if (!BackgroundFpsChoices.Contains(BackgroundFps)) BackgroundFps = 0;
        if (RenderResolution is not ("native" or "4k")) RenderResolution = "native";
        if (BatteryPolicy is not ("none" or "saver" or "pause")) BatteryPolicy = "saver";
        if (string.IsNullOrWhiteSpace(Monitor)) Monitor = "all";
        var clean = new Dictionary<string, JsonElement>();
        foreach (var def in schema.Props)
        {
            JsonElement? v = Props.TryGetValue(def.Key, out var cur) ? schema.Validate(def.Key, cur) : null;
            clean[def.Key] = v ?? def.Default.Clone();
        }
        Props = clean;
    }
}

internal sealed class SettingsStore
{
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };
    private readonly string _file;
    private readonly PropertySchema _schema;
    private readonly System.Windows.Forms.Timer _debounce = new() { Interval = 600 };
    private readonly bool _persist;
    public AppSettings Current { get; private set; }

    public SettingsStore(string file, PropertySchema schema, bool persist)
    {
        _file = file;
        _schema = schema;
        _persist = persist;
        Current = Load();
        _debounce.Tick += (_, _) => { _debounce.Stop(); SaveNow(); };
    }

    private AppSettings Load()
    {
        AppSettings s;
        try
        {
            s = File.Exists(_file) ? JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(_file)) ?? new AppSettings() : new AppSettings();
        }
        catch (Exception ex)
        {
            Log.Warn($"settings unreadable, using defaults ({ex.Message})");
            try { File.Copy(_file, _file + ".bad", true); } catch { }
            s = new AppSettings();
        }
        s.Normalize(_schema);
        return s;
    }

    public void ResetToDefaults()
    {
        var keepFirstRun = Current.FirstRunShown;
        Current = new AppSettings { FirstRunShown = keepFirstRun };
        Current.Normalize(_schema);
        SaveNow();
    }

    public void Save() { if (!_persist) return; _debounce.Stop(); _debounce.Start(); }

    public void SaveNow()
    {
        if (!_persist) return;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
            string tmp = _file + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(Current, Json));
            File.Move(tmp, _file, true);
        }
        catch (Exception ex) { Log.Error("could not save settings", ex); }
    }
}
