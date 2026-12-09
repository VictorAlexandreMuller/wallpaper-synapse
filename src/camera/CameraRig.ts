import * as THREE from 'three';
import type { CameraModeId } from '../config/settings';
import { LAYOUT } from '../layout/layout';
import { Rng } from '../core/random';
import { damp, lerp, smootherstep } from '../core/time';

/** A camera "shot" in orbit space around a target. Angles in degrees. */
interface Shot {
  yaw: number;
  pitch: number;
  fov: number;
  target: [number, number, number];
  /** ≥ 1: extra distance over the tight auto-fit (never crops the core). */
  dist: number;
  /** Depth-of-field aperture for this shot (0 = pinhole). */
  aperture: number;
  /** Which bounds must stay in frame: 0 core, 1 everything, 2 close-up (monolith may sit at the edge). */
  fit: 0 | 1 | 2;
}

const SHOTS: Record<string, Shot> = {
  // Reference 1 — top-down, the architecture as a flat luminous diagram on the navy table
  frontal: { yaw: 0, pitch: -90, fov: 30, target: [-0.55, 0.3, 0], dist: 1.0, aperture: 0.6, fit: 1 },
  // Reference 2 — oblique, low, shallow depth of field, reflections in the glass
  perspective: { yaw: 32, pitch: -24, fov: 42, target: [1.2, 0.35, -1.6], dist: 1.0, aperture: 15, fit: 2 },
  balanced: { yaw: 8, pitch: -60, fov: 31, target: [-0.4, 0.3, 0.2], dist: 1.0, aperture: 5, fit: 0 },
  elevated: { yaw: -6, pitch: -70, fov: 31, target: [-0.6, 0.3, 0.3], dist: 1.0, aperture: 3.5, fit: 1 },
  lateral: { yaw: 34, pitch: -41, fov: 33, target: [1.0, 0.35, -1.0], dist: 1.0, aperture: 10, fit: 0 },
  panoramic: { yaw: -4, pitch: -48, fov: 38, target: [-0.6, 0.3, 0.4], dist: 1.02, aperture: 7, fit: 1 },
  intermediate: { yaw: 14, pitch: -75, fov: 30, target: [-0.4, 0.3, 0.2], dist: 1.0, aperture: 2.5, fit: 1 },
  low: { yaw: 12, pitch: -34, fov: 35, target: [0.8, 0.35, 0.5], dist: 1.0, aperture: 12, fit: 0 },
};

/** "Home" shot each mode collapses toward as motion amplitude goes to 0. */
const HOME = SHOTS.balanced!;

export const SHOT_NAMES = Object.keys(SHOTS);

const CINEMATIC_SEQUENCE = ['frontal', 'intermediate', 'balanced', 'perspective', 'panoramic', 'elevated', 'lateral', 'balanced', 'low', 'intermediate'];

/**
 * Cinematic camera: slow continuous interpolation between shots in orbit space
 * (yaw/pitch/fov/target), auto-framing for any aspect ratio (closed-form fit of the
 * composition bounds), low-frequency procedural drift and optional cursor micro-parallax.
 * Orientation comes from a quaternion built from yaw/pitch; interpolating the orbit
 * parameters (instead of slerping raw quaternions) keeps the horizon level at all times.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraModeId = 'cinematic';
  /** 0..2 user amplitude (1 = default, deliberately reduced). */
  amount = 1;
  parallax = true;
  focusDist = 30;
  aperture = 0;
  /** Capture/test override: hold one named shot exactly (no drift, no parallax). */
  fixedShot: string | null = null;

  private rng: Rng;
  private seqIndex = 0;
  private from: Shot = { ...SHOTS.frontal! };
  private to: Shot = { ...SHOTS.frontal! };
  private segStart = 0;
  private segHold = 60;
  private segMove = 30;
  private cur: Shot = { ...SHOTS.frontal! };
  private smoothed: Shot | null = null;
  private pointer = new THREE.Vector2();
  private pointerSmooth = new THREE.Vector2();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private fwd = new THREE.Vector3();
  private aspect = 16 / 9;

  constructor(seed: number) {
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 600);
    this.rng = new Rng(seed ^ 0xc0ffee);
    this.seqIndex = 0;
  }

  setPointer(nx: number, ny: number): void {
    this.pointer.set(nx, ny);
  }

  setAspect(a: number): void {
    this.aspect = a;
    this.camera.aspect = a;
  }

  /** Effective shot for a named shot under the current amplitude. */
  private scaled(name: string, amp: number): Shot {
    const s = SHOTS[name] ?? HOME;
    if (name === 'frontal' && this.mode === 'frontal') return s;
    const k = Math.min(1, amp);
    return {
      yaw: lerp(HOME.yaw, s.yaw, k),
      pitch: lerp(HOME.pitch, s.pitch, k),
      fov: lerp(HOME.fov, s.fov, k),
      target: [lerp(HOME.target[0], s.target[0], k), lerp(HOME.target[1], s.target[1], k), lerp(HOME.target[2], s.target[2], k)],
      dist: lerp(HOME.dist, s.dist, k),
      aperture: lerp(HOME.aperture, s.aperture, k),
      fit: s.fit,
    };
  }

  private nextSegment(now: number, amp: number, showcase: boolean): void {
    this.from = { ...this.cur, target: [...this.cur.target] as [number, number, number] };
    this.seqIndex = (this.seqIndex + 1) % CINEMATIC_SEQUENCE.length;
    // occasionally skip ahead for variety (seeded)
    if (this.rng.chance(0.25)) this.seqIndex = (this.seqIndex + 1) % CINEMATIC_SEQUENCE.length;
    this.to = this.scaled(CINEMATIC_SEQUENCE[this.seqIndex]!, amp);
    this.segStart = now;
    this.segMove = showcase ? this.rng.range(14, 22) : this.rng.range(26, 42);
    this.segHold = showcase ? this.rng.range(10, 18) : this.rng.range(30, 70);
  }

  reset(now: number): void {
    const start = this.mode === 'perspective' ? 'perspective' : this.mode === 'frontal' ? 'frontal' : this.mode === 'cinematic' || this.mode === 'showcase' ? 'frontal' : 'balanced';
    const amp = this.mode === 'showcase' ? 1 : 0.55 * this.amount;
    this.cur = this.scaled(start, start === 'frontal' ? 1 : amp);
    this.from = { ...this.cur };
    this.to = { ...this.cur };
    this.segStart = now;
    this.segMove = 1;
    this.segHold = this.mode === 'showcase' ? 12 : 40;
    this.smoothed = null;
  }

  update(now: number, dt: number): void {
    const showcase = this.mode === 'showcase';
    const amp = showcase ? 1.0 : 0.55 * this.amount;
    let shot: Shot;
    if (this.fixedShot && SHOTS[this.fixedShot]) {
      const f = SHOTS[this.fixedShot]!;
      this.smoothed = { ...f, target: [...f.target] as [number, number, number] };
      this.apply(this.smoothed);
      return;
    }
    switch (this.mode) {
      case 'static':
        shot = this.scaled('balanced', 1);
        break;
      case 'frontal':
        shot = { ...SHOTS.frontal! };
        break;
      case 'perspective':
        shot = this.scaled('perspective', 1);
        break;
      case 'interactive':
        shot = this.scaled('balanced', 1);
        break;
      default: {
        const t = now - this.segStart;
        if (t > this.segMove + this.segHold) {
          this.cur = { ...this.to };
          this.nextSegment(now, amp, showcase);
        }
        const k = smootherstep((now - this.segStart) / this.segMove);
        shot = {
          yaw: lerp(this.from.yaw, this.to.yaw, k),
          pitch: lerp(this.from.pitch, this.to.pitch, k),
          fov: lerp(this.from.fov, this.to.fov, k),
          target: [
            lerp(this.from.target[0], this.to.target[0], k),
            lerp(this.from.target[1], this.to.target[1], k),
            lerp(this.from.target[2], this.to.target[2], k),
          ],
          dist: lerp(this.from.dist, this.to.dist, k),
          aperture: lerp(this.from.aperture, this.to.aperture, k),
          fit: k < 0.5 ? this.from.fit : this.to.fit,
        };
        this.cur = shot;
        break;
      }
    }

    // procedural drift (very low frequency, amplitude scaled by user motion)
    const driftAmp = this.mode === 'static' || this.mode === 'frontal' ? 0 : (showcase ? 1.6 : 0.9) * Math.min(this.amount, 1.5);
    const yawD = driftAmp * (Math.sin(now * 0.021) * 1.2 + Math.sin(now * 0.0083 + 1.3) * 0.8);
    const pitchD = driftAmp * (Math.sin(now * 0.017 + 0.7) * 0.7);
    const distD = 1 + driftAmp * 0.012 * Math.sin(now * 0.013 + 2.1);

    // cursor micro-parallax
    const pk = damp(dt, 0.9);
    this.pointerSmooth.lerp(this.pointer, pk);
    const pAmp = this.mode === 'interactive' ? 4.5 : this.parallax ? 1.1 : 0;

    const target: Shot = {
      ...shot,
      yaw: shot.yaw + yawD + this.pointerSmooth.x * pAmp,
      pitch: Math.max(-90, Math.min(-18, shot.pitch + pitchD + this.pointerSmooth.y * pAmp * 0.6)),
      dist: shot.dist * distD,
    };

    // critically-damped smoothing so mode switches are never cuts
    if (!this.smoothed) this.smoothed = { ...target, target: [...target.target] as [number, number, number] };
    const s = this.smoothed;
    const k = damp(dt, this.mode === 'interactive' ? 0.5 : 1.6);
    s.yaw += (target.yaw - s.yaw) * k;
    s.pitch += (target.pitch - s.pitch) * k;
    s.fov += (target.fov - s.fov) * k;
    s.dist += (target.dist - s.dist) * k;
    s.aperture += (target.aperture - s.aperture) * k;
    for (let i = 0; i < 3; i++) s.target[i] = s.target[i]! + (target.target[i]! - s.target[i]!) * k;
    s.fit = target.fit;
    this.apply(s);
  }

  /** Builds orientation, solves the framing distance in closed form and places the camera. */
  private apply(s: Shot): void {
    const cam = this.camera;
    cam.fov = s.fov;
    cam.aspect = this.aspect;
    this.e.set(THREE.MathUtils.degToRad(s.pitch), THREE.MathUtils.degToRad(s.yaw), 0, 'YXZ');
    this.q.setFromEuler(this.e);
    cam.quaternion.copy(this.q);

    const b = s.fit === 1 ? LAYOUT.allBounds : s.fit === 2 ? LAYOUT.closeBounds : LAYOUT.coreBounds;
    const tanY = Math.tan(THREE.MathUtils.degToRad(s.fov) / 2);
    const tanX = tanY * this.aspect;
    const mx = 0.93;
    const my = 0.86;
    const inv = this.q.clone().invert();
    const v = new THREE.Vector3();
    let d = 0;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]);
      v.sub(new THREE.Vector3(...s.target)).applyQuaternion(inv);
      // view space: camera looks down −Z; point depth = d − v.z
      d = Math.max(d, v.z + Math.abs(v.x) / (tanX * mx), v.z + Math.abs(v.y) / (tanY * my));
    }
    d *= s.dist;
    this.fwd.set(0, 0, -1).applyQuaternion(this.q);
    cam.position.set(s.target[0] - this.fwd.x * d, s.target[1] - this.fwd.y * d, s.target[2] - this.fwd.z * d);
    cam.near = Math.max(0.5, d * 0.25);
    cam.far = d * 6 + 200;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    this.focusDist = d;
    this.aperture = s.aperture;
  }

  /** Distance from the camera to a world point (for focus pulls). */
  depthOf(p: THREE.Vector3): number {
    return p.clone().applyMatrix4(this.camera.matrixWorldInverse).z * -1;
  }
}
