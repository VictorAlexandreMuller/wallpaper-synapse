import { Rng } from '../core/random';
import { clamp, smoothstep, wrapTime } from '../core/time';
import { LAYOUT } from '../layout/layout';
import type { PathAtlas } from '../optical-fibers/PathAtlas';
import type { Photons } from '../photon-system/Photons';
import type { Nexus } from '../computational-nexus/Nexus';
import type { RowState } from '../binary-matrix/RowState';
import { WAVE_COLUMN, WAVE_RADIAL, WAVE_ROW, type Waves } from '../binary-matrix/Waves';
import type { BinaryMatrix } from '../binary-matrix/BinaryMatrix';
import { Scheduler } from './Scheduler';

export interface DirectorDeps {
  atlas: PathAtlas;
  photons: Photons;
  nexus: Nexus;
  rows: RowState;
  waves: Waves;
  matrix: BinaryMatrix;
}

export interface DirectorParams {
  flowSpeed: number;
  pulseRate: number;
  pulseIntensity: number;
  eventRate: number;
  resonance: boolean;
  cascade: boolean;
  reconstruction: boolean;
}

const STREAM_FAM = [1, 2, 3];
const SPLIT_COUNTS = [2, 2, 3, 3, 3, 4, 4, 5, 6];

/**
 * Event director: the causal "brain" of SYNAPSE.
 *
 *  input packet ─▶ focal split (parallel multiplication) ─▶ photons on fibres
 *    ─▶ arrival at nexus column 0 (optional channel transfer: white flash, new colour)
 *    ─▶ hop through the 5 node columns along synapse links
 *    ─▶ packet streams into the matrix row (fast-clocked shift register) + processing wave
 *
 * plus rare events — Neural Cascade, Data Reconstruction, Quantum Resonance — and small
 * maintenance waves (column / row / group refreshes). All randomness is seeded and bounded.
 */
export class Director {
  readonly scheduler = new Scheduler();
  readonly log: string[] = [];
  params: DirectorParams = {
    flowSpeed: 1, pulseRate: 1, pulseIntensity: 1, eventRate: 1, resonance: true, cascade: true, reconstruction: true,
  };
  /** Quantum Resonance envelope 0..1 */
  resonance = 0;
  /** focal flash per stream (glow drivers), nexus haze, resonance core */
  focalFlash = [0, 0, 0];
  nexusHaze = 0;
  coreGlow = 0;
  /** extra audio-driven multiplier on pulse rate */
  audioRate = 0;

  private rng: Rng;
  private nextInput = [0, 0, 0];
  private nextMaintenance = 3;
  private nextCascade = 0;
  private nextRecon = 0;
  private nextResonance = 0;
  private resonanceStart = -1;
  private reconActiveUntil = -1;
  private cascadesActive = 0;
  private streamPkCursor = [0, 0, 0];
  private epoch = 0;

  constructor(private d: DirectorDeps, seed: number) {
    this.rng = new Rng(seed ^ 0xd1ec7);
  }

  /** Schedules the first occurrence of every timed event relative to `now`. */
  start(now: number): void {
    for (let s = 0; s < 3; s++) this.nextInput[s] = now + this.rng.range(0.1, 1.6);
    this.nextMaintenance = now + this.rng.range(2, 5);
    this.nextCascade = now + this.rng.range(12, 30);
    this.nextRecon = now + this.rng.range(35, 70);
    this.nextResonance = now + this.rng.range(75, 130);
  }

  private note(now: number, msg: string): void {
    const m = Math.floor(now / 60);
    const s = Math.floor(now % 60).toString().padStart(2, '0');
    this.log.unshift(`${m}:${s} ${msg}`);
    if (this.log.length > 6) this.log.length = 6;
  }

  get resonanceActive(): boolean {
    return this.resonanceStart >= 0;
  }

  update(now: number, dt: number): void {
    const p = this.params;
    this.scheduler.run(now);

    // ── continuous data input ──
    const rate = p.pulseRate * (1 + this.audioRate);
    if (!this.resonanceActive || now - this.resonanceStart > 7) {
      for (let s = 0; s < 3; s++) {
        if (now >= this.nextInput[s]!) {
          this.spawnInput(s, now, 1);
          this.nextInput[s] = now + this.rng.range(1.3, 3.8) / Math.max(0.05, rate);
        }
      }
    }

    // ── maintenance waves: column sweeps, row refreshes, group refreshes ──
    if (now >= this.nextMaintenance) {
      this.maintenanceWave(now);
      this.nextMaintenance = now + this.rng.range(3.5, 8.5) / Math.max(0.2, p.eventRate);
    }

    // ── rare events ──
    const er = Math.max(0.05, p.eventRate);
    if (now >= this.nextCascade) {
      if (p.cascade && !this.resonanceActive) this.triggerCascade(now);
      this.nextCascade = now + this.rng.range(20, 90) / er;
    }
    if (now >= this.nextRecon) {
      if (p.reconstruction && !this.resonanceActive) this.triggerReconstruction(now);
      this.nextRecon = now + this.rng.range(60, 180) / er;
    }
    if (now >= this.nextResonance) {
      if (p.resonance) this.triggerResonance(now);
      this.nextResonance = now + this.rng.range(180, 360) / er;
    }

    // ── envelopes ──
    this.updateResonance(now);
    const fd = Math.exp(-dt / 0.35);
    for (let s = 0; s < 3; s++) this.focalFlash[s]! *= fd;
    this.nexusHaze *= Math.exp(-dt / 1.2);
  }

  // ═════════════════════════════ data flow ═════════════════════════════

  spawnInput(s: number, now: number, intensity: number, resonanceTarget = -1): void {
    const { atlas, photons, matrix } = this.d;
    const p = this.params;
    const dur = this.rng.range(1.0, 1.45) / Math.max(0.1, p.flowSpeed);
    const inten = intensity * p.pulseIntensity;
    photons.spawn({
      path: atlas.inputPath[s]!, t0: now, duration: dur, famA: STREAM_FAM[s]!, intensity: 1.2 * inten,
      size: 0.075, trail: 0.2, width: 0.026,
    }, now);
    const k = this.streamPkCursor[s]!;
    this.streamPkCursor[s] = (k + 1) % 4;
    matrix.uniforms.uStreamPk.value[s * 4 + k]!.set(wrapTime(now), dur, Math.min(1.4, 0.9 * inten), 0);
    this.scheduler.at(now + dur, () => this.split(s, now + dur, inten, resonanceTarget));
  }

  /** Parallel multiplication at the focal point: one packet becomes N photons on N fibres. */
  private split(s: number, t: number, inten: number, resonanceTarget: number): void {
    const { atlas, photons } = this.d;
    const fibers = atlas.fibersByStream[s]!;
    if (!fibers.length) return;
    this.focalFlash[s] = Math.min(2.5, this.focalFlash[s]! + 1.1 * inten);
    const resonance = resonanceTarget > 0;
    const n = resonance ? this.rng.int(22, 30) : this.rng.pick(SPLIT_COUNTS);
    const used = new Set<number>();
    for (let i = 0; i < n; i++) {
      let f = fibers[this.rng.int(0, fibers.length - 1)]!;
      for (let g = 0; g < 4 && used.has(f); g++) f = fibers[this.rng.int(0, fibers.length - 1)]!;
      used.add(f);
      const info = atlas.fibers[f]!;
      const delay = resonance ? this.rng.range(0, 0.9) : i * this.rng.range(0.015, 0.07);
      const t0 = t + delay;
      // resonance photons are timed to converge on the nexus together
      const dur = resonance
        ? Math.max(1.5, resonanceTarget - t0 + this.rng.range(-0.12, 0.12))
        : this.rng.range(1.5, 5.0) / Math.max(0.1, this.params.flowSpeed);
      const pi = this.rng.range(0.75, 1.3) * inten;
      photons.spawn({
        path: info.path, t0, duration: dur, famA: info.family, famB: resonance ? 4 : info.family, shiftStart: 0.55,
        intensity: pi, size: this.rng.range(0.075, 0.105), trail: this.rng.range(0.16, 0.3), width: 0.024,
      }, t0);
      this.scheduler.at(t0 + dur, () => this.arrive(info.row, info.family, pi, t0 + dur, resonance));
    }
  }

  /** A photon reaches nexus column 0 at `row`. */
  private arrive(row: number, fam: number, inten: number, t: number, resonance: boolean): void {
    const { nexus, rows } = this.d;
    rows.energize(row, 0.45 * inten, fam);
    if (resonance) {
      nexus.activate(row, 0, t, 4, 1.0, 0.3);
      return;
    }
    const transfer = this.rng.chance(0.18);
    const outFam = transfer ? this.rng.pick(STREAM_FAM.filter((f) => f !== fam)) : fam;
    nexus.activate(row, 0, t, fam, 1.0 * inten, transfer ? 1.0 : 0.15);
    this.propagate(row, 0, fam, outFam, t, inten, 0.07, () => true);
  }

  /** Hop node-to-node from column c to the last column, then into the matrix. */
  private propagate(
    r: number, c: number, famIn: number, famOut: number, t: number, inten: number, hop: number,
    onEnter: (row: number) => boolean,
  ): void {
    const { atlas, photons, nexus, rows, waves } = this.d;
    if (c >= nexus.cols - 1) {
      const path = atlas.link(nexus.cols - 1, r, 0);
      const d = hop * 1.3;
      photons.spawn({ path, t0: t, duration: d, famA: famOut, intensity: 0.9 * inten, size: 0.04, trail: 0.5, width: 0.016 }, t);
      this.scheduler.at(t + d, () => {
        if (!onEnter(r)) return;
        rows.inject(r, this.rng.int(3, 8), famOut, t + d);
        rows.energize(r, 0.75 * inten, famOut);
        if (this.rng.chance(0.55)) {
          waves.add({ type: WAVE_ROW, col: 0, row: r, t0: t + d, speed: 30, width: 2.4, strength: 0.75 * inten, fam: famOut, life: 1.5 });
        }
      });
      return;
    }
    const dr = this.rng.chance(0.22) ? (this.rng.chance(0.5) ? 1 : -1) : 0;
    const r2 = clamp(r + dr, 0, LAYOUT.rows - 1);
    const path = atlas.link(c, r, r2 - r);
    const fa = c === 0 ? famIn : famOut;
    photons.spawn({
      path, t0: t, duration: hop, famA: fa, famB: famOut, shiftStart: 0.1, intensity: 0.8 * inten, size: 0.035, trail: 0.6, width: 0.014,
    }, t);
    this.scheduler.at(t + hop, () => {
      nexus.activate(r2, c + 1, t + hop, famOut, 0.9 * inten, 0);
      this.propagate(r2, c + 1, famIn, famOut, t + hop, inten * 0.97, hop, onEnter);
    });
  }

  private maintenanceWave(now: number): void {
    const { waves } = this.d;
    const kind = this.rng.next();
    const fam = this.rng.pick([0, 0, 1, 5, 5]);
    if (kind < 0.38) {
      waves.add({ type: WAVE_COLUMN, col: this.rng.range(4, 58), row: this.rng.chance(0.5) ? -2 : LAYOUT.rows + 1, t0: now, speed: 26, width: 2.2, strength: 0.55, fam, life: 2.6 });
    } else if (kind < 0.72) {
      waves.add({ type: WAVE_RADIAL, col: this.rng.range(3, 45), row: this.rng.range(2, LAYOUT.rows - 3), t0: now, speed: 5.5, width: 1.4, strength: 0.7, fam, life: 1.6 });
    } else {
      waves.add({ type: WAVE_ROW, col: -1, row: this.rng.int(0, LAYOUT.rows - 1), t0: now, speed: 22, width: 3, strength: 0.45, fam, life: 3.2 });
    }
  }

  // ═════════════════════════════ Neural Cascade ═════════════════════════════

  triggerCascade(now: number, r0?: number, c0?: number): void {
    if (this.cascadesActive >= 2) return;
    const { nexus, rows, atlas, photons, waves } = this.d;
    this.cascadesActive++;
    const fam = this.rng.pick(STREAM_FAM);
    const start = { r: r0 ?? this.rng.int(4, LAYOUT.rows - 5), c: c0 ?? 0 };
    const visited = new Set<number>();
    let budget = 46;
    let pending = 0;
    this.note(now, `neural cascade @row ${start.r}`);
    this.nexusHaze = 1;

    const backprop = (r: number, t: number) => {
      const list = atlas.fibersByRow[r] ?? [];
      for (let i = 0; i < Math.min(2, list.length); i++) {
        const f = atlas.fibers[list[this.rng.int(0, list.length - 1)]!]!;
        const d = this.rng.range(2.4, 3.8) / Math.max(0.1, this.params.flowSpeed);
        photons.spawn({ path: f.path, t0: t, duration: d, famA: fam, famB: f.family, shiftStart: 0.4, intensity: 0.55, size: 0.06, trail: 0.22, width: 0.02, reverse: true }, t);
      }
    };

    const visit = (r: number, c: number, t: number, depth: number) => {
      const key = c * 1000 + r;
      if (visited.has(key) || budget <= 0) return;
      visited.add(key);
      budget--;
      pending++;
      this.scheduler.at(t, () => {
        pending--;
        nexus.activate(r, c, t, fam, 1.5, depth === 0 ? 1 : 0.25);
        rows.energize(r, 1.0, fam);
        if (depth === 0) backprop(r, t);
        if (c < nexus.cols - 1) {
          const branches = depth < 2 ? this.rng.int(2, 3) : this.rng.chance(0.65) ? 1 : this.rng.int(1, 2);
          const drs = shuffle([-2, -1, 0, 1, 2], this.rng).slice(0, branches);
          for (const dr of drs) {
            const r2 = clamp(r + dr, 0, LAYOUT.rows - 1);
            const delay = this.rng.range(0.09, 0.17);
            photons.spawn({ path: atlas.link(c, r, r2 - r), t0: t, duration: delay, famA: fam, intensity: 1.1, size: 0.04, trail: 0.7, width: 0.016 }, t);
            visit(r2, c + 1, t + delay, depth + 1);
          }
        } else {
          // last column: data enters the matrix, then the activation spreads along the column
          const d = 0.1;
          photons.spawn({ path: atlas.link(c, r, 0), t0: t, duration: d, famA: fam, intensity: 1.0, size: 0.04, trail: 0.5, width: 0.016 }, t);
          this.scheduler.at(t + d, () => {
            rows.inject(r, this.rng.int(2, 4), fam, t + d);
            waves.add({ type: WAVE_ROW, col: 0, row: r, t0: t + d, speed: 24, width: 2.6, strength: 1.0, fam, life: 2.2 });
          });
          if (this.rng.chance(0.3)) backprop(r, t);
          for (const dr of [-1, 1]) {
            if (this.rng.chance(0.42)) visit(clamp(r + dr, 0, LAYOUT.rows - 1), c, t + this.rng.range(0.12, 0.2), depth + 1);
          }
        }
        if (pending === 0) this.cascadesActive = Math.max(0, this.cascadesActive - 1);
      });
    };
    visit(start.r, start.c, now, 0);
  }

  // ═════════════════════════════ Data Reconstruction ═════════════════════════════

  triggerReconstruction(now: number): void {
    if (now < this.reconActiveUntil) return;
    const { rows, matrix } = this.d;
    const nr = this.rng.int(4, 6);
    const nc = this.rng.int(6, 10);
    const row0 = this.rng.int(2, LAYOUT.rows - nr - 2);
    const col0 = this.rng.int(3, 27 - nc);
    const t0 = now + 0.3;
    const dur = this.rng.range(3.0, 3.8);
    const tEnd = t0 + dur;
    rows.freeze(row0, row0 + nr - 1, tEnd + 0.05);
    const u = matrix.uniforms;
    u.uReconA.value.set(row0, col0, nr, nc);
    u.uReconB.value.set(wrapTime(t0), dur, wrapTime(tEnd), 1);
    this.reconActiveUntil = tEnd + 0.1;
    this.note(now, `data reconstruction ${nr}×${nc}`);
    this.scheduler.at(tEnd, () => {
      for (let r = row0; r < row0 + nr; r++) rows.placeAt(r, col0, nc, 0, tEnd);
      u.uReconB.value.w = 0;
    });
  }

  // ═════════════════════════════ Quantum Resonance ═════════════════════════════

  triggerResonance(now: number): void {
    if (this.resonanceActive) return;
    const { nexus, waves, matrix } = this.d;
    this.resonanceStart = now;
    this.note(now, 'QUANTUM RESONANCE');
    const tc = now + 4.2;
    // three channels fire together; their packets split into dozens of photons
    // whose durations are solved so that they converge on the nexus at tc
    for (let s = 0; s < 3; s++) {
      const t = now + 0.3 + s * 0.08;
      this.scheduler.at(t, () => this.spawnInput(s, t, 1.5, tc));
    }
    // convergence: nexus sweep from the centre rows outward in white light
    this.scheduler.at(tc, () => {
      this.nexusHaze = 1.6;
      const mid = (LAYOUT.rows - 1) / 2;
      for (let r = 0; r < LAYOUT.rows; r++) {
        for (let c = 0; c < nexus.cols; c++) {
          const tt = tc + Math.abs(r - mid) * 0.012 + c * 0.035;
          this.scheduler.at(tt, () => nexus.activate(r, c, tt, 4, 1.1, 0.3));
        }
      }
    });
    // chromatic wave re-writes the whole matrix (new data epoch behind the front)
    const tw = tc + 0.35;
    this.scheduler.at(tw, () => {
      const u = matrix.uniforms;
      u.uPrevEpoch.value = this.epoch;
      this.epoch = (this.epoch + 1) % 997;
      u.uDataEpoch.value = this.epoch;
      waves.add({ type: WAVE_RADIAL, col: -3, row: (LAYOUT.rows - 1) / 2, t0: tw, speed: 15, width: 3.6, strength: 1.35, fam: -1, epoch: true, life: 9 });
    });
    this.scheduler.at(now + 11.6, () => {
      matrix.uniforms.uPrevEpoch.value = this.epoch;
      waves.clearEpoch();
      this.resonanceStart = -1;
    });
  }

  private updateResonance(now: number): void {
    if (!this.resonanceActive) {
      this.resonance *= 0.9;
      this.coreGlow *= 0.9;
      return;
    }
    const t = now - this.resonanceStart;
    const rise = 0.35 * smoothstep(0, 2.2, t) + 0.65 * smoothstep(2.6, 4.4, t);
    const fall = 1 - smoothstep(5.4, 10.5, t);
    this.resonance = clamp(rise * fall, 0, 1);
    this.coreGlow = smoothstep(3.9, 4.5, t) * (1 - smoothstep(4.8, 8.5, t));
  }

  // ═════════════════════════════ interaction ═════════════════════════════

  /** User click mapped to the table plane. */
  interact(x: number, z: number, now: number): void {
    const { waves, rows } = this.d;
    const r = clamp(Math.round((z - LAYOUT.rowZ0) / LAYOUT.rowPitch), 0, LAYOUT.rows - 1);
    if (x > LAYOUT.matrixX0 - 0.3) {
      const col = (x - LAYOUT.matrixX0) / LAYOUT.colPitch;
      const fam = this.rng.pick([1, 2, 3, 5]);
      waves.add({ type: WAVE_RADIAL, col, row: r, t0: now, speed: 9, width: 1.8, strength: 1.2, fam, life: 3 });
      rows.energize(r, 0.8, fam);
    } else if (x > LAYOUT.fiberEndX - 1.2) {
      const c = clamp(Math.round(((x - LAYOUT.nodeCols[0]) / (LAYOUT.nodeCols[4] - LAYOUT.nodeCols[0])) * 4), 0, 4);
      this.triggerCascade(now, r, c);
    } else {
      let best = 0;
      for (let s = 1; s < 3; s++) if (Math.abs(z - LAYOUT.streamZ[s]) < Math.abs(z - LAYOUT.streamZ[best]!)) best = s;
      this.spawnInput(best, now, 1.3);
      this.scheduler.at(now + 0.25, () => this.spawnInput(best, now + 0.25, 1.0));
    }
  }

  reset(now: number): void {
    this.scheduler.clear();
    this.resonanceStart = -1;
    this.resonance = 0;
    this.cascadesActive = 0;
    this.reconActiveUntil = -1;
    this.d.matrix.uniforms.uReconB.value.w = 0;
    this.start(now);
  }
}

function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
