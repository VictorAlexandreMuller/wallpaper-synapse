import * as THREE from 'three';
import { FRAG_OUT } from '../shaders/library';
import { blurFrag, bloomDownFrag, bloomUpFrag, compositeFrag, copyFrag, fullscreenVert } from '../shaders/post.glsl';

function rt(w: number, h: number, opts: Partial<THREE.RenderTargetOptions> = {}): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    ...opts,
  });
}

/** Fullscreen-triangle pass runner. */
export class FullscreenPass {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mesh: THREE.Mesh;
  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(geo);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  render(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }
}

function mat(frag: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: fullscreenVert,
    fragmentShader: FRAG_OUT + frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * HDR post pipeline. Owns: bloom mip chain, streak targets, reflection blur targets,
 * floor emission map targets, and the final composite.
 */
export class PostFX {
  readonly fs = new FullscreenPass();
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private streakA!: THREE.WebGLRenderTarget;
  private streakB!: THREE.WebGLRenderTarget;
  private black = rt(1, 1);
  private matDown = mat(bloomDownFrag, {
    tSrc: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uPrefilter: { value: 0 },
    uThreshold: { value: new THREE.Vector3(0.55, 0.45, 40) },
  });
  private matUp = mat(bloomUpFrag, {
    tLow: { value: null },
    tHigh: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uRadius: { value: 1 },
    uHighWeight: { value: 1 },
  });
  readonly matBlur = mat(blurFrag, {
    tSrc: { value: null },
    uDir: { value: new THREE.Vector2() },
    uGain: { value: 1 },
  });
  readonly matCopy = mat(copyFrag, { tSrc: { value: null }, uGain: { value: 1 } });
  readonly composite = mat(compositeFrag, {
    tScene: { value: null },
    tBloom: { value: null },
    tStreak: { value: null },
    uBloom: { value: 0.9 },
    uStreak: { value: 0 },
    uStreakTint: { value: new THREE.Vector3(0.55, 0.75, 1.0) },
    uExposure: { value: 1 },
    uContrast: { value: 1 },
    uSaturation: { value: 1 },
    uCA: { value: 0.0025 },
    uVignette: { value: 0.55 },
    uLift: { value: new THREE.Vector3(0.0, 0.002, 0.009) },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2() },
  });
  levels = 6;
  streaks = true;
  private w = 0;
  private h = 0;

  setSize(w: number, h: number, levels: number, streaks: boolean): void {
    if (w === this.w && h === this.h && levels === this.levels && streaks === this.streaks && this.down.length) return;
    this.disposeTargets();
    this.w = w;
    this.h = h;
    this.levels = levels;
    this.streaks = streaks;
    let cw = w / 2;
    let ch = h / 2;
    for (let i = 0; i < levels; i++) {
      this.down.push(rt(cw, ch));
      this.up.push(rt(cw, ch));
      cw = Math.max(1, cw / 2);
      ch = Math.max(1, ch / 2);
    }
    this.streakA = rt(w / 4, h / 8);
    this.streakB = rt(w / 4, h / 8);
    this.composite.uniforms.uResolution!.value.set(w, h);
  }

  /** Mip-chain bloom; returns the half-resolution bloom texture. */
  bloom(renderer: THREE.WebGLRenderer, src: THREE.Texture, threshold: number, knee: number): THREE.Texture {
    const d = this.matDown.uniforms;
    d.uThreshold!.value.set(threshold, knee, 60);
    let input = src;
    let iw = this.w;
    let ih = this.h;
    for (let i = 0; i < this.down.length; i++) {
      d.tSrc!.value = input;
      d.uTexel!.value.set(1 / iw, 1 / ih);
      d.uPrefilter!.value = i === 0 ? 1 : 0;
      this.fs.render(renderer, this.matDown, this.down[i]!);
      input = this.down[i]!.texture;
      iw = this.down[i]!.width;
      ih = this.down[i]!.height;
    }
    const u = this.matUp.uniforms;
    let low = this.down[this.down.length - 1]!;
    for (let i = this.down.length - 2; i >= 0; i--) {
      u.tLow!.value = low.texture;
      u.tHigh!.value = this.down[i]!.texture;
      u.uTexel!.value.set(1 / low.width, 1 / low.height);
      u.uRadius!.value = 1.0;
      u.uHighWeight!.value = 1.0;
      this.fs.render(renderer, this.matUp, this.up[i]!);
      low = this.up[i]!;
    }
    return this.up[0]!.texture;
  }

  /** Anamorphic streak from bloom mip 1 (wide horizontal blur at 1/4 × 1/8 resolution). */
  streak(renderer: THREE.WebGLRenderer): THREE.Texture {
    if (!this.streaks || this.down.length < 3) return this.black.texture;
    this.matCopy.uniforms.tSrc!.value = this.down[1]!.texture;
    this.matCopy.uniforms.uGain!.value = 1;
    this.fs.render(renderer, this.matCopy, this.streakA);
    const b = this.matBlur.uniforms;
    let a = this.streakA;
    let c = this.streakB;
    const tx = 1 / this.streakA.width;
    for (const spread of [1.5, 4, 10, 22]) {
      b.tSrc!.value = a.texture;
      b.uDir!.value.set(tx * spread, 0);
      b.uGain!.value = 1;
      this.fs.render(renderer, this.matBlur, c);
      [a, c] = [c, a];
    }
    return a.texture;
  }

  /** Separable gaussian blur src → dst (using tmp), with per-axis spread in texels. */
  blur(
    renderer: THREE.WebGLRenderer,
    src: THREE.Texture,
    tmp: THREE.WebGLRenderTarget,
    dst: THREE.WebGLRenderTarget,
    sx: number,
    sy: number,
    gain = 1,
  ): void {
    const b = this.matBlur.uniforms;
    b.tSrc!.value = src;
    b.uDir!.value.set(sx / tmp.width, 0);
    b.uGain!.value = 1;
    this.fs.render(renderer, this.matBlur, tmp);
    b.tSrc!.value = tmp.texture;
    b.uDir!.value.set(0, sy / dst.height);
    b.uGain!.value = gain;
    this.fs.render(renderer, this.matBlur, dst);
  }

  copy(renderer: THREE.WebGLRenderer, src: THREE.Texture, dst: THREE.WebGLRenderTarget, gain = 1): void {
    this.matCopy.uniforms.tSrc!.value = src;
    this.matCopy.uniforms.uGain!.value = gain;
    this.fs.render(renderer, this.matCopy, dst);
  }

  final(renderer: THREE.WebGLRenderer, scene: THREE.Texture, bloom: THREE.Texture, streak: THREE.Texture): void {
    const c = this.composite.uniforms;
    c.tScene!.value = scene;
    c.tBloom!.value = bloom;
    c.tStreak!.value = streak;
    this.fs.render(renderer, this.composite, null);
  }

  private disposeTargets(): void {
    for (const t of [...this.down, ...this.up]) t.dispose();
    this.down = [];
    this.up = [];
    this.streakA?.dispose();
    this.streakB?.dispose();
  }

  dispose(): void {
    this.disposeTargets();
    this.black.dispose();
    for (const m of [this.matDown, this.matUp, this.matBlur, this.matCopy, this.composite]) m.dispose();
  }
}

export { rt as createTarget };
