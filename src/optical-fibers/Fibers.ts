import * as THREE from 'three';
import { SHADERS } from '../shaders/library';
import { emissiveMaterial, LAYER_EMISSIVE, type Globals } from '../renderer/globals';
import type { PathAtlas } from './PathAtlas';
import { hash01 } from '../core/random';

/**
 * All optical fibres in ONE instanced draw call: a shared ribbon strip (segments × 2
 * vertices) instanced per fibre; the vertex shader evaluates the curve from the atlas.
 */
export class Fibers {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private geometry: THREE.InstancedBufferGeometry;
  readonly uniforms = {
    uFiberGain: { value: 1 },
    uFiberCountNorm: { value: 1 },
  };

  constructor(globals: Globals, segments = 220) {
    this.geometry = new THREE.InstancedBufferGeometry();
    const pos = new Float32Array((segments + 1) * 2 * 3);
    const index: number[] = [];
    for (let i = 0; i <= segments; i++) {
      // denser sampling near the source where curvature is highest
      const u = i / segments;
      const t = u * u * (3 - 2 * u) * 0.35 + u * 0.65;
      pos.set([t, -1, 0, t, 1, 0], i * 6);
      if (i < segments) {
        const a = i * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geometry.setIndex(index);
    this.material = emissiveMaterial(SHADERS.fiber, { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_EMISSIVE);
    this.mesh.renderOrder = 10;
  }

  rebuild(atlas: PathAtlas): void {
    if (this.geometry.getAttribute('aPath')) this.geometry.dispose(); // frees old GPU buffers
    const n = atlas.fibers.length;
    const aPath = new Float32Array(n);
    const aStyle = new Float32Array(n * 4);
    const aStyle2 = new Float32Array(n * 4);
    atlas.fibers.forEach((f, i) => {
      aPath[i] = f.path;
      aStyle.set([f.width, f.intensity, f.family, f.row], i * 4);
      aStyle2.set([hash01(i, f.path, 77), f.sourceDim, f.stream, 0], i * 4);
    });
    this.geometry.setAttribute('aPath', new THREE.InstancedBufferAttribute(aPath, 1));
    this.geometry.setAttribute('aStyle', new THREE.InstancedBufferAttribute(aStyle, 4));
    this.geometry.setAttribute('aStyle2', new THREE.InstancedBufferAttribute(aStyle2, 4));
    this.geometry.instanceCount = n;
    this.uniforms.uFiberCountNorm.value = Math.pow(144 / n, 0.6);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
