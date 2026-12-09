import * as THREE from 'three';
import { SHADERS } from '../shaders/library';
import { emissiveMaterial, LAYER_EMISSIVE, LAYER_FLOOR, LAYER_SOLID, type Globals } from '../renderer/globals';
import { CENTER, LAYOUT } from '../layout/layout';

/** Deep-navy room seen above the horizon (fullscreen, drawn first). */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uInvProjView: { value: new THREE.Matrix4() },
    uSky: { value: new THREE.Vector3() },
    uFloorGlow: { value: new THREE.Vector3() },
  };
  private tmp = new THREE.Matrix4();

  constructor(globals: Globals) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      ...SHADERS.sky,
      uniforms: { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FLOOR);
    this.mesh.renderOrder = -10;
  }

  update(camera: THREE.Camera): void {
    this.tmp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.uniforms.uInvProjView.value.copy(this.tmp).invert();
  }
}

/** Dark technological glass table: diffuse light from emitters + planar reflection + softboxes. */
export class Floor {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uReflSharp: { value: null as THREE.Texture | null },
    uReflBlur: { value: null as THREE.Texture | null },
    uEmitNear: { value: null as THREE.Texture | null },
    uEmitWide: { value: null as THREE.Texture | null },
    uEmitRect: { value: new THREE.Vector4() },
    uMainRes: { value: new THREE.Vector2(1, 1) },
    uFloorBase: { value: new THREE.Vector3() },
    uFloorGlow: { value: new THREE.Vector3() },
    uSky: { value: new THREE.Vector3() },
    uCenter: { value: new THREE.Vector3(CENTER.x + 3.2, 0, CENTER.z) },
    uMono: {
      value: new THREE.Vector4(LAYOUT.monolith.x, 0, LAYOUT.monolith.halfX, LAYOUT.monolith.halfZ),
    },
    uReflect: { value: 1 },
    uFloorLight: { value: 1 },
    uAmbient: { value: 1 },
    uRoughness: { value: 0.55 },
    uSparkle: { value: 1 },
  };

  constructor(globals: Globals) {
    const geo = new THREE.PlaneGeometry(400, 400, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      ...SHADERS.floor,
      uniforms: { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>,
      depthWrite: false,
      depthTest: true,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_FLOOR);
    this.mesh.renderOrder = -5;
  }
}

/** Polished black glass monolith the input channels emerge from. */
export class Monolith {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;

  constructor(globals: Globals) {
    const m = LAYOUT.monolith;
    const geo = new THREE.BoxGeometry(m.halfX * 2, m.height, m.halfZ * 2);
    const half = new THREE.Vector3(m.halfX, m.height / 2, m.halfZ);
    const slots = [0, 1, 2].map(
      (s) => new THREE.Vector4(LAYOUT.streamY[s] - m.height / 2, LAYOUT.streamZ[s], 0.11, [1, 2, 3][s]!),
    );
    this.uniforms = {
      uHalf: { value: half },
      uSlots: { value: slots },
      uSlotGain: { value: 1 },
      uSky: { value: new THREE.Vector3() },
    };
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      ...SHADERS.monolith,
      uniforms: { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(m.x, m.height / 2, 0);
    this.mesh.layers.set(LAYER_SOLID);
    this.mesh.renderOrder = 0;
  }
}

/** Driver indices for atmospheric glows. */
export const GLOW_FOCAL = [0, 1, 2];
export const GLOW_NEXUS = 3;
export const GLOW_CORE = 4;
export const GLOW_MATRIX = 5;

/** Soft volumetric-light approximations around hot regions. */
export class Glows {
  readonly mesh: THREE.Mesh;
  readonly drivers = new Array<number>(8).fill(1);
  readonly uniforms = {
    uDrivers: { value: new Array<number>(8).fill(1) },
    uAtmosphere: { value: 1 },
  };

  constructor(globals: Globals) {
    const glows: number[][] = [];
    const glows2: number[][] = [];
    for (let s = 0; s < 3; s++) {
      // focal hot spot (tight) + wider bloom of scattered light
      glows.push([LAYOUT.focalX + 0.05, LAYOUT.streamY[s], LAYOUT.streamZ[s], 0.55]);
      glows2.push([[1, 2, 3][s]!, 0.55, s, 0]);
      glows.push([LAYOUT.focalX + 0.6, LAYOUT.streamY[s] * 0.8, LAYOUT.streamZ[s], 2.6]);
      glows2.push([[1, 2, 3][s]!, 0.035, s, 0]);
    }
    // nexus haze column
    for (let i = 0; i < 7; i++) {
      const z = LAYOUT.rowZ0 + (i + 0.5) * ((LAYOUT.rows * LAYOUT.rowPitch) / 7);
      glows.push([0.0, 0.3, z, 2.1]);
      glows2.push([i % 3 === 0 ? 3 : 1, 0.016, GLOW_NEXUS, 0]);
    }
    // resonance core (white), driven to 0 outside the event
    glows.push([-0.1, 0.45, 0, 6.5]);
    glows2.push([-1, 0.11, GLOW_CORE, 0]);
    glows.push([-0.1, 0.4, 0, 1.6]);
    glows2.push([-1, 0.28, GLOW_CORE, 0]);
    // matrix haze
    for (let i = 0; i < 3; i++) {
      glows.push([3.5 + i * 3.5, 0.3, 0, 5.5]);
      glows2.push([0, 0.012, GLOW_MATRIX, 0]);
    }

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('aGlow', new THREE.InstancedBufferAttribute(new Float32Array(glows.flat()), 4));
    geo.setAttribute('aGlow2', new THREE.InstancedBufferAttribute(new Float32Array(glows2.flat()), 4));
    geo.instanceCount = glows.length;
    const mat = emissiveMaterial(SHADERS.glow, { ...globals, ...this.uniforms } as unknown as Record<string, THREE.IUniform>);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_EMISSIVE);
    this.mesh.renderOrder = 5;
  }

  sync(): void {
    const u = this.uniforms.uDrivers.value;
    for (let i = 0; i < 8; i++) u[i] = this.drivers[i]!;
  }
}
