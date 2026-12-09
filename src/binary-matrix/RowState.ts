import * as THREE from 'three';
import { LAYOUT } from '../layout/layout';
import { Rng } from '../core/random';
import { wrapTime } from '../core/time';

interface Packet {
  /** Unwrapped logical start index (rel = L − start). */
  start: number;
  len: number;
  fam: number;
  birth: number;
  insertShift: number;
}

interface Row {
  shift: number;
  tickTime: number;
  tickDur: number;
  nextTick: number;
  pendingFast: number;
  energy: number;
  energyFam: number;
  freezeUntil: number;
  packets: (Packet | null)[];
  packetCursor: number;
}

export const ROW_TEXELS = 6;

/**
 * Each matrix row is a shift register clocked independently on the CPU (aperiodic,
 * seeded intervals). Arriving data "fast-clocks" the row so new packets stream in from
 * the nexus side and push older data toward dissipation. State is uploaded each frame
 * as a small float texture (6 texels × rows) read by glyphs, fibres and nodes.
 */
export class RowState {
  readonly texture: THREE.DataTexture;
  readonly rows: Row[] = [];
  private data: Float32Array;
  private rng: Rng;

  constructor(seed: number) {
    const R = LAYOUT.rows;
    this.rng = new Rng(seed ^ 0x2aa3);
    this.data = new Float32Array(ROW_TEXELS * 4 * R);
    this.texture = new THREE.DataTexture(this.data, ROW_TEXELS, R, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    for (let r = 0; r < R; r++) {
      this.rows.push({
        shift: Math.floor(this.rng.range(0, 4000)),
        tickTime: -10,
        tickDur: 0.2,
        nextTick: this.rng.range(0.2, 3.0),
        pendingFast: 0,
        energy: 0,
        energyFam: 1,
        freezeUntil: -1,
        packets: [null, null, null, null],
        packetCursor: 0,
      });
    }
    this.write();
  }

  /** Inject a packet of `len` chars that streams in through `len` fast clock ticks. */
  inject(r: number, len: number, fam: number, now: number): void {
    const row = this.rows[r];
    if (!row) return;
    const shiftAfter = row.shift + row.pendingFast + len;
    const p: Packet = { start: -shiftAfter, len, fam, birth: now, insertShift: row.shift };
    this.storePacket(row, p);
    row.pendingFast += len;
    if (row.nextTick > now + 0.06) row.nextTick = now + 0.03;
  }

  /** Place an already-visible packet at matrix columns [col0, col0+len) (reconstruction). */
  placeAt(r: number, col0: number, len: number, fam: number, birth: number): void {
    const row = this.rows[r];
    if (!row) return;
    this.storePacket(row, { start: col0 - row.shift, len, fam, birth, insertShift: row.shift });
  }

  private storePacket(row: Row, p: Packet): void {
    // reuse an expired slot first, else overwrite round-robin
    let slot = row.packets.findIndex((q) => q === null);
    if (slot < 0) {
      slot = row.packetCursor;
      row.packetCursor = (row.packetCursor + 1) % row.packets.length;
    }
    row.packets[slot] = p;
  }

  energize(r: number, amount: number, fam: number): void {
    const row = this.rows[r];
    if (!row) return;
    if (amount > row.energy * 0.6) row.energyFam = fam;
    row.energy = Math.min(1.6, Math.max(row.energy, amount));
  }

  freeze(r0: number, r1: number, until: number): void {
    for (let r = Math.max(0, r0); r <= Math.min(this.rows.length - 1, r1); r++) {
      this.rows[r]!.freezeUntil = Math.max(this.rows[r]!.freezeUntil, until);
    }
  }

  update(now: number, dt: number, flowSpeed: number): void {
    const decay = Math.exp(-dt / 0.9);
    const maxCol = 100;
    for (const row of this.rows) {
      row.energy *= decay;
      if (now < row.freezeUntil) {
        if (row.nextTick < row.freezeUntil) row.nextTick = row.freezeUntil + this.rng.range(0.05, 0.4);
        continue;
      }
      // catch up at most a few ticks per frame (after a pause we simply resynchronise)
      let guard = 0;
      while (now >= row.nextTick && guard++ < 4) {
        row.shift++;
        row.tickTime = row.nextTick;
        if (row.pendingFast > 0) {
          row.pendingFast--;
          const interval = 0.075;
          row.tickDur = 0.065;
          row.nextTick += interval;
        } else {
          const interval = this.rng.range(0.7, 3.2) / Math.max(0.1, flowSpeed);
          row.tickDur = Math.min(0.22, interval * 0.6);
          row.nextTick += interval;
        }
      }
      if (now > row.nextTick + 2) row.nextTick = now + this.rng.range(0.1, 1.0);
      // expire packets that have flowed past the end of the matrix
      for (let k = 0; k < row.packets.length; k++) {
        const p = row.packets[k];
        if (p && p.start + row.shift > maxCol) row.packets[k] = null;
      }
    }
    this.write();
  }

  private write(): void {
    const d = this.data;
    const W = ROW_TEXELS * 4;
    this.rows.forEach((row, r) => {
      const o = r * W;
      d[o] = mod(row.shift, 4096);
      d[o + 1] = wrapTime(row.tickTime);
      d[o + 2] = row.tickDur;
      d[o + 3] = row.energy;
      d[o + 4] = row.energyFam;
      d[o + 5] = 0;
      d[o + 6] = 0;
      d[o + 7] = 0;
      for (let k = 0; k < 4; k++) {
        const p = row.packets[k];
        const q = o + 8 + k * 4;
        if (p) {
          d[q] = mod(p.start, 4096);
          d[q + 1] = p.len;
          d[q + 2] = p.fam;
          d[q + 3] = wrapTime(p.birth);
        } else {
          d[q] = 0;
          d[q + 1] = 0;
          d[q + 2] = 0;
          d[q + 3] = 0;
        }
      }
    });
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

function mod(a: number, m: number): number {
  const r = a % m;
  return r < 0 ? r + m : r;
}
