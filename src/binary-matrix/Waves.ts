import * as THREE from 'three';
import { wrapTime } from '../core/time';

export const WAVE_ROW = 0;
export const WAVE_COLUMN = 1;
export const WAVE_RADIAL = 2;

export interface WaveSpec {
  type: number;
  col: number;
  row: number;
  t0: number;
  speed: number;
  width: number;
  strength: number;
  /** family index, or −1 for the chromatic cyan→magenta→gold crest */
  fam: number;
  /** switches glyphs to the new data epoch once the front has passed them */
  epoch?: boolean;
  /** seconds; strength fades out over the last 35 % (default: until the front leaves the matrix) */
  life?: number;
}

const MAX_WAVES = 16;

/** Processing waves travelling through the matrix (uniform arrays, 16 slots). */
export class Waves {
  readonly uniforms = {
    uWaveA: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) },
    uWaveB: { value: Array.from({ length: MAX_WAVES }, () => new THREE.Vector4()) },
    uWaveCount: { value: 0 },
  };
  private list: (WaveSpec & { end: number })[] = [];

  add(w: WaveSpec): boolean {
    const end = w.t0 + (w.life ?? 140 / Math.max(w.speed, 1) + 0.5);
    if (this.list.length >= MAX_WAVES) {
      // replace the oldest non-epoch wave
      const i = this.list.findIndex((x) => !x.epoch);
      if (i < 0) return false;
      this.list.splice(i, 1);
    }
    this.list.push({ ...w, end });
    return true;
  }

  get count(): number {
    return this.list.length;
  }

  hasEpochWave(): boolean {
    return this.list.some((w) => w.epoch);
  }

  update(now: number): void {
    this.list = this.list.filter((w) => w.end > now);
    const A = this.uniforms.uWaveA.value;
    const B = this.uniforms.uWaveB.value;
    this.list.forEach((w, i) => {
      const life = w.end - w.t0;
      const age = now - w.t0;
      const t = Math.min(1, Math.max(0, (age - life * 0.65) / (life * 0.35)));
      const fade = w.epoch ? 1 : 1 - t * t * (3 - 2 * t);
      A[i]!.set(w.col, w.row, wrapTime(w.t0), w.type + (w.epoch ? 4 : 0));
      B[i]!.set(w.speed, w.width, w.strength * fade, w.fam);
    });
    this.uniforms.uWaveCount.value = this.list.length;
  }

  clearEpoch(): void {
    this.list = this.list.filter((w) => !w.epoch);
  }
}
