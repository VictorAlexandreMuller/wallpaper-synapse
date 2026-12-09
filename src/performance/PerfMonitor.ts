/**
 * Frame-time monitor: EMA + rolling percentiles of the presented frame interval and of the
 * CPU time spent in update+submit. Drives adaptive resolution (never in World Championship).
 */
export class PerfMonitor {
  private intervals: number[] = [];
  private cpu: number[] = [];
  emaInterval = 16.7;
  emaCpu = 2;
  fps = 60;
  private lastPresent = -1;
  private overBudgetSince = -1;
  private underBudgetSince = -1;
  private lastChange = 0;

  present(nowMs: number, cpuMs: number): void {
    if (this.lastPresent >= 0) {
      const dt = nowMs - this.lastPresent;
      if (dt > 0 && dt < 1000) {
        this.intervals.push(dt);
        if (this.intervals.length > 240) this.intervals.shift();
        this.emaInterval += (dt - this.emaInterval) * 0.05;
        this.fps = 1000 / this.emaInterval;
      }
    }
    this.cpu.push(cpuMs);
    if (this.cpu.length > 240) this.cpu.shift();
    this.emaCpu += (cpuMs - this.emaCpu) * 0.05;
    this.lastPresent = nowMs;
  }

  /** Resets interval tracking (after pauses, resizes, etc.). */
  resync(): void {
    this.lastPresent = -1;
  }

  percentile(p: number): number {
    if (!this.intervals.length) return 0;
    const s = [...this.intervals].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
  }

  /**
   * Returns −1 (scale down), +1 (scale up) or 0. `targetMs` is the frame budget for the
   * current FPS target. Requires sustained evidence and a cool-down between changes.
   */
  adapt(nowS: number, targetMs: number): -1 | 0 | 1 {
    if (nowS - this.lastChange < 6) return 0;
    const avg = this.emaInterval;
    if (avg > targetMs * 1.22) {
      if (this.overBudgetSince < 0) this.overBudgetSince = nowS;
      this.underBudgetSince = -1;
      if (nowS - this.overBudgetSince > 4) {
        this.lastChange = nowS;
        this.overBudgetSince = -1;
        return -1;
      }
    } else if (avg < targetMs * 1.04) {
      if (this.underBudgetSince < 0) this.underBudgetSince = nowS;
      this.overBudgetSince = -1;
      if (nowS - this.underBudgetSince > 12) {
        this.lastChange = nowS;
        this.underBudgetSince = -1;
        return 1;
      }
    } else {
      this.overBudgetSince = -1;
      this.underBudgetSince = -1;
    }
    return 0;
  }
}
