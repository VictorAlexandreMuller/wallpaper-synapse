import * as THREE from 'three';
import { SHADERS } from '../shaders/library';
import { emissiveMaterial, LAYER_EMISSIVE, type Globals } from '../renderer/globals';
import { LAYOUT } from '../layout/layout';
import type { Waves } from './Waves';

/**
 * Quantum Matrix + Data Input channels: every glyph is one instance of a shared quad,
 * all in a single draw call. Instance data is static (row, col, layer, kind); every
 * dynamic behaviour lives in the vertex shader (see glyph.vert.glsl).
 */
export class BinaryMatrix {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uMatrix: { value: new THREE.Vector4(LAYOUT.matrixX0, LAYOUT.colPitch, LAYOUT.rowZ0, LAYOUT.rowPitch) },
    uGlyph: { value: new THREE.Vector4(LAYOUT.glyphH, LAYOUT.glyphW, 84, LAYOUT.streamPitch) },
    uLayerY: { value: new THREE.Vector3(...LAYOUT.layerY) },
    uLayerX: { value: new THREE.Vector3(...LAYOUT.layerXOffset) },
    uLayerDensity: { value: new THREE.Vector3(...LAYOUT.layerDensity) },
    uStreamA: {
      value: [0, 1, 2].map((s) => new THREE.Vector4(LAYOUT.streamX0, LAYOUT.focalX, LAYOUT.streamY[s], LAYOUT.streamZ[s])),
    },
    uStreamPk: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
    uReconA: { value: new THREE.Vector4() },
    uReconB: { value: new THREE.Vector4() },
    uDensity: { value: 1 },
    uDataEpoch: { value: 0 },
    uPrevEpoch: { value: 0 },
    uMatrixGain: { value: 1 },
    uStreamGain: { value: 1 },
  };
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;
  instanceCount = 0;

  constructor(globals: Globals, waves: Waves) {
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.material = emissiveMaterial(SHADERS.glyph, {
      ...globals,
      ...this.uniforms,
      ...waves.uniforms,
    } as unknown as Record<string, THREE.IUniform>);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_EMISSIVE);
    this.mesh.renderOrder = 40;
  }

  /** (Re)builds the static instance table for the given per-layer column counts. */
  rebuild(cols: readonly [number, number, number], layers: number): void {
    if (this.geometry.getAttribute('aCell')) this.geometry.dispose();
    const cells: number[] = [];
    const R = LAYOUT.rows;
    for (let layer = 0; layer < layers; layer++) {
      const C = cols[layer] ?? 0;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) cells.push(r, c, layer, 0);
    }
    // input channels: enough glyphs to cover monolith → focal point plus one for scrolling
    const streamLen = Math.ceil((LAYOUT.focalX - LAYOUT.streamX0) / LAYOUT.streamPitch) + 1;
    for (let s = 0; s < 3; s++) for (let c = 0; c < streamLen; c++) cells.push(s, c, 0, 1);
    const arr = new Float32Array(cells);
    this.geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(arr, 4));
    this.instanceCount = arr.length / 4;
    this.geometry.instanceCount = this.instanceCount;
    this.uniforms.uGlyph.value.z = cols[0];
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
