import * as THREE from 'three';
import { LAYOUT, rowZ } from '../layout/layout';
import { Rng } from '../core/random';
import { quantizeHz } from '../core/time';

/** Kinds stored in texel0.w */
export const PATH_FIBER = 0;
export const PATH_INPUT = 1;
export const PATH_SYNAPSE = 2;

export interface FiberInfo {
  path: number;
  stream: number;
  row: number;
  family: number;
  width: number;
  intensity: number;
  sourceDim: number;
}

/**
 * Builds every curve of the architecture into one float texture (4 texels per path):
 *   [0, F)              optical fibres (stream → nexus row)
 *   [F, F+3)            input channels (monolith → focal point)
 *   [F+3, …)            synapse links between nexus columns (+ last column → matrix entry)
 */
export class PathAtlas {
  readonly texture: THREE.DataTexture;
  readonly capacity: number;
  fibers: FiberInfo[] = [];
  fibersByStream: number[][] = [[], [], []];
  fibersByRow: number[][] = [];
  inputPath: number[] = [];
  /** synapse[c][r][dr+2] → path index for node (r,c) → (r+dr, c+1); c = 0..3; c = 4 → matrix entry */
  synapse: number[][][] = [];
  count = 0;
  private data: Float32Array;

  constructor(capacity = 2048) {
    this.capacity = capacity;
    this.data = new Float32Array(4 * 4 * capacity);
    this.texture = new THREE.DataTexture(this.data, 4, capacity, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  private write(
    i: number,
    p0: number[], p1: number[], p2: number[], p3: number[],
    kind: number, amp: number, freq: number, phase: number,
  ) {
    const o = i * 16;
    const d = this.data;
    d[o] = p0[0]!; d[o + 1] = p0[1]!; d[o + 2] = p0[2]!; d[o + 3] = kind;
    d[o + 4] = p1[0]!; d[o + 5] = p1[1]!; d[o + 6] = p1[2]!; d[o + 7] = amp;
    d[o + 8] = p2[0]!; d[o + 9] = p2[1]!; d[o + 10] = p2[2]!; d[o + 11] = freq;
    d[o + 12] = p3[0]!; d[o + 13] = p3[1]!; d[o + 14] = p3[2]!; d[o + 15] = phase;
  }

  build(fiberCount: number, seed: number): void {
    const rng = new Rng(seed ^ 0x51f1b3);
    const R = LAYOUT.rows;
    this.fibers = [];
    this.fibersByStream = [[], [], []];
    this.fibersByRow = Array.from({ length: R }, () => []);
    let idx = 0;

    // ── optical fibres ──
    const perStream = Math.max(8, Math.round(fiberCount / 3));
    const dx = LAYOUT.fiberEndX - LAYOUT.focalX;
    const families = [1, 2, 3];
    for (let s = 0; s < 3; s++) {
      const src = [LAYOUT.focalX, LAYOUT.streamY[s], LAYOUT.streamZ[s]];
      for (let j = 0; j < perStream; j++) {
        const f = perStream === 1 ? 0.5 : j / (perStream - 1);
        // distribute targets evenly over rows, offset per stream so rows share endpoints
        const rowF = f * (R - 1);
        const row = Math.min(R - 1, Math.max(0, Math.round(rowF)));
        const jitter = perStream > R ? (rowF - row) * LAYOUT.rowPitch * 0.9 : rng.range(-0.012, 0.012);
        const end = [LAYOUT.fiberEndX, LAYOUT.fiberEndY, rowZ(row) + jitter];
        const k1 = rng.range(0.3, 0.46);
        const k2 = rng.range(0.42, 0.58);
        const lift = rng.range(-0.18, 0.32);
        const p1 = [src[0]! + dx * k1, src[1]! + lift * 0.4, src[2]! + rng.range(-0.05, 0.05)];
        const p2 = [end[0]! - dx * k2, end[1]! + Math.max(0, lift + rng.range(0.0, 0.45)), end[2]!];
        const amp = rng.range(0.045, 0.11);
        const freq = quantizeHz(1 / rng.range(15, 40));
        this.write(idx, src, p1, p2, end, PATH_FIBER, amp, freq, rng.range(0, Math.PI * 2));
        const info: FiberInfo = {
          path: idx,
          stream: s,
          row,
          family: families[s]!,
          width: rng.range(0.014, 0.024),
          intensity: rng.range(0.55, 1.15) * (s === 1 ? 1.0 : 1.0),
          sourceDim: 0.32,
        };
        this.fibers.push(info);
        this.fibersByStream[s]!.push(idx);
        this.fibersByRow[row]!.push(idx);
        idx++;
      }
    }

    // ── input channels (straight, very slight breathing) ──
    this.inputPath = [];
    for (let s = 0; s < 3; s++) {
      const a = [LAYOUT.streamX0, LAYOUT.streamY[s], LAYOUT.streamZ[s]];
      const b = [LAYOUT.focalX, LAYOUT.streamY[s], LAYOUT.streamZ[s]];
      const l = b[0]! - a[0]!;
      this.write(idx, a, [a[0]! + l / 3, a[1]!, a[2]!], [a[0]! + (2 * l) / 3, a[1]!, a[2]!], b, PATH_INPUT, 0, quantizeHz(0.03), 0);
      this.inputPath.push(idx++);
    }

    // ── synapses ──
    this.synapse = [];
    const cols = LAYOUT.nodeCols;
    for (let c = 0; c < cols.length; c++) {
      const perRow: number[][] = [];
      for (let r = 0; r < R; r++) {
        const links: number[] = [];
        if (c < cols.length - 1) {
          for (let dr = -2; dr <= 2; dr++) {
            const r2 = Math.min(R - 1, Math.max(0, r + dr));
            const a = [cols[c]!, LAYOUT.nodeY, rowZ(r)];
            const b = [cols[c + 1]!, LAYOUT.nodeY, rowZ(r2)];
            const h = 0.05 + Math.abs(dr) * 0.03;
            const l = b[0]! - a[0]!;
            this.write(idx, a, [a[0]! + l * 0.35, a[1]! + h, a[2]!], [b[0]! - l * 0.35, b[1]! + h, b[2]!], b, PATH_SYNAPSE, 0, quantizeHz(0.05), 0);
            links.push(idx++);
          }
        } else {
          // last column → first matrix cell of the row
          const a = [cols[c]!, LAYOUT.nodeY, rowZ(r)];
          const b = [LAYOUT.matrixX0 - LAYOUT.colPitch * 0.5, LAYOUT.layerY[0], rowZ(r)];
          const l = b[0]! - a[0]!;
          this.write(idx, a, [a[0]! + l * 0.33, a[1]!, a[2]!], [b[0]! - l * 0.33, b[1]!, b[2]!], b, PATH_SYNAPSE, 0, quantizeHz(0.05), 0);
          links.push(idx++);
        }
        perRow.push(links);
      }
      this.synapse.push(perRow);
    }

    if (idx > this.capacity) throw new Error(`PathAtlas overflow: ${idx} > ${this.capacity}`);
    this.count = idx;
    this.texture.needsUpdate = true;
  }

  /** Path from node (r, c) to node (r + dr, c + 1), dr ∈ [−2, 2]; c = 4 → matrix entry. */
  link(c: number, r: number, dr: number): number {
    const perRow = this.synapse[c]![r]!;
    return perRow.length === 1 ? perRow[0]! : perRow[dr + 2]!;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
