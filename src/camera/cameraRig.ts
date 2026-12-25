import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEG } from '../geo/enu';
import { runwayEnd, runwayPoint } from '../geo/runways';
import type { Airport } from '../scene/airport/airport';
import type { ViewKind } from '../scene/atmosphere/atmosphere';

const EYE = 1.7;
/** Spotting positions on the infield grass, looking across the runway toward the terminals. */
const SPOTS = [
  { name: 'Runway 4R/22L', end: '4R', along: 720, right: 50, look: 318 },
  { name: 'Runway 33L', end: '33L', along: 480, right: 50, look: 268 },
] as const;

/** Walk, tower-cab and orbit cameras behind one interface. */
export class CameraRig {
  mode: ViewKind = 'orbit'; readonly orbit: OrbitControls; spot = 0; onLock: (locked: boolean) => void = () => {};
  followed: (() => THREE.Vector3 | null) | null = null;
  private keys = new Set<string>(); private yaw = 0; private pitch = 0; private walk = new THREE.Vector3(); private vel = new THREE.Vector3(); private cab = new THREE.Vector3(); private bob = 0;
  private orbitPos = new THREE.Vector3(-1850, 780, 2050); private saved: Record<'walk' | 'tower', [number, number]> = { walk: [0, 0], tower: [0, 0] }; private zoom = 1; private drag = false; private lastTarget: THREE.Vector3 | null = null;

  constructor(readonly camera: THREE.PerspectiveCamera, private el: HTMLElement, private airport: Airport) {
    this.orbit = new OrbitControls(camera, el); this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.06; this.orbit.minDistance = 25; this.orbit.maxDistance = 14000; this.orbit.maxPolarAngle = 88.5 * DEG; this.orbit.zoomToCursor = true; this.orbit.target.set(-150, 0, 120); camera.position.copy(this.orbitPos);
    this.cab.copy(airport.cabEye); this.saved.tower = [-76 * DEG, -8 * DEG]; this.respawn(0);
    addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) this.keys.add(e.code); }); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => this.onLock(this.locked));
    el.addEventListener('pointerdown', (e) => { if (this.mode !== 'orbit' && !this.locked && e.button === 0) this.drag = true; }); addEventListener('pointerup', () => { this.drag = false; });
    addEventListener('mousemove', (e) => { if (this.mode === 'orbit' || !(this.locked || this.drag)) return; const k = (this.locked ? 0.0021 : -0.0032) / this.zoom; this.yaw -= e.movementX * k; this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * k, -1.5, 1.5); });
    el.addEventListener('wheel', (e) => { if (this.mode === 'orbit') return; e.preventDefault(); this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(-e.deltaY * 0.0012), 1, 12); }, { passive: false });
  }
  get locked(): boolean { return document.pointerLockElement === this.el; }
  lock(): void { if (this.mode !== 'orbit') void this.el.requestPointerLock()?.catch?.(() => {}); }
  get spotName(): string { return SPOTS[this.spot].name; }

  respawn(i = (this.spot + 1) % SPOTS.length): void {
    this.spot = i; const s = SPOTS[i], [x, y] = runwayPoint(runwayEnd(s.end), s.along, s.right); this.walk.set(x, EYE, -y); this.saved.walk = [-s.look * DEG, -0.01]; if (this.mode === 'walk') [this.yaw, this.pitch] = this.saved.walk;
  }
  setMode(m: ViewKind): void {
    if (this.mode !== 'orbit') this.saved[this.mode] = [this.yaw, this.pitch]; else this.orbitPos.copy(this.camera.position);
    if (m === 'orbit' && this.locked) document.exitPointerLock();
    this.mode = m; this.zoom = 1; this.vel.set(0, 0, 0); this.orbit.enabled = m === 'orbit'; this.camera.up.set(0, 1, 0);
    if (m === 'orbit') { this.camera.position.copy(this.orbitPos); this.orbit.update(); } else [this.yaw, this.pitch] = this.saved[m];
    this.camera.near = m === 'orbit' ? 1 : 0.08; this.camera.updateProjectionMatrix(); this.lastTarget = null;
  }
  /** Direct placement, used by URL parameters. */
  place(pos: THREE.Vector3, target: THREE.Vector3): void { this.camera.position.copy(pos); this.orbit.target.copy(target); this.orbit.update(); }
  look(headingDeg: number, pitchDeg: number, zoom = 1): void { this.yaw = -headingDeg * DEG; this.pitch = pitchDeg * DEG; this.zoom = zoom; }
  moveTo(x: number, y: number): void { this.walk.set(x, EYE, -y); }

  update(dt: number): void {
    const k = this.keys, f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), run = k.has('ShiftLeft') || k.has('ShiftRight');
    const base = this.mode === 'tower' ? 62 : this.mode === 'walk' ? 64 : 50, fov = base / this.zoom;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * 14)); this.camera.updateProjectionMatrix(); }
    if (this.mode === 'orbit') {
      const t = this.followed?.(); if (t) { if (this.lastTarget) this.camera.position.add(t.clone().sub(this.lastTarget)); else { const off = this.camera.position.clone().sub(this.orbit.target).setLength(Math.min(260, this.camera.position.distanceTo(this.orbit.target))); this.camera.position.copy(t).add(off); } this.orbit.target.copy(t); this.lastTarget = t.clone(); } else this.lastTarget = null;
      this.orbit.update(); if (this.camera.position.y < 2) this.camera.position.y = 2; return;
    }
    const n = Math.hypot(f, r) || 1, speed = this.mode === 'tower' ? 1.3 : run ? 9 : 2.6, s = Math.sin(this.yaw), c = Math.cos(this.yaw), want = new THREE.Vector3((-s * f + c * r) / n, 0, (-c * f - s * r) / n).multiplyScalar(f || r ? speed : 0);
    this.vel.lerp(want, 1 - Math.exp(-dt * 9)); const p = this.mode === 'tower' ? this.cab : this.walk;
    if (this.mode === 'tower') {
      p.addScaledVector(this.vel, dt); const o = this.airport.cabCentre, d = Math.hypot(p.x - o.x, p.z - o.z), max = 3.0; if (d > max) { p.x = o.x + ((p.x - o.x) * max) / d; p.z = o.z + ((p.z - o.z) * max) / d; }
      p.y += ((f || r ? o.y + 1.62 : this.airport.cabEye.y) - p.y) * (1 - Math.exp(-dt * 4)); this.camera.position.copy(p);
    } else {
      const ok = (x: number, z: number) => this.airport.isLand(x, -z) && !this.airport.blocked(x, -z), nx = p.x + this.vel.x * dt, nz = p.z + this.vel.z * dt;
      if (this.vel.lengthSq() > 1e-4) { if (ok(nx, nz)) { p.x = nx; p.z = nz; } else if (ok(nx, p.z)) p.x = nx; else if (ok(p.x, nz)) p.z = nz; }
      const v = this.vel.length(); this.bob += v * dt * 2.1; this.camera.position.set(p.x, EYE + Math.sin(this.bob * 2) * 0.018 * Math.min(1, v / 2.6), p.z);
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
