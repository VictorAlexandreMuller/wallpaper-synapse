import * as THREE from 'three';
import {
  QUALITY,
  VISUAL_MODES,
  cloneLook,
  lerpLook,
  type Look,
  type QualityPreset,
  type Settings,
} from '../config/settings';
import type { RuntimeOptions } from '../config/urlParams';
import { createGlobals, setPass, LAYER_EMISSIVE, LAYER_FLOOR, LAYER_SOLID, type Globals } from '../renderer/globals';
import { PostFX, createTarget } from '../renderer/PostFX';
import { CameraRig } from '../camera/CameraRig';
import { PathAtlas } from '../optical-fibers/PathAtlas';
import { Fibers } from '../optical-fibers/Fibers';
import { Photons } from '../photon-system/Photons';
import { Nexus } from '../computational-nexus/Nexus';
import { RowState } from '../binary-matrix/RowState';
import { Waves } from '../binary-matrix/Waves';
import { BinaryMatrix } from '../binary-matrix/BinaryMatrix';
import { Floor, Glows, Monolith, Sky, GLOW_CORE, GLOW_MATRIX, GLOW_NEXUS } from '../environment/Environment';
import { ParticleField } from '../particles/Particles';
import { Director } from '../events/Director';
import { AudioReactivity } from '../audio/AudioReactivity';
import { PerfMonitor } from '../performance/PerfMonitor';
import { RateClock, damp, wrapTime } from './time';
import { randomSeed } from './random';

/** Everything that depends on seed / quality structure; rebuilt as a unit. */
interface World {
  seed: number;
  atlas: PathAtlas;
  fibers: Fibers;
  photons: Photons;
  nexus: Nexus;
  rows: RowState;
  waves: Waves;
  matrix: BinaryMatrix;
  glows: Glows;
  ambient: ParticleField;
  dissipation: ParticleField;
  director: Director;
  fiberCount: number;
}

const EMIT_RECT = { minX: -17.5, maxX: 16.5, minZ: -8, maxZ: 8 };

export class App {
  readonly renderer: THREE.WebGLRenderer;
  readonly globals: Globals = createGlobals();
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly post = new PostFX();
  readonly audio = new AudioReactivity();
  readonly perf = new PerfMonitor();
  settings: Settings;
  private runtime: RuntimeOptions;
  private statsEl: HTMLElement | null;

  private sky: Sky;
  private floor: Floor;
  private monolith: Monolith;
  private world: World | null = null;

  private mirror = new THREE.PerspectiveCamera();
  private capCam = new THREE.OrthographicCamera(EMIT_RECT.minX, EMIT_RECT.maxX, EMIT_RECT.maxZ, EMIT_RECT.minZ, 0.1, 100);
  private mirrorMat = new THREE.Matrix4().makeScale(1, -1, 1);

  private mainRT!: THREE.WebGLRenderTarget;
  private reflRT!: THREE.WebGLRenderTarget;
  private reflTmp!: THREE.WebGLRenderTarget;
  private reflBlur!: THREE.WebGLRenderTarget;
  private capRT!: THREE.WebGLRenderTarget;
  private capTmp!: THREE.WebGLRenderTarget;
  private emitNear!: THREE.WebGLRenderTarget;
  private wideA!: THREE.WebGLRenderTarget;
  private wideB!: THREE.WebGLRenderTarget;

  private look: Look;
  private preset: QualityPreset;
  private flowClock = new RateClock();
  private glyphClock = new RateClock();
  /** Unwrapped simulation time, seconds. */
  now = 0;
  private lastFrameMs = -1;
  private fpsAcc = 0;
  private weFps = 0;
  private paused = false;
  private contextLost = false;
  private adaptiveScale = 1;
  private outW = 0;
  private outH = 0;
  private intW = 0;
  private intH = 0;
  private pendingResize = true;
  private cursorWorld = new THREE.Vector3(0, -100, 0);
  private cursorStrength = 0;
  private lastPointerMove = -10;
  private statsTimer = 0;
  private started = false;

  constructor(canvas: HTMLCanvasElement, statsEl: HTMLElement | null, settings: Settings, runtime: RuntimeOptions) {
    this.statsEl = statsEl;
    this.settings = settings;
    this.runtime = runtime;
    this.preset = QUALITY[settings.quality];
    this.look = cloneLook(VISUAL_MODES[settings.mode]);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: runtime.capture,
    });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);

    this.rig = new CameraRig(settings.seed || 1);
    this.rig.fixedShot = runtime.shot;
    this.sky = new Sky(this.globals);
    this.floor = new Floor(this.globals);
    this.monolith = new Monolith(this.globals);
    this.scene.add(this.sky.mesh, this.floor.mesh, this.monolith.mesh);

    this.mirror.matrixAutoUpdate = false;
    this.mirror.matrixWorldAutoUpdate = false;
    this.capCam.position.set(0, 40, 0);
    this.capCam.up.set(0, 0, -1);
    this.capCam.lookAt(0, 0, 0);
    this.capCam.updateMatrixWorld(true);
    this.capCam.layers.set(LAYER_EMISSIVE);
    this.mirror.layers.set(LAYER_SOLID);
    this.mirror.layers.enable(LAYER_EMISSIVE);
    const cam = this.rig.camera;
    cam.layers.set(LAYER_FLOOR);
    cam.layers.enable(LAYER_SOLID);
    cam.layers.enable(LAYER_EMISSIVE);

    this.floor.uniforms.uEmitRect.value.set(EMIT_RECT.minX, EMIT_RECT.maxZ, 1 / (EMIT_RECT.maxX - EMIT_RECT.minX), 1 / (EMIT_RECT.maxZ - EMIT_RECT.minZ));

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    // three.js rebuilds its GL state on restore and re-creates every texture, buffer and
    // render target lazily on next use, so the existing objects are simply reused (disposing
    // them here would try to delete objects of the lost context).
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      if (this.world) {
        this.world.atlas.texture.needsUpdate = true;
        this.world.rows.texture.needsUpdate = true;
      }
      this.lastFrameMs = -1;
      this.perf.resync();
    });
    window.addEventListener('resize', () => (this.pendingResize = true));
    this.installInput();
  }

  // ════════════════════════════════ world ════════════════════════════════

  private buildWorld(): void {
    const old = this.world;
    if (old) this.disposeWorld(old);
    const s = this.settings;
    const p = this.preset;
    const seed = s.seed > 0 ? Math.floor(s.seed) : randomSeed();
    const g = this.globals;

    const atlas = new PathAtlas(2048);
    const fiberCount = s.fiberCount > 0 ? s.fiberCount : p.fibers;
    atlas.build(fiberCount, seed);
    g.uPathTex.value = atlas.texture;
    const fibers = new Fibers(g);
    fibers.rebuild(atlas);
    const photons = new Photons(g, p.maxPhotons);
    const nexus = new Nexus(g, seed);
    const rows = new RowState(seed);
    g.uRowTex.value = rows.texture;
    const waves = new Waves();
    const matrix = new BinaryMatrix(g, waves);
    matrix.rebuild(p.matrixCols, p.matrixLayers);
    const glows = new Glows(g);
    const ambient = new ParticleField(g, 0, Math.max(1, Math.round(p.ambient * 2)), seed);
    const dissipation = new ParticleField(g, 1, Math.max(1, p.dissipation), seed);
    dissipation.uniforms.uCols!.value = p.matrixCols[0];
    nexus.uniforms.uRows.value = rows.rows.length;
    const director = new Director({ atlas, photons, nexus, rows, waves, matrix }, seed);
    director.start(this.now);

    this.scene.add(glows.mesh, ambient.mesh, fibers.mesh, photons.group, nexus.mesh, matrix.mesh, dissipation.mesh);
    this.world = { seed, atlas, fibers, photons, nexus, rows, waves, matrix, glows, ambient, dissipation, director, fiberCount };
    this.rig.mode = s.camera;
    this.rig.reset(this.now);
  }

  private disposeWorld(w: World): void {
    this.scene.remove(w.glows.mesh, w.ambient.mesh, w.fibers.mesh, w.photons.group, w.nexus.mesh, w.matrix.mesh, w.dissipation.mesh);
    w.fibers.dispose();
    w.photons.dispose();
    w.nexus.dispose();
    w.rows.dispose();
    w.matrix.dispose();
    w.ambient.dispose();
    w.dissipation.dispose();
    w.atlas.dispose();
    (w.glows.mesh.material as THREE.Material).dispose();
    w.glows.mesh.geometry.dispose();
  }

  /** Live settings update (Wallpaper Engine properties, URL, tests). */
  applySettings(patch: Partial<Settings>): void {
    const prev = this.settings;
    const next = { ...prev, ...patch };
    this.settings = next;
    // the World Championship visual mode always runs on the World Championship preset
    const quality = next.mode === 'championship' ? 'championship' : next.quality;
    const structural =
      quality !== this.qualityId ||
      next.fiberCount !== prev.fiberCount ||
      next.seed !== prev.seed;
    if (quality !== this.qualityId) {
      this.qualityId = quality;
      this.preset = QUALITY[quality];
      this.adaptiveScale = 1;
      this.pendingResize = true;
    }
    if (next.camera !== prev.camera) {
      this.rig.mode = next.camera;
      this.rig.reset(this.now);
    }
    if (structural && this.started) this.buildWorld();
  }

  private qualityId = '' as string;

  // ════════════════════════════════ sizing ════════════════════════════════

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w: number;
    let h: number;
    if (this.runtime.forceSize) [w, h] = this.runtime.forceSize;
    else {
      w = Math.round(window.innerWidth * dpr);
      h = Math.round(window.innerHeight * dpr);
    }
    const maxW = 7680;
    if (w > maxW) {
      h = Math.round((h * maxW) / w);
      w = maxW;
    }
    this.outW = Math.max(2, w);
    this.outH = Math.max(2, h);
    this.renderer.setSize(this.outW, this.outH, false);
    const powerScale = this.settings.powerSaving ? 0.75 : 1;
    const scale = Math.min(this.preset.renderScale * powerScale, 1) * (this.preset.adaptive ? this.adaptiveScale : 1);
    this.intW = Math.max(2, Math.round(this.outW * scale));
    this.intH = Math.max(2, Math.round(this.outH * scale));
    this.rig.setAspect(this.intW / this.intH);
    this.allocateTargets();
    this.pendingResize = false;
    this.perf.resync();
  }

  private allocateTargets(): void {
    for (const t of [this.mainRT, this.reflRT, this.reflTmp, this.reflBlur, this.capRT, this.capTmp, this.emitNear, this.wideA, this.wideB]) t?.dispose();
    const p = this.preset;
    const caps = this.renderer.capabilities;
    const samples = Math.min(p.msaa, caps.maxSamples ?? 4);
    this.mainRT = createTarget(this.intW, this.intH, { depthBuffer: true, samples });
    const rs = p.reflectionScale * (this.settings.powerSaving ? 0.8 : 1);
    const rw = Math.max(2, Math.round(this.intW * rs));
    const rh = Math.max(2, Math.round(this.intH * rs));
    this.reflRT = createTarget(rw, rh, { depthBuffer: true });
    this.reflTmp = createTarget(rw / 2, rh / 2);
    this.reflBlur = createTarget(rw / 2, rh / 2);
    const [ew, eh] = p.emissionMap;
    this.capRT = createTarget(ew, eh);
    this.capTmp = createTarget(ew, eh);
    this.emitNear = createTarget(ew, eh);
    this.wideA = createTarget(ew / 4, eh / 4);
    this.wideB = createTarget(ew / 4, eh / 4);
    this.post.setSize(this.intW, this.intH, p.bloomLevels, p.streaks && !this.settings.powerSaving);
    const fu = this.floor.uniforms;
    fu.uReflSharp.value = this.reflRT.texture;
    fu.uReflBlur.value = this.reflBlur.texture;
    fu.uEmitNear.value = this.emitNear.texture;
    fu.uEmitWide.value = this.wideB.texture;
    fu.uMainRes.value.set(this.intW, this.intH);
  }

  // ════════════════════════════════ loop ════════════════════════════════

  start(): void {
    this.qualityId = this.settings.mode === 'championship' ? 'championship' : this.settings.quality;
    this.preset = QUALITY[this.qualityId as Settings['quality']];
    this.resize();
    this.buildWorld();
    this.started = true;
    if (this.runtime.warmup > 0) this.advance(this.runtime.warmup, 1 / 30);
    if (!this.runtime.capture) requestAnimationFrame(this.frame);
  }

  setFps(fps: number): void {
    this.weFps = fps;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.perf.resync();
    this.lastFrameMs = -1;
  }

  private targetFps(): number {
    let f = Infinity;
    if (this.weFps > 0) f = Math.min(f, this.weFps);
    if (this.preset.fpsCap > 0) f = Math.min(f, this.preset.fpsCap);
    if (this.settings.fpsLimit > 0) f = Math.min(f, this.settings.fpsLimit);
    if (this.settings.powerSaving) f = Math.min(f, 30);
    return f;
  }

  private frame = (tMs: number): void => {
    requestAnimationFrame(this.frame);
    if (this.paused || this.contextLost || document.hidden) {
      this.lastFrameMs = -1;
      return;
    }
    if (this.lastFrameMs < 0) {
      this.lastFrameMs = tMs;
      return;
    }
    const dtRaw = Math.min((tMs - this.lastFrameMs) / 1000, 1);
    this.lastFrameMs = tMs;
    const target = this.targetFps();
    if (Number.isFinite(target)) {
      const interval = 1 / target;
      this.fpsAcc += dtRaw;
      if (this.fpsAcc + 0.0015 < interval) return;
      this.fpsAcc = Math.min(this.fpsAcc - interval, interval);
      if (this.fpsAcc < 0) this.fpsAcc = 0;
    }
    const dt = Math.min(Number.isFinite(target) ? Math.max(dtRaw, 1 / target) : dtRaw, 0.1);
    const t0 = performance.now();
    this.step(dt);
    this.render();
    this.perf.present(tMs, performance.now() - t0);
    this.maybeAdapt();
    this.updateStats(dt);
  };

  private maybeAdapt(): void {
    if (!this.preset.adaptive || this.runtime.capture) return;
    const tf = this.targetFps();
    const budget = 1000 / (Number.isFinite(tf) ? Math.min(tf, 60) : 60);
    const a = this.perf.adapt(this.now, budget);
    if (a < 0 && this.adaptiveScale > 0.55) {
      this.adaptiveScale = Math.max(0.55, this.adaptiveScale - 0.1);
      this.pendingResize = true;
    } else if (a > 0 && this.adaptiveScale < 1) {
      this.adaptiveScale = Math.min(1, this.adaptiveScale + 0.1);
      this.pendingResize = true;
    }
  }

  /** Simulation advance without rendering (capture warm-up, tests). */
  advance(seconds: number, dt = 1 / 60): void {
    const n = Math.ceil(seconds / dt);
    for (let i = 0; i < n; i++) this.step(dt);
  }

  step(dt: number): void {
    const w = this.world;
    if (!w) return;
    if (this.pendingResize) this.resize();
    this.now += dt;
    const s = this.settings;
    const now = this.now;

    // look transitions (visual modes) — smooth, ~2 s
    lerpLook(this.look, VISUAL_MODES[s.mode], damp(dt, 0.7));
    const L = this.look;

    this.audio.enabled = s.audio;
    this.audio.sensitivity = s.audioSensitivity;
    this.audio.update(now, dt);

    const d = w.director;
    d.params = {
      flowSpeed: s.flowSpeed,
      pulseRate: s.pulseFrequency * L.pulseRate,
      pulseIntensity: s.pulseIntensity,
      eventRate: s.eventFrequency * L.eventRate,
      resonance: s.resonance,
      cascade: s.cascade,
      reconstruction: s.reconstruction,
    };
    d.audioRate = this.audio.mid * 1.2;
    d.update(now, dt);
    w.rows.update(now, dt, s.flowSpeed);
    w.waves.update(now);
    w.photons.flush(now);
    w.nexus.flush();
    this.flowClock.advance(dt, s.flowSpeed);
    this.glyphClock.advance(dt, s.glyphRate);

    // camera
    this.rig.amount = s.cameraMotion;
    this.rig.parallax = s.parallax;
    this.rig.update(now, dt);

    // cursor fades out when idle
    const active = now - this.lastPointerMove < 2.5 && s.interactive;
    this.cursorStrength += ((active ? 1 : 0) - this.cursorStrength) * damp(dt, active ? 0.4 : 1.5);

    this.updateUniforms(dt);
  }

  private updateUniforms(_dt: number): void {
    const w = this.world!;
    const g = this.globals;
    const s = this.settings;
    const L = this.look;
    const d = w.director;
    g.uTime.value = wrapTime(this.now);
    g.uFlowClock.value = this.flowClock.value;
    g.uGlyphClock.value = this.glyphClock.value;
    g.uPalBlue.value.fromArray(L.blue);
    g.uPalCyan.value.fromArray(L.cyan);
    g.uPalMagenta.value.fromArray(L.magenta);
    g.uPalGold.value.fromArray(L.gold);
    g.uPalWhite.value.fromArray(L.white);
    g.uPalAccent.value.fromArray(L.accent);
    g.uChannelGain.value.set(s.cyan, s.magenta, s.gold);
    g.uResonance.value = d.resonance;
    g.uAudio.value.set(this.audio.bass, this.audio.mid, this.audio.high, this.audio.level);
    g.uFiberMotion.value = s.fiberMotion;
    g.uFocusDist.value = this.rig.focusDist;
    g.uAperture.value = this.rig.aperture * s.dof * (s.powerSaving ? 0.6 : 1);
    g.uMaxCoc.value = 30;

    w.fibers.uniforms.uFiberGain.value = L.fiberGain * 0.9;
    w.photons.uniforms.uPhotonGain.value = 1.3 * L.photonGain * s.pulseIntensity;
    w.nexus.uniforms.uNodeGain.value = L.nodeGain;
    const mu = w.matrix.uniforms;
    mu.uMatrixGain.value = L.matrixGain * 1.3;
    mu.uStreamGain.value = 1;
    mu.uDensity.value = s.matrixDensity;

    const gl = w.glows;
    for (let i = 0; i < 3; i++) gl.drivers[i] = 1 + d.focalFlash[i]! * 0.8 + d.resonance * 0.8;
    gl.drivers[GLOW_NEXUS] = 1 + d.nexusHaze * 1.5 + d.resonance * 1.2;
    gl.drivers[GLOW_CORE] = d.coreGlow;
    gl.drivers[GLOW_MATRIX] = 1 + d.resonance * 1.5;
    gl.sync();
    gl.uniforms.uAtmosphere.value = s.atmosphere;

    const amb = s.ambientParticles * (s.powerSaving ? 0.5 : 1);
    w.ambient.setCount(this.preset.ambient * Math.min(2, amb));
    w.ambient.uniforms.uGain!.value = 0.9 * L.ambient;
    w.ambient.uniforms.uCursor!.value.set(this.cursorWorld.x, this.cursorWorld.y, this.cursorWorld.z, this.cursorStrength);
    w.dissipation.uniforms.uGain!.value = 1;

    const fu = this.floor.uniforms;
    fu.uFloorBase.value.fromArray(L.floorBase);
    fu.uFloorGlow.value.fromArray(L.floorGlow);
    fu.uSky.value.fromArray(L.sky);
    fu.uReflect.value = L.reflection * s.reflections * 4.0;
    fu.uFloorLight.value = L.floorLight;
    fu.uAmbient.value = L.ambient * (0.6 + 0.4 * s.atmosphere);
    this.sky.uniforms.uSky.value.fromArray(L.sky);
    this.sky.uniforms.uFloorGlow.value.fromArray(L.floorGlow);
    (this.monolith.uniforms.uSky!.value as THREE.Vector3).fromArray(L.sky);

    const c = this.post.composite.uniforms;
    c.uBloom!.value = 0.11 * s.bloom * L.bloom;
    c.uStreak!.value = this.preset.streaks ? 0.12 * L.streak * s.bloom : 0;
    c.uExposure!.value = 1.0 * s.brightness * L.exposure * (1 + d.resonance * 0.06);
    c.uContrast!.value = s.contrast * L.contrast;
    c.uSaturation!.value = L.saturation;
    c.uTime!.value = wrapTime(this.now);
  }

  // ════════════════════════════════ render ════════════════════════════════

  render(): void {
    const w = this.world;
    if (!w) return;
    const r = this.renderer;
    const g = this.globals;
    const cam = this.rig.camera;
    this.sky.update(cam);

    // 1 · floor emission capture (top-down orthographic, emitters only)
    setPass(g, { width: this.capRT.width, height: this.capRT.height, pass: 2 });
    r.setRenderTarget(this.capRT);
    r.clear(true, true, false);
    r.render(this.scene, this.capCam);
    this.post.blur(r, this.capRT.texture, this.capTmp, this.emitNear, 1.0, 1.0);
    this.post.copy(r, this.capRT.texture, this.wideA);
    this.post.blur(r, this.wideA.texture, this.wideB, this.wideA, 1.6, 1.6);
    this.post.blur(r, this.wideA.texture, this.wideB, this.wideA, 3.2, 3.2);
    this.post.copy(r, this.wideA.texture, this.wideB);

    // 2 · planar reflection: the same camera through a mirror matrix (y → −y)
    this.mirror.projectionMatrix.copy(cam.projectionMatrix);
    this.mirror.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    this.mirror.matrixWorld.multiplyMatrices(this.mirrorMat, cam.matrixWorld);
    this.mirror.matrixWorldInverse.copy(this.mirror.matrixWorld).invert();
    setPass(g, { width: this.reflRT.width, height: this.reflRT.height, pass: 1 });
    r.setRenderTarget(this.reflRT);
    r.clear(true, true, false);
    r.render(this.scene, this.mirror);
    this.post.blur(r, this.reflRT.texture, this.reflTmp, this.reflBlur, 1.2, 2.6);
    this.post.blur(r, this.reflBlur.texture, this.reflTmp, this.reflBlur, 2.0, 4.5);

    // 3 · main HDR pass (MSAA): sky → floor → monolith → emitters (additive)
    setPass(g, { width: this.intW, height: this.intH, pass: 0 });
    r.setRenderTarget(this.mainRT);
    r.clear(true, true, false);
    r.render(this.scene, cam);

    // 4 · bloom, streaks, composite
    const bloom = this.post.bloom(r, this.mainRT.texture, 0.62, 0.5);
    const streak = this.post.streak(r);
    r.setViewport(0, 0, this.outW, this.outH);
    this.post.final(r, this.mainRT.texture, bloom, streak);
  }

  // ════════════════════════════════ input ════════════════════════════════

  private installInput(): void {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3);
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = new THREE.Vector3();
    const toWorld = (e: MouseEvent): THREE.Vector3 | null => {
      ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, this.rig.camera);
      return ray.ray.intersectPlane(plane, hit);
    };
    window.addEventListener('mousemove', (e) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -((e.clientY / window.innerHeight) * 2 - 1);
      this.rig.setPointer(nx, ny);
      const p = toWorld(e);
      if (p) this.cursorWorld.copy(p);
      this.lastPointerMove = this.now;
    });
    window.addEventListener('mousedown', (e) => {
      if (!this.settings.interactive || e.button !== 0 || !this.world) return;
      const p = toWorld(e);
      if (p) this.world.director.interact(p.x, p.z, this.now);
    });
    window.addEventListener('dblclick', () => {
      if (!this.settings.interactive || !this.world || !this.settings.resonance) return;
      this.world.director.triggerResonance(this.now);
    });
    window.addEventListener('keydown', (e) => {
      if (!this.world) return;
      if (e.key === 'r') this.world.director.triggerResonance(this.now);
      if (e.key === 'c') this.world.director.triggerCascade(this.now);
      if (e.key === 'd') this.world.director.triggerReconstruction(this.now);
      if (e.key === 's') this.applySettings({ showStats: !this.settings.showStats });
    });
  }

  // ════════════════════════════════ stats ════════════════════════════════

  private updateStats(dt: number): void {
    const show = this.settings.showStats || this.runtime.debug;
    if (!this.statsEl) return;
    this.statsEl.style.display = show ? 'block' : 'none';
    if (!show) return;
    this.statsTimer -= dt;
    if (this.statsTimer > 0) return;
    this.statsTimer = 0.5;
    const info = this.renderer.info;
    const w = this.world!;
    this.statsEl.textContent = [
      `SYNAPSE  ${this.qualityId.toUpperCase()}  ${this.settings.mode}  cam:${this.settings.camera}`,
      `fps ${this.perf.fps.toFixed(1)}   frame ${this.perf.emaInterval.toFixed(2)} ms   p95 ${this.perf.percentile(0.95).toFixed(2)} ms   cpu ${this.perf.emaCpu.toFixed(2)} ms`,
      `output ${this.outW}×${this.outH}   internal ${this.intW}×${this.intH}   scale ${this.adaptiveScale.toFixed(2)}`,
      `draw calls ${info.render.calls}   tris ${(info.render.triangles / 1000).toFixed(0)}k   glyphs ${w.matrix.instanceCount}   fibres ${w.fiberCount}`,
      `photons ${w.photons.active}/${w.photons.capacity}   waves ${w.waves.count}   scheduled ${w.director.scheduler.size}   seed ${w.seed}`,
      ...w.director.log,
    ].join('\n');
  }

  /** Capture / test hooks. */
  get worldState() {
    return this.world;
  }

  stats() {
    const w = this.world!;
    return {
      fps: this.perf.fps,
      frameMs: this.perf.emaInterval,
      p95: this.perf.percentile(0.95),
      cpuMs: this.perf.emaCpu,
      output: [this.outW, this.outH],
      internal: [this.intW, this.intH],
      adaptiveScale: this.adaptiveScale,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      glyphs: w.matrix.instanceCount,
      fibers: w.fiberCount,
      photons: w.photons.active,
      photonCapacity: w.photons.capacity,
      dropped: w.photons.dropped,
      waves: w.waves.count,
      scheduled: w.director.scheduler.size,
      quality: this.qualityId,
      memory: this.renderer.info.memory,
      programs: this.renderer.info.programs?.length ?? 0,
      log: [...w.director.log],
      now: this.now,
    };
  }
}
