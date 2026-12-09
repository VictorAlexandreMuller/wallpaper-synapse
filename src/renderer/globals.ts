import * as THREE from 'three';

/**
 * One uniform object shared (by reference) by every material. Updating a value here
 * updates all programs; per-pass values (resolution, pass id) are switched between renders.
 */
export function createGlobals() {
  return {
    uTime: { value: 0 },
    uFlowClock: { value: 0 },
    uGlyphClock: { value: 0 },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uPixelScale: { value: 0.5 },
    uPass: { value: 0 },
    uFocusDist: { value: 30 },
    uAperture: { value: 0 },
    uMaxCoc: { value: 24 },
    uPalBlue: { value: new THREE.Vector3() },
    uPalCyan: { value: new THREE.Vector3() },
    uPalMagenta: { value: new THREE.Vector3() },
    uPalGold: { value: new THREE.Vector3() },
    uPalWhite: { value: new THREE.Vector3() },
    uPalAccent: { value: new THREE.Vector3() },
    uChannelGain: { value: new THREE.Vector3(1, 1, 1) },
    uResonance: { value: 0 },
    uAudio: { value: new THREE.Vector4() },
    // shared data textures
    uPathTex: { value: null as THREE.Texture | null },
    uRowTex: { value: null as THREE.Texture | null },
    uFiberMotion: { value: 1 },
  };
}

export type Globals = ReturnType<typeof createGlobals>;

export interface PassState {
  width: number;
  height: number;
  pass: 0 | 1 | 2;
}

export function setPass(g: Globals, s: PassState): void {
  g.uResolution.value.set(s.width, s.height);
  g.uPixelScale.value = s.height / 2160;
  g.uPass.value = s.pass;
}

/** Additive emissive material defaults (GLSL3, depth-tested against solids, no depth writes). */
export function emissiveMaterial(
  shaders: { vertexShader: string; fragmentShader: string },
  uniforms: Record<string, THREE.IUniform>,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: shaders.vertexShader,
    fragmentShader: shaders.fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

export const LAYER_FLOOR = 1;
export const LAYER_SOLID = 2;
export const LAYER_EMISSIVE = 3;
