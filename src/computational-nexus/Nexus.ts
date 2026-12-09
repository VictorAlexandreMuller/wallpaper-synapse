import * as THREE from 'three';
import { SHADERS } from '../shaders/library';
import { emissiveMaterial, LAYER_EMISSIVE, type Globals } from '../renderer/globals';
import { LAYOUT, rowZ } from '../layout/layout';
import { Rng } from '../core/random';
import { wrapTime } from '../core/time';

/** Per-column family distribution observed in the reference dot columns. */
const COLUMN_FAMILIES: [number, number][][] = [
  // [family, weight]: 0 blue · 1 cyan · 2 magenta · 3 gold · 4 white
  [[3, 0.36], [1, 0.26], [2, 0.22], [0, 0.16]],
  [[1, 0.4], [3, 0.3], [0, 0.2], [2, 0.1]],
  [[1, 0.34], [3, 0.3], [4, 0.12], [2, 0.12], [0, 0.12]],
  [[2, 0.34], [0, 0.26], [3, 0.24], [1, 0.16]],
  [[1, 0.42], [0, 0.4], [2, 0.1], [3, 0.08]],
];

/**
 * Computational Nexus: 5 columns × rows of luminous nodes. Each node keeps a decaying
 * activation state (written to an instanced attribute only when it changes).
 */
export class Nexus {
  readonly mesh: THREE.Mesh;
  readonly cols = LAYOUT.nodeCols.length;
  readonly rows = LAYOUT.rows;
  readonly count: number;
  readonly uniforms = { uNodeGain: { value: 1 }, uRows: { value: LAYOUT.rows as number } };
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;
  private act: THREE.InstancedBufferAttribute;
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  /** last activation time per node (unwrapped) — used by the cascade logic */
  readonly lastAct: Float64Array;
  readonly family: Uint8Array;

  constructor(globals: Globals, seed: number) {
    this.count = this.cols * this.rows;
    this.lastAct = new Float64Array(this.count).fill(-1e9);
    this.family = new Uint8Array(this.count);
    const rng = new Rng(seed ^ 0x7e11a);
    const aPos = new Float32Array(this.count * 3);
    const aBase = new Float32Array(this.count * 4);
    const aAct = new Float32Array(this.count * 4);
    for (let c = 0; c < this.cols; c++) {
      for (let r = 0; r < this.rows; r++) {
        const i = c * this.rows + r;
        aPos.set([LAYOUT.nodeCols[c]! + rng.range(-0.012, 0.012), LAYOUT.nodeY, rowZ(r)], i * 3);
        const fam = pickWeighted(COLUMN_FAMILIES[c]!, rng);
        this.family[i] = fam;
        const tiny = rng.chance(0.18);
        const size = tiny ? rng.range(0.014, 0.022) : rng.range(0.03, 0.062) * (c === 2 ? 1.12 : 1);
        const inten = tiny ? rng.range(0.25, 0.5) : rng.range(0.55, 1.25);
        aBase.set([fam, size, inten, rng.next()], i * 4);
        aAct.set([-9999, 0, fam, 0], i * 4);
      }
    }
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute('aPos', new THREE.InstancedBufferAttribute(aPos, 3));
    this.geometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(aBase, 4));
    this.act = new THREE.InstancedBufferAttribute(aAct, 4);
    this.act.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aAct', this.act);
    this.geometry.instanceCount = this.count;
    this.material = emissiveMaterial(SHADERS.node, { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_EMISSIVE);
    this.mesh.renderOrder = 30;
  }

  index(r: number, c: number): number {
    return c * this.rows + r;
  }

  position(r: number, c: number): [number, number, number] {
    return [LAYOUT.nodeCols[c]!, LAYOUT.nodeY, rowZ(r)];
  }

  activate(r: number, c: number, now: number, family: number, strength: number, white = 0): void {
    if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) return;
    const i = this.index(r, c);
    const a = this.act.array as Float32Array;
    // keep the stronger of an ongoing activation and the new one
    const prevAge = now - this.lastAct[i]!;
    const prevK = a[i * 4 + 1]! * Math.exp(-Math.max(prevAge, 0) / 0.42);
    a[i * 4] = wrapTime(now);
    a[i * 4 + 1] = Math.min(2.5, Math.max(strength, prevK + strength * 0.5));
    a[i * 4 + 2] = family;
    a[i * 4 + 3] = white;
    this.lastAct[i] = now;
    if (i < this.dirtyMin) this.dirtyMin = i;
    if (i > this.dirtyMax) this.dirtyMax = i;
  }

  flush(): void {
    if (this.dirtyMax < 0) return;
    this.act.clearUpdateRanges();
    this.act.addUpdateRange(this.dirtyMin * 4, (this.dirtyMax - this.dirtyMin + 1) * 4);
    this.act.needsUpdate = true;
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

function pickWeighted(list: [number, number][], rng: Rng): number {
  let t = rng.next();
  for (const [v, w] of list) {
    t -= w;
    if (t <= 0) return v;
  }
  return list[list.length - 1]![0];
}
