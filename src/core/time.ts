/**
 * Time model.
 *
 * Wallpapers run for days. A float32 shader clock loses millisecond precision after a few
 * hours, so every clock sent to the GPU is wrapped to PERIOD seconds (ulp ≈ 0.5 ms).
 * All periodic shader motion uses frequencies quantized to k / PERIOD so the wrap is seamless,
 * and every hash "epoch" is taken modulo (rate · PERIOD) so it is seamless too.
 * CPU state (events, schedulers) runs on an unwrapped double-precision clock.
 */
export const PERIOD = 4096;

/** Quantize a frequency (Hz) so that freq · PERIOD is an integer (seamless at wrap). */
export function quantizeHz(hz: number): number {
  return Math.max(1, Math.round(hz * PERIOD)) / PERIOD;
}

/** Wrap an unwrapped time to the shader clock domain. */
export function wrapTime(t: number): number {
  const w = t % PERIOD;
  return w < 0 ? w + PERIOD : w;
}

/** Accumulating wrapped clock whose rate can change smoothly (flow speed, glyph rate…). */
export class RateClock {
  value = 0;
  advance(dt: number, rate: number): void {
    this.value += dt * rate;
    if (this.value >= PERIOD) this.value -= PERIOD;
  }
}

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const smootherstep = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
/** Frame-rate independent exponential approach factor. */
export const damp = (dt: number, tau: number): number => 1 - Math.exp(-dt / Math.max(1e-4, tau));
