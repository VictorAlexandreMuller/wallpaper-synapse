/**
 * Audio reactivity via Wallpaper Engine's wallpaperRegisterAudioListener (128 linear
 * levels ≈30×/s: 0–63 left, 64–127 right, bass → treble). Bands are normalised against a
 * slowly adapting peak, smoothed with fast attack / slow release, and fall back to zero
 * when no data has arrived for 0.5 s. Disabled by default; never a "music visualiser":
 * the outputs only gently modulate pulse rate, fibre glow, node intensity and particles.
 */
export class AudioReactivity {
  enabled = false;
  sensitivity = 1;
  bass = 0;
  mid = 0;
  high = 0;
  level = 0;
  private raw = [0, 0, 0];
  private peak = 0.15;
  private lastData = -1;

  receive(samples: number[], now: number): void {
    if (!this.enabled || !samples || samples.length < 128) return;
    const band = (a: number, b: number) => {
      let s = 0;
      for (let i = a; i < b; i++) s += Math.min(samples[i]!, 1.5) + Math.min(samples[i + 64]!, 1.5);
      return s / ((b - a) * 2);
    };
    const b = band(0, 6);
    const m = band(6, 28);
    const h = band(28, 64);
    const mx = Math.max(b, m, h);
    this.peak = Math.max(this.peak * 0.995, mx, 0.05);
    this.raw = [b / this.peak, m / this.peak, h / this.peak];
    this.lastData = now;
  }

  update(now: number, dt: number): void {
    const stale = !this.enabled || now - this.lastData > 0.5;
    const target = stale ? [0, 0, 0] : this.raw.map((v) => Math.min(1.5, v * this.sensitivity * 0.8));
    const k = (cur: number, t: number) => {
      const tau = t > cur ? 0.06 : 0.45;
      return cur + (t - cur) * (1 - Math.exp(-dt / tau));
    };
    this.bass = k(this.bass, target[0]!);
    this.mid = k(this.mid, target[1]!);
    this.high = k(this.high, target[2]!);
    this.level = (this.bass + this.mid + this.high) / 3;
  }
}
