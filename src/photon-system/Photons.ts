import * as THREE from 'three';
import { SHADERS } from '../shaders/library';
import { emissiveMaterial, LAYER_EMISSIVE, type Globals } from '../renderer/globals';
import { wrapTime } from '../core/time';
import { hash01 } from '../core/random';

export interface PhotonSpec {
  path: number;
  /** Unwrapped simulation start time. */
  t0: number;
  duration: number;
  famA: number;
  famB?: number;
  /** Progress (0..1) at which the colour starts shifting from famA to famB. */
  shiftStart?: number;
  intensity: number;
  /** Head size in world units. */
  size: number;
  /** Trail length as a fraction of the path. */
  trail: number;
  /** Trail base width in world units. */
  width?: number;
  reverse?: boolean;
  easeOut?: boolean;
}

/**
 * GPU photon pool. Each photon costs 12 floats written once at spawn; position, trail,
 * colour shift, arrival and fade are all evaluated in the shaders from the shared clock.
 * Two draw calls (trails + heads) share the same instance buffers.
 */
export class Photons {
  readonly group = new THREE.Group();
  readonly capacity: number;
  private geoTrail: THREE.InstancedBufferGeometry;
  private geoHead: THREE.InstancedBufferGeometry;
  private matTrail: THREE.ShaderMaterial;
  private matHead: THREE.ShaderMaterial;
  private p0: THREE.InstancedBufferAttribute;
  private p1: THREE.InstancedBufferAttribute;
  private p2: THREE.InstancedBufferAttribute;
  private freeAt: Float64Array;
  private cursor = 0;
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  readonly uniforms = { uPhotonGain: { value: 1 } };
  active = 0;
  dropped = 0;
  private spawnCount = 0;

  constructor(globals: Globals, capacity: number) {
    this.capacity = capacity;
    this.freeAt = new Float64Array(capacity).fill(-1);
    const mk = (n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.p0 = mk(4);
    this.p1 = mk(4);
    this.p2 = mk(4);

    // trail strip
    const seg = 28;
    this.geoTrail = new THREE.InstancedBufferGeometry();
    const tp = new Float32Array((seg + 1) * 6);
    const ti: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const s = i / seg;
      tp.set([s, -1, 0, s, 1, 0], i * 6);
      if (i < seg) ti.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geoTrail.setAttribute('position', new THREE.BufferAttribute(tp, 3));
    this.geoTrail.setIndex(ti);

    // head quad
    this.geoHead = new THREE.InstancedBufferGeometry();
    this.geoHead.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geoHead.setIndex([0, 1, 2, 0, 2, 3]);

    for (const g of [this.geoTrail, this.geoHead]) {
      g.setAttribute('aP0', this.p0);
      g.setAttribute('aP1', this.p1);
      g.setAttribute('aP2', this.p2);
      g.instanceCount = capacity;
    }
    const u = { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>;
    this.matTrail = emissiveMaterial(SHADERS.photonTrail, u);
    this.matHead = emissiveMaterial(SHADERS.photonHead, u);
    const trail = new THREE.Mesh(this.geoTrail, this.matTrail);
    const head = new THREE.Mesh(this.geoHead, this.matHead);
    for (const m of [trail, head]) {
      m.frustumCulled = false;
      m.layers.set(LAYER_EMISSIVE);
    }
    trail.renderOrder = 20;
    head.renderOrder = 21;
    this.group.add(trail, head);
  }

  /** Allocates a slot; returns −1 when the pool is saturated (growth is bounded by design). */
  spawn(spec: PhotonSpec, now: number): number {
    const n = this.capacity;
    let slot = -1;
    for (let k = 0; k < n; k++) {
      const i = (this.cursor + k) % n;
      if (this.freeAt[i]! <= now) {
        slot = i;
        break;
      }
    }
    if (slot < 0) {
      this.dropped++;
      return -1;
    }
    this.cursor = (slot + 1) % n;
    const end = spec.t0 + spec.duration * (1 + spec.trail * 1.35) + 0.1;
    this.freeAt[slot] = end;
    const flags = (spec.reverse ? 1 : 0) + (spec.easeOut ? 2 : 0);
    const a0 = this.p0.array as Float32Array;
    const a1 = this.p1.array as Float32Array;
    const a2 = this.p2.array as Float32Array;
    const o = slot * 4;
    a0[o] = spec.path; a0[o + 1] = wrapTime(spec.t0); a0[o + 2] = spec.duration; a0[o + 3] = flags;
    a1[o] = spec.intensity; a1[o + 1] = spec.size; a1[o + 2] = spec.trail; a1[o + 3] = spec.famA;
    a2[o] = spec.famB ?? spec.famA; a2[o + 1] = spec.shiftStart ?? 0.5; a2[o + 2] = hash01(slot, this.spawnCount++, 13); a2[o + 3] = spec.width ?? 0.02;
    if (slot < this.dirtyMin) this.dirtyMin = slot;
    if (slot > this.dirtyMax) this.dirtyMax = slot;
    return slot;
  }

  /** Uploads the dirty slot range once per frame and refreshes the active count. */
  flush(now: number): void {
    if (this.dirtyMax >= 0) {
      const start = this.dirtyMin * 4;
      const count = (this.dirtyMax - this.dirtyMin + 1) * 4;
      for (const a of [this.p0, this.p1, this.p2]) {
        a.clearUpdateRanges();
        a.addUpdateRange(start, count);
        a.needsUpdate = true;
      }
      this.dirtyMin = Infinity;
      this.dirtyMax = -1;
    }
    let act = 0;
    for (let i = 0; i < this.capacity; i++) if (this.freeAt[i]! > now) act++;
    this.active = act;
  }

  clear(): void {
    this.freeAt.fill(-1);
    (this.p0.array as Float32Array).fill(0);
    for (const a of [this.p0]) {
      a.clearUpdateRanges();
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geoTrail.dispose();
    this.geoHead.dispose();
    this.matTrail.dispose();
    this.matHead.dispose();
  }
}
