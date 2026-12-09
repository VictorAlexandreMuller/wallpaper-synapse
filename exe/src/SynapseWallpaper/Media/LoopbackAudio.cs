using System.Numerics;
using System.Runtime.InteropServices;
using Synapse.Desktop.Core;

namespace Synapse.Desktop.Media;

/// <summary>
/// Captures what the speakers play (WASAPI shared-mode loopback, no driver, no admin) and turns it
/// into the 128-value spectrum Wallpaper Engine gives web wallpapers: 64 bands for the left channel
/// followed by 64 for the right, roughly 0..1, about 30 times per second.
/// Runs on its own MTA thread; Spectrum is raised on that thread.
/// </summary>
internal sealed class LoopbackAudio : IDisposable
{
    private const int FftSize = 1024;
    private const int Bands = 64;
    private Thread? _thread;
    private volatile bool _run;
    public event Action<float[]>? Spectrum;
    public bool Running => _run;
    public string Status { get; private set; } = "parado";

    public void Start()
    {
        if (_run) return;
        _run = true;
        _thread = new Thread(Loop) { IsBackground = true, Name = "SYNAPSE audio" };
        _thread.SetApartmentState(ApartmentState.MTA);
        _thread.Start();
    }

    public void Stop()
    {
        _run = false;
        _thread?.Join(1500);
        _thread = null;
        Status = "parado";
    }

    public void Dispose() => Stop();

    private void Loop()
    {
        while (_run)
        {
            try { Capture(); }
            catch (Exception ex)
            {
                Status = "erro: " + ex.Message;
                Log.Warn($"audio loopback: {ex.Message} (retrying)");
            }
            for (int i = 0; i < 20 && _run; i++) Thread.Sleep(100); // retry after 2 s (device change, no device…)
        }
    }

    private void Capture()
    {
        var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
        Check(enumerator.GetDefaultAudioEndpoint(0 /* eRender */, 1 /* eMultimedia */, out var device));
        Check(device.GetId(out string deviceId));
        var iid = typeof(IAudioClient).GUID;
        Check(device.Activate(ref iid, 23 /* CLSCTX_ALL */, 0, out object clientObj));
        var client = (IAudioClient)clientObj;
        Check(client.GetMixFormat(out nint fmtPtr));
        try
        {
            short tag = Marshal.ReadInt16(fmtPtr, 0);
            int channels = Marshal.ReadInt16(fmtPtr, 2);
            int rate = Marshal.ReadInt32(fmtPtr, 4);
            int bits = Marshal.ReadInt16(fmtPtr, 14);
            bool isFloat = tag == 3 || (tag == unchecked((short)0xFFFE) && Marshal.PtrToStructure<Guid>(fmtPtr + 24) == new Guid("00000003-0000-0010-8000-00aa00389b71"));
            if (!(isFloat && bits == 32) && bits != 16) throw new NotSupportedException($"mix format {tag}/{bits} bit");

            Check(client.Initialize(0 /* shared */, 0x00020000 /* LOOPBACK */, 10_000_000, 0, fmtPtr, 0));
            var capIid = typeof(IAudioCaptureClient).GUID;
            Check(client.GetService(ref capIid, out object capObj));
            var capture = (IAudioCaptureClient)capObj;
            Check(client.Start());
            Status = $"capturando ({rate} Hz, {channels} canais)";
            Log.Info($"audio loopback started: {rate} Hz, {channels} ch, {(isFloat ? "float32" : "pcm16")}");

            var left = new float[FftSize * 2];
            var right = new float[FftSize * 2];
            int filled = 0;
            var window = new float[FftSize];
            for (int i = 0; i < FftSize; i++) window[i] = 0.5f * (1 - MathF.Cos(2 * MathF.PI * i / (FftSize - 1)));
            float windowSum = window.Sum();
            var edges = BandEdges(rate);
            var lastEmit = Environment.TickCount64;
            var lastPacket = Environment.TickCount64;
            var lastDeviceCheck = Environment.TickCount64;
            var output = new float[Bands * 2];

            try
            {
                while (_run)
                {
                    Thread.Sleep(10);
                    while (true)
                    {
                        int hr = capture.GetNextPacketSize(out uint packet);
                        Check(hr);
                        if (packet == 0) break;
                        Check(capture.GetBuffer(out nint data, out uint frames, out uint flags, out _, out _));
                        bool silent = (flags & 0x2) != 0;
                        for (int f = 0; f < frames; f++)
                        {
                            float l = 0, r = 0;
                            if (!silent)
                            {
                                if (isFloat)
                                {
                                    l = BitConverter.Int32BitsToSingle(Marshal.ReadInt32(data, (f * channels) * 4));
                                    r = channels > 1 ? BitConverter.Int32BitsToSingle(Marshal.ReadInt32(data, (f * channels + 1) * 4)) : l;
                                }
                                else
                                {
                                    l = Marshal.ReadInt16(data, (f * channels) * 2) / 32768f;
                                    r = channels > 1 ? Marshal.ReadInt16(data, (f * channels + 1) * 2) / 32768f : l;
                                }
                            }
                            if (filled == left.Length)
                            {
                                Array.Copy(left, FftSize, left, 0, FftSize);
                                Array.Copy(right, FftSize, right, 0, FftSize);
                                filled = FftSize;
                            }
                            left[filled] = l;
                            right[filled] = r;
                            filled++;
                        }
                        Check(capture.ReleaseBuffer(frames));
                        lastPacket = Environment.TickCount64;
                    }

                    long now = Environment.TickCount64;
                    if (now - lastEmit < 33) continue;
                    lastEmit = now;
                    if (now - lastPacket > 150 || filled < FftSize)
                    {
                        Array.Clear(output); // nothing is playing: loopback delivers no packets
                    }
                    else
                    {
                        Analyze(left, filled - FftSize, window, windowSum, edges, output, 0);
                        Analyze(right, filled - FftSize, window, windowSum, edges, output, Bands);
                    }
                    Spectrum?.Invoke((float[])output.Clone());

                    if (now - lastDeviceCheck > 3000)
                    {
                        lastDeviceCheck = now;
                        if (enumerator.GetDefaultAudioEndpoint(0, 1, out var current) == 0)
                        {
                            current.GetId(out string id);
                            Marshal.ReleaseComObject(current);
                            if (id != deviceId) { Log.Info("audio: default output device changed"); break; }
                        }
                    }
                }
            }
            finally
            {
                client.Stop();
                Marshal.ReleaseComObject(capture);
            }
        }
        finally
        {
            Marshal.FreeCoTaskMem(fmtPtr);
            Marshal.ReleaseComObject(client);
            Marshal.ReleaseComObject(device);
            Marshal.ReleaseComObject(enumerator);
        }
    }

    private static int[] BandEdges(int rate)
    {
        // 64 logarithmic bands from 30 Hz to 16 kHz mapped onto FFT bins
        var e = new int[Bands + 1];
        double binHz = (double)rate / FftSize;
        for (int b = 0; b <= Bands; b++)
        {
            double f = 30 * Math.Pow(16000.0 / 30, (double)b / Bands);
            e[b] = Math.Clamp((int)Math.Round(f / binHz), 1, FftSize / 2 - 1);
        }
        for (int b = 1; b <= Bands; b++) if (e[b] <= e[b - 1]) e[b] = Math.Min(e[b - 1] + 1, FftSize / 2);
        return e;
    }

    private static void Analyze(float[] src, int start, float[] window, float windowSum, int[] edges, float[] output, int offset)
    {
        var buf = new Complex[FftSize];
        for (int i = 0; i < FftSize; i++) buf[i] = new Complex(src[start + i] * window[i], 0);
        Fft(buf);
        for (int b = 0; b < Bands; b++)
        {
            double peak = 0;
            for (int k = edges[b]; k < Math.Max(edges[b + 1], edges[b] + 1); k++) peak = Math.Max(peak, buf[k].Magnitude);
            double amp = 2 * peak / windowSum;                 // ≈ amplitude of a sine in that band
            output[offset + b] = (float)Math.Clamp(Math.Sqrt(amp) * 1.6, 0, 1);
        }
    }

    private static void Fft(Complex[] a)
    {
        int n = a.Length;
        for (int i = 1, j = 0; i < n; i++)
        {
            int bit = n >> 1;
            for (; (j & bit) != 0; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) (a[i], a[j]) = (a[j], a[i]);
        }
        for (int len = 2; len <= n; len <<= 1)
        {
            double ang = -2 * Math.PI / len;
            var wl = new Complex(Math.Cos(ang), Math.Sin(ang));
            for (int i = 0; i < n; i += len)
            {
                var w = Complex.One;
                for (int j = 0; j < len / 2; j++)
                {
                    var u = a[i + j];
                    var v = a[i + j + len / 2] * w;
                    a[i + j] = u + v;
                    a[i + j + len / 2] = u - v;
                    w *= wl;
                }
            }
        }
    }

    private static void Check(int hr)
    {
        if (hr < 0) Marshal.ThrowExceptionForHR(hr);
    }

    // ── WASAPI COM interfaces (mmdeviceapi.h / audioclient.h) ──
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumeratorCom { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out nint devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, nint activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig] int OpenPropertyStore(int access, out nint properties);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out int state);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioClient
    {
        [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, nint format, nint sessionGuid);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, nint format, out nint closest);
        [PreserveSig] int GetMixFormat(out nint format);
        [PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(nint handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioCaptureClient
    {
        [PreserveSig] int GetBuffer(out nint data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }
}
