import * as THREE from 'three';
import type { Layout } from '../geo/layoutData';
import { MODELS, type ModelId } from './aircraftRegistry';

/** Simple stand-ins used when a GLB has not been generated. Node and material names match the real assets. */
const mat = (name: string, color: number, roughness = 0.6, metalness = 0) => { const m = new THREE.MeshStandardMaterial({ color, roughness, metalness }); m.name = name; return m; };
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
const node = (name: string, x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); return o; };

export function fallbackAircraft(id: ModelId): THREE.Group {
  const s = MODELS[id], g = new THREE.Group(), r = s.depth / 2, cl = id === 'c172' ? 1.4 : r * 1.75, body = mat('fallback_body', 0xe8eaec, 0.35), grey = mat('fallback_wing', 0xb4babf, 0.45), mid = s.length / 2 - s.nose;
  const l0 = new THREE.Group(); l0.name = 'LOD0';
  l0.add(mesh(new THREE.CapsuleGeometry(r, s.length - 2 * r, 8, 20).rotateX(Math.PI / 2), body, 0, cl, mid));
  const wing = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(s.span / 2, -s.span * 0.22), new THREE.Vector2(s.span / 2, -s.span * 0.26), new THREE.Vector2(0, -s.length * 0.17)]);
  for (const k of [1, -1]) { const w = mesh(new THREE.ExtrudeGeometry(wing, { depth: 0.3, bevelEnabled: false }).rotateX(-Math.PI / 2), grey, 0, id === 'c172' ? 2.1 : cl - r * 0.6, -s.length * 0.1); w.scale.x = k; (w.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; l0.add(w); }
  l0.add(mesh(new THREE.BoxGeometry(0.3, s.depth * 1.5, s.length * 0.12), body, 0, cl + r * 1.6, s.length - s.nose - s.length * 0.08), mesh(new THREE.BoxGeometry(s.span * 0.36, 0.2, s.length * 0.08), grey, 0, cl + r * 0.4, s.length - s.nose - s.length * 0.06));
  const gear = new THREE.Group(); gear.name = 'gear'; const tyre = mat('tyre', 0x111111, 0.9);
  for (const [x, z] of [[-s.depth * 0.9, 0], [s.depth * 0.9, 0], [0, -s.wheelbase]]) gear.add(mesh(new THREE.CylinderGeometry(cl * 0.16, cl * 0.16, 0.4, 14).rotateZ(Math.PI / 2), tyre, x, cl * 0.16, z), mesh(new THREE.CylinderGeometry(0.08, 0.08, cl * 0.8), grey, x, cl * 0.5, z));
  l0.add(gear); g.add(l0, node('light_nav_l', -s.span / 2, cl, s.span * 0.2), node('light_nav_r', s.span / 2, cl, s.span * 0.2), node('light_strobe_l', -s.span / 2, cl, s.span * 0.22), node('light_strobe_r', s.span / 2, cl, s.span * 0.22), node('light_tail', 0, cl, s.length - s.nose), node('light_beacon_top', 0, cl + r, 0), node('light_landing_l', -r, cl, -s.length * 0.1), node('light_landing_r', r, cl, -s.length * 0.1), node('light_taxi', 0, 1.4, -s.wheelbase));
  return g;
}

export function fallbackTower(): THREE.Group {
  const g = new THREE.Group(), conc = mat('pylon_concrete', 0xb3a27f, 0.9), dark = mat('bronze_fascia', 0x2a2422, 0.5), root = new THREE.Group(); root.rotation.y = (90 - 30.9) * Math.PI / 180;
  for (const k of [-1, 1]) { const p = mesh(new THREE.CylinderGeometry(5, 5, 76, 32), conc, k * 12.35, 38, 0); root.add(p); }
  root.add(mesh(new THREE.BoxGeometry(17, 30, 10.7), dark, 0, 61, 0), mesh(new THREE.CylinderGeometry(5.7, 5, 0.6, 8), dark, 0, 80.5, 0), mesh(new THREE.CylinderGeometry(5.4, 5.8, 1, 8), dark, 0, 84.6, 0), mesh(new THREE.SphereGeometry(2.6, 20, 12, 0, 6.3, 0, 1.6), mat('radome', 0xe6e6e2), 0, 84.4, 0));
  g.add(root, node('cab_eye', 2.5, 82.2, 0.4), node('cab_centre', 0, 80.9, 0)); return g;
}

export function fallbackTerminals(l: Layout): THREE.Group {
  const g = new THREE.Group(), wall = mat('fallback_wall', 0xb9bcbd, 0.6, 0.1), roof = mat('roof_ortho', 0x999995, 0.9);
  for (const b of l.buildings) for (const p of b.poly) {
    const ring = (r: number[]) => { const o: THREE.Vector2[] = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; };
    const s = new THREE.Shape(ring(p[0])); s.holes.push(...p.slice(1).map((h) => new THREE.Path(ring(h))));
    g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: b.h, bevelEnabled: false }).rotateX(-Math.PI / 2), [roof, wall]));
  }
  return g;
}

export function fallbackProp(name: string): THREE.Group {
  const g = new THREE.Group(), steel = mat('galvanised', 0x7d8083, 0.5, 0.6);
  if (name === 'light_pole') g.add(mesh(new THREE.CylinderGeometry(0.13, 0.28, 28, 8), steel, 0, 14, 0), mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 8), mat('flood_lens', 0xffffff), 0, 27.4, 0));
  else if (name === 'windsock') { const p = node('sock_pivot', 0, 6, 0); p.add(mesh(new THREE.ConeGeometry(0.45, 3.6, 12, 1, true).rotateX(-Math.PI / 2), mat('sock_fabric', 0xe65a14), 0, 0, -2)); g.add(mesh(new THREE.CylinderGeometry(0.05, 0.07, 6), steel, 0, 3, 0), p); }
  else if (name === 'papi') g.add(mesh(new THREE.BoxGeometry(0.95, 0.4, 1.25), mat('papi_orange', 0xcc3308), 0, 0.6, 0));
  else if (name === 'edge_light') g.add(mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.4, 6), mat('fixture_yellow', 0x9e660d), 0, 0.2, 0));
  return g;
}
