import * as THREE from 'three';
import { fallbackAircraft } from '../../assets/fallbacks';
import { liveryTexture, windowTexture } from '../../assets/livery';
import { loadModel } from '../../assets/modelLoader';
import { lookupAirline, lookupType, MODELS, type Livery, type ModelId, type ModelSpec } from '../../assets/aircraftRegistry';
import type { AircraftState } from '../../data/types';
import { angleDiff, DEG, FT, headingToYaw, KT, wgs84ToEnu } from '../../geo/enu';
import type { Layout } from '../../geo/layoutData';
import { RUNWAYS, resolveEnd } from '../../geo/runways';
import { lightGeometry, lightMaterial, type LightDef } from '../airport/lights';
import { G, patch } from '../shaderPatches';
import { DeadReckoner, type Pose } from './deadReckoning';

const MAX = 160, SLOTS = 9;
const LIGHT_NODES = ['nav_l', 'nav_r', 'tail', 'strobe_l', 'strobe_r', 'beacon_top', 'landing_l', 'landing_r', 'taxi'] as const;

export interface Tracked {
  state: AircraftState; airline: ReturnType<typeof lookupAirline>; typeName: string; spec: ModelSpec; scale: number;
  root: THREE.Group; position: THREE.Vector3; pose: Pose; radius: number;
}
interface Entity extends Tracked {
  dr: DeadReckoner; seen: number; yaw: number; pitch: number; bank: number; prevHdg: number; turn: number; snapX: number; snapY: number; prevGs: number; accel: number;
  lod0: THREE.Object3D | null; lod1: THREE.Object3D | null; gear: THREE.Object3D[]; prop: THREE.Object3D | null; nodes: THREE.Vector3[]; phase: number;
}

/** Nearest-centreline lookup used to keep reported ground positions on real pavement. */
class Centrelines {
  private cells = new Map<string, number[]>(); private seg: number[] = [];
  constructor(l: Layout) {
    const add = (a: number, b: number, c: number, d: number) => { const i = this.seg.length; this.seg.push(a, b, c, d); const n = Math.ceil(Math.hypot(c - a, d - b) / 25) || 1, done = new Set<string>(); for (let k = 0; k <= n; k++) { const key = `${Math.floor((a + ((c - a) * k) / n) / 50)},${Math.floor((b + ((d - b) * k) / n) / 50)}`; if (!done.has(key)) { done.add(key); (this.cells.get(key) ?? this.cells.set(key, []).get(key)!).push(i); } } };
    for (const t of l.taxi) for (let i = 2; i < t.pts.length; i += 2) add(t.pts[i - 2], t.pts[i - 1], t.pts[i], t.pts[i + 1]);
    for (const r of RUNWAYS) { const e = resolveEnd(r, 0); add(e.x, e.y, e.x + e.ux * e.length, e.y + e.uy * e.length); }
  }
  nearest(x: number, y: number, hdg: number, max: number): [number, number] | null {
    let best: [number, number] | null = null, bd = max; const cx = Math.floor(x / 50), cy = Math.floor(y / 50);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of this.cells.get(`${cx + i},${cy + j}`) ?? []) {
      const [a, b, c, d] = [this.seg[s], this.seg[s + 1], this.seg[s + 2], this.seg[s + 3]], dx = c - a, dy = d - b, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / l2)), px = a + dx * t, py = b + dy * t, q = Math.hypot(px - x, py - y);
      if (q < bd && Math.abs(dx * Math.sin(hdg * DEG) + dy * Math.cos(hdg * DEG)) / Math.sqrt(l2) > 0.85) { bd = q; best = [px, py]; }
    }
    return best;
  }
}

export class AircraftManager {
  readonly group = new THREE.Group();
  private models = new Map<ModelId, THREE.Group>(); private list = new Map<string, Entity>(); private liveries = new Map<string, THREE.Material>();
  private lines: Centrelines; private points: THREE.Points; private reflect: THREE.Points; private geo: THREE.BufferGeometry; private pools: THREE.InstancedMesh;

  constructor(private layout: Layout) {
    this.lines = new Centrelines(layout); this.group.name = 'aircraft';
    this.geo = lightGeometry(Array.from({ length: MAX * SLOTS }, (): LightDef => ({ p: [0, 0, -999], c: [1, 1, 1], i: 0 })));
    for (const k of ['position', 'aColor', 'aData', 'aDir']) (this.geo.getAttribute(k) as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.points = new THREE.Points(this.geo, lightMaterial()); this.reflect = new THREE.Points(this.geo, lightMaterial(true)); this.reflect.visible = false;
    for (const p of [this.points, this.reflect]) { p.frustumCulled = false; p.renderOrder = 21; this.group.add(p); }
    const pool = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { uNight: G.uNight },
      vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 vQ; void main(){ vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);\n#include <logdepthbuf_vertex>\n }',
      fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nvarying vec2 vQ; uniform float uNight; void main(){\n#include <logdepthbuf_fragment>\n float a = pow(max(0.0, 1.0 - length(vQ * 2.0)), 1.6); gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * a * 0.020 * uNight, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }' });
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pool, MAX); this.pools.frustumCulled = false; this.pools.renderOrder = 18; this.pools.count = 0; this.group.add(this.pools);
  }

  async load(): Promise<void> {
    await Promise.all((Object.keys(MODELS) as ModelId[]).map(async (id) => { this.models.set(id, await loadModel(id, () => fallbackAircraft(id))); }));
  }

  get aircraft(): Iterable<Tracked> { return this.list.values(); }
  get count(): number { return this.list.size; }
  find(id: string): Tracked | undefined { return this.list.get(id); }
  clear(): void { for (const e of this.list.values()) this.group.remove(e.root); this.list.clear(); }

  /** Feeds a batch of reports. Live batches arrive every few seconds, demo batches every frame. */
  ingest(states: AircraftState[], now: number): void {
    for (const s of states) {
      let e = this.list.get(s.id);
      if (!e) { if (this.list.size >= MAX) continue; e = this.spawn(s, now); }
      else if (e.state.type !== s.type || e.state.callsign !== s.callsign) { this.group.remove(e.root); this.list.delete(s.id); e = this.spawn(s, now); }
      e.state = s; e.seen = now; if (!s.exact) e.dr.push(s, now);
    }
  }

  private livery(l: Livery, id: ModelId): THREE.Material {
    const key = `${l.key}|${id}`; let m = this.liveries.get(key);
    if (!m) {
      const metal = l.key === 'american'; m = patch(new THREE.MeshStandardMaterial({ map: liveryTexture(l, id), emissiveMap: windowTexture(id), emissive: 0xffffff, roughness: metal ? 0.34 : 0.27, metalness: metal ? 0.3 : 0, envMapIntensity: 1 }), { key: 'livery', emissive: 'totalEmissiveRadiance *= uNight * 0.16;' });
      this.liveries.set(key, m);
    }
    return m;
  }

  private spawn(s: AircraftState, now: number): Entity {
    const t = lookupType(s.type, s.category), spec = MODELS[t.model], airline = lookupAirline(s.callsign, s.id), root = new THREE.Group(), body = this.models.get(t.model)!.clone(), mat = this.livery(airline.livery, t.model);
    body.traverse((o) => { if (o instanceof THREE.Mesh && !Array.isArray(o.material) && (o.material as THREE.Material).name.startsWith('livery')) o.material = mat; });
    body.scale.setScalar(t.scale); root.add(body); root.rotation.order = 'YXZ'; body.updateMatrixWorld(true);
    const all: THREE.Object3D[] = []; body.traverse((o) => { if (o.name.startsWith('gear')) all.push(o); });
    const e: Entity = {
      state: s, airline, typeName: t.name, spec, scale: t.scale, root, position: root.position, radius: Math.max(spec.length, spec.span) * t.scale * 0.5, pose: { x: 0, y: 0, z: 0, track: 0, gsKt: 0, vsFpm: 0, turnRate: 0 },
      dr: new DeadReckoner(), seen: now, yaw: NaN, pitch: 0, bank: 0, prevHdg: NaN, turn: 0, snapX: 0, snapY: 0, prevGs: s.gsKt, accel: 0,
      lod0: body.getObjectByName('LOD0') ?? null, lod1: body.getObjectByName('LOD1') ?? null, gear: t.model === 'c172' ? [] : all, prop: body.getObjectByName('prop') ?? null, phase: (parseInt(s.id.replace(/\D/g, '') || '7', 10) % 97) / 97,
      nodes: LIGHT_NODES.map((n) => { const o = body.getObjectByName(`light_${n}`); return o ? o.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, -999, 0); }),
    };
    this.list.set(s.id, e); this.group.add(root); return e;
  }

  /** Stationary aircraft often report no heading: use the stand they are parked on. */
  private standHeading(x: number, y: number): number | null {
    let best: number | null = null, bd = 45;
    for (const s of this.layout.stands) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = s.hdg; } } return best;
  }

  update(dt: number, now: number, cam: THREE.PerspectiveCamera): void {
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute, col = this.geo.getAttribute('aColor') as THREE.BufferAttribute, dat = this.geo.getAttribute('aData') as THREE.BufferAttribute, dir = this.geo.getAttribute('aDir') as THREE.BufferAttribute;
    const v = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(); let slot = 0, pool = 0;
    for (const e of this.list.values()) {
      const s = e.state, stale = (now - e.seen) / 1000;
      if (stale > (s.onGround ? 60 : 30)) { this.group.remove(e.root); this.list.delete(s.id); continue; }
      let p: Pose;
      if (s.exact) { const g = wgs84ToEnu(s.lat, s.lon, s.altFt); p = { x: g.x, y: g.y, z: s.onGround ? 0 : Math.max(0, g.z), track: s.track ?? 0, gsKt: s.gsKt, vsFpm: s.vsFpm, turnRate: 0 }; }
      else p = e.dr.sample(now);
      const first = Number.isNaN(e.yaw);

      // Heading: reported, else track while moving, else the stand.
      let hdg = s.exact ? s.heading! : p.gsKt > 4 || !s.onGround ? p.track : s.heading ?? this.standHeading(p.x, p.y) ?? (first ? p.track : e.yaw);
      if (!s.exact && s.onGround && p.gsKt > 4) {                       // soft lateral snap to the centreline being followed
        const n = this.lines.nearest(p.x, p.y, p.track, p.gsKt > 60 ? 30 : 16), k = 1 - Math.exp(-dt / 0.9);
        e.snapX += ((n ? n[0] - p.x : 0) - e.snapX) * k; e.snapY += ((n ? n[1] - p.y : 0) - e.snapY) * k;
      } else { const k = 1 - Math.exp(-dt / 2); if (!s.onGround) { e.snapX -= e.snapX * k; e.snapY -= e.snapY * k; } }
      p.x += e.snapX; p.y += e.snapY;
      if (first) { e.yaw = hdg; e.prevHdg = hdg; }
      e.yaw = (e.yaw + angleDiff(hdg, e.yaw) * (1 - Math.exp(-dt / (s.exact ? 0.25 : 0.5))) + 360) % 360;
      const rate = dt > 0 ? angleDiff(e.yaw, e.prevHdg) / dt : 0; e.prevHdg = e.yaw; e.turn += (rate - e.turn) * (1 - Math.exp(-dt / 0.9));
      if (dt > 0) e.accel += (((p.gsKt - e.prevGs) / dt) - e.accel) * (1 - Math.exp(-dt / 1.5)); e.prevGs = p.gsKt;

      // Attitude. ADS-B carries none, so derive it from the flight path.
      const air = p.z > 0.15, ms = Math.max(p.gsKt * KT, 20); let pitch = 0, bank = 0;
      if (air) {
        const gamma = Math.atan2((p.vsFpm * FT) / 60, ms) / DEG, slow = THREE.MathUtils.clamp((230 - p.gsKt) / 90, 0, 1), heavy = e.spec.span > 50 ? 1 : 0;
        pitch = gamma + (p.vsFpm > 300 ? 2.5 + 3 * slow : 1.2 + 4.2 * slow);
        if (p.vsFpm < 0 && p.z < 16) pitch += (3.2 + heavy) * (1 - p.z / 16);  // flare
        pitch = THREE.MathUtils.clamp(pitch, -5, 17); bank = -THREE.MathUtils.clamp(Math.atan((ms * e.turn * DEG) / 9.81) / DEG, -30, 30) * THREE.MathUtils.smoothstep(p.z, 5, 60);
      } else if (p.gsKt > (e.spec.id === 'c172' ? 48 : 128) && e.accel > 0.5) pitch = 7; // rotation
      else if (p.gsKt > 90 && e.accel < 0) pitch = 1.2;                         // nose lowered after touchdown
      const kp = first ? 1 : 1 - Math.exp(-dt / 0.9); e.pitch += (pitch - e.pitch) * kp; e.bank += (bank - e.bank) * kp;
      e.pose = p; e.root.position.set(p.x, p.z, -p.y); e.root.rotation.set(e.pitch * DEG, headingToYaw(e.yaw), e.bank * DEG);

      const d = e.root.position.distanceTo(cam.position), near = d < 420 * (e.radius / 18) * (50 / cam.fov);
      e.root.visible = d < 32000; if (e.lod1 && e.lod0) { e.lod0.visible = near; e.lod1.visible = !near; }
      const gearDown = !air || (p.z < 620 && p.vsFpm < 150) || p.z < 45; for (const g of e.gear) g.visible = gearDown;
      if (e.prop && e.state.gsKt > 0.5) e.prop.rotation.z += dt * 95;

      // Exterior lights
      if (slot < MAX) {
        e.root.updateMatrixWorld(); const h = e.yaw * DEG, fx = Math.sin(h), fz = -Math.cos(h), parked = s.phase === 'parked' || (s.onGround && p.gsKt < 0.5), runway = !air && (p.gsKt > 45 || s.phase === 'line-up' || s.phase === 'takeoff'), low = air && p.z < 3050;
        const set = (i: number, c: readonly number[], I: number, kind: number, ph: number, dx: number, dz: number, size: number, day: number) => { const k = slot * SLOTS + i; v.copy(e.nodes[i]).applyMatrix4(e.root.matrixWorld); pos.setXYZ(k, v.x, v.y, v.z); col.setXYZ(k, c[0], c[1], c[2]); dat.setXYZW(k, I, kind, ph, day); dir.setXYZ(k, dx, dz, size); };
        const on = parked ? 0 : 1, land = runway || low ? 5.5 : 0, taxi = !parked && !air ? 1.6 : land * 0.4;
        set(0, [1, 0.05, 0.03], 1.1, 0, 0, fx * 0.5 + fz, fz * 0.5 - fx, 0.8, 0.25); set(1, [0.04, 1, 0.35], 1.1, 0, 0, fx * 0.5 - fz, fz * 0.5 + fx, 0.8, 0.25); set(2, [1, 0.95, 0.85], 0.8, 0, 0, -fx, -fz, 0.7, 0.2);
        const st = air || runway ? 1 : 0; set(3, [0.9, 0.95, 1], 0.95 * st, 3, e.phase, 0, 0, 1.6, 0.6); set(4, [0.9, 0.95, 1], 0.95 * st, 3, e.phase, 0, 0, 1.6, 0.6); set(5, [1, 0.08, 0.04], 0.8 * on, 4, e.phase, 0, 0, 1.2, 0.5);
        set(6, [1, 0.96, 0.88], land, 0, 0, fx, fz, 2.4, 0.75); set(7, [1, 0.96, 0.88], land, 0, 0, fx, fz, 2.4, 0.75); set(8, [1, 0.95, 0.85], taxi, 0, 0, fx, fz, 1.6, 0.4); slot++;
        if (G.uNight.value > 0.05 && (land || taxi) && p.z < 60 && pool < MAX) { const L = runway || air ? 130 : 62, W = L * 0.42, reach = L * 0.5 + e.spec.wheelbase + p.z * 4; M.compose(v.set(p.x + fx * reach, 0.13, -p.y + fz * reach), Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingToYaw(e.yaw)), new THREE.Vector3(W, 1, L)); this.pools.setMatrixAt(pool++, M); }
      }
    }
    for (let k = slot * SLOTS; k < MAX * SLOTS; k++) dat.setX(k, 0);
    pos.needsUpdate = col.needsUpdate = dat.needsUpdate = dir.needsUpdate = true; this.geo.setDrawRange(0, slot * SLOTS);
    this.pools.count = pool; this.pools.instanceMatrix.needsUpdate = true; this.reflect.visible = G.uWet.value > 0.3 && G.uSnow.value < 0.1;
  }

  /** Aircraft nearest the pointer: generous for distant dots, bounded by the hull up close. */
  pick(ndc: THREE.Vector2, cam: THREE.PerspectiveCamera, height: number): Tracked | null {
    let best: Tracked | null = null, bs = Infinity; const v = new THREE.Vector3(), f = height / 2;
    for (const e of this.list.values()) {
      v.copy(e.root.position); v.y += e.spec.depth * e.scale * 0.8; const d = v.distanceTo(cam.position); v.project(cam); if (v.z > 1) continue;
      const px = Math.hypot((v.x - ndc.x) * f * cam.aspect, (v.y - ndc.y) * f), size = Math.max(22, (e.radius * 0.8 * f) / (d * Math.tan((cam.fov * DEG) / 2)));
      if (px < size) { const score = px / size + d * 1e-4; if (score < bs) { bs = score; best = e; } }
    }
    return best;
  }
}
