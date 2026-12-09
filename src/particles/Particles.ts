import * as THREE from 'three';
import { SHADERS } from '../shaders/library';
import { emissiveMaterial, LAYER_EMISSIVE, type Globals } from '../renderer/globals';
import { LAYOUT } from '../layout/layout';
import { Rng } from '../core/random';

/** Stateless GPU particle field (ambient motes or matrix dissipation). */
export class ParticleField {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;
  readonly max: number;

  constructor(globals: Globals, kind: 0 | 1, max: number, seed: number) {
    this.max = max;
    const rng = new Rng(seed ^ (kind ? 0xd155 : 0xa3b1));
    const seeds = new Float32Array(max * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rng.next();
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    this.geometry.instanceCount = max;
    this.uniforms = {
      uKind: { value: kind },
      uGain: { value: 1 },
      uBoxMin: { value: new THREE.Vector3(-19, 0.3, -9.5) },
      uBoxSize: { value: new THREE.Vector3(37, 5.5, 19) },
      uCursor: { value: new THREE.Vector4(0, -100, 0, 0) },
      uMatrix: { value: new THREE.Vector4(LAYOUT.matrixX0, LAYOUT.colPitch, LAYOUT.rowZ0, LAYOUT.rowPitch) },
      uCols: { value: 84 },
      uLayerY0: { value: LAYOUT.layerY[0] },
      uRows: { value: LAYOUT.rows },
    };
    this.material = emissiveMaterial(SHADERS.particles, { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_EMISSIVE);
    this.mesh.renderOrder = kind ? 45 : 2;
  }

  setCount(n: number): void {
    this.geometry.instanceCount = Math.max(0, Math.min(this.max, Math.round(n)));
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
