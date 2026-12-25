import * as THREE from 'three';
import { fallbackProp, fallbackTerminals, fallbackTower } from '../../assets/fallbacks';
import { instanced, loadModel } from '../../assets/modelLoader';
import { DEG, headingToYaw } from '../../geo/enu';
import { pointInRings, type CityData, type Layout } from '../../geo/layoutData';
import { RUNWAY_ENDS, runwayCoords, TOWER } from '../../geo/runways';
import { G, patch } from '../shaderPatches';
import { buildCity } from './city';
import { buildGrass } from './grass';
import { buildGround } from './ground';
import { buildApproachPiers, buildLights } from './lights';
import { buildMarkings } from './markings';
import { buildWater } from './water';

const UP = new THREE.Vector3(0, 1, 0);
const place = (x: number, y: number, hdg = 0, h = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, h, -y), new THREE.Quaternion().setFromAxisAngle(UP, headingToYaw(hdg)), new THREE.Vector3(1, 1, 1));

export interface Airport {
  group: THREE.Group; cabEye: THREE.Vector3; cabCentre: THREE.Vector3; grass: THREE.Object3D | null;
  isLand(x: number, y: number): boolean; blocked(x: number, y: number): boolean; update(): void;
}

/** High-mast poles stand between the gates, clear of buildings, lead-in lines and jet bridges. */
function polePositions(l: Layout): [number, number][] {
  const out: [number, number][] = [], gates = l.stands.filter((s) => s.gate);
  for (const b of l.buildings) {
    if (b.kind !== 'terminal' && b.kind !== 'hangar') continue;
    for (const poly of b.poly) {
      const r = poly[0], n = r.length / 2; let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1]; }
      const sg = area > 0 ? 1 : -1; let carry = 20;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, dx = r[2 * j] - r[2 * i], dy = r[2 * j + 1] - r[2 * i + 1], len = Math.hypot(dx, dy); if (len < 0.1) continue;
        for (let s = carry; s < len; s += 12) {
          const x = r[2 * i] + (dx * s) / len + (dy / len) * sg * 5, y = r[2 * i + 1] + (dy * s) / len - (dx / len) * sg * 5;
          if (!gates.some((g) => Math.hypot(g.x - x, g.y - y) < 75) || out.some((p) => Math.hypot(p[0] - x, p[1] - y) < 62)) continue;
          if (gates.some((g) => { const h = g.hdg * DEG, a = (x - g.x) * Math.sin(h) + (y - g.y) * Math.cos(h), c = Math.abs((x - g.x) * Math.cos(h) - (y - g.y) * Math.sin(h)); return a > -60 && a < 12 && c < 11; })) continue;
          if (l.bridges.some((q) => { for (let k = 0; k < q.pts.length; k += 2) if (Math.hypot(q.pts[k] - x, q.pts[k + 1] - y) < 8) return true; return false; })) continue;
          if (l.buildings.some((q) => q.poly.some((p) => pointInRings(x, y, p)))) continue;
          out.push([x, y]);
        }
        carry = Math.max(0, carry - len);
      }
    }
  }
  return out;
}

/** Bakes the masts' light pools into a map every material samples, instead of ~60 real lights. */
function floodMap(poles: [number, number][]): THREE.CanvasTexture {
  const n = 1024, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!, k = n / 4600;
  g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'lighter';
  for (const [x, y] of poles) { const px = (x + 2300) * k, py = (2300 - y) * k, r = 150 * k, gr = g.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, 'rgba(255,255,255,.62)'); gr.addColorStop(0.22, 'rgba(255,255,255,.40)'); gr.addColorStop(0.55, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(px - r, py - r, 2 * r, 2 * r); }
  const t = new THREE.CanvasTexture(c); t.flipY = false; return t;
}

/** Mandatory red hold signs beside each runway holding position. */
function holdSigns(l: Layout): THREE.Group {
  const by = new Map<string, THREE.Matrix4[]>();
  for (const h of l.holds) {
    let best = '', bd = 260;
    RUNWAY_ENDS.forEach((e, i) => { if (i % 2) return; const c = runwayCoords(e, h.x, h.y); if (c.along < -120 || c.along > e.length + 120) return; const d = Math.abs(c.right); if (d < bd) { bd = d; best = e.runway.name; } });
    if (!best || h.ils) continue; const a = h.hdg * DEG;
    for (const s of [-1, 1]) { const x = h.x + Math.cos(a) * 17 * s, y = h.y - Math.sin(a) * 17 * s; (by.get(best) ?? by.set(best, []).get(best)!).push(place(x, y, h.hdg, 0.72)); }
  }
  const g = new THREE.Group(), side = patch(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 }), { key: 'plain' });
  for (const [name, m] of by) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 160; const x = c.getContext('2d')!; x.fillStyle = '#b3121b'; x.fillRect(0, 0, 512, 160); x.font = '700 118px "Helvetica Neue", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 9; x.strokeStyle = '#111'; const t = name.replace('/', '-'); x.strokeText(t, 256, 86, 490); x.fillStyle = '#fff'; x.fillText(t, 256, 86, 490);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const face = patch(new THREE.MeshStandardMaterial({ map, roughness: 0.45, emissive: 0xffffff, emissiveMap: map }), { key: 'sign', emissive: 'totalEmissiveRadiance *= 0.004 + 0.10 * uNight;' });
    const i = new THREE.InstancedMesh(new THREE.BoxGeometry(2.9, 0.92, 0.26), [side, side, side, side, face, side], m.length); m.forEach((k, n) => i.setMatrixAt(n, k)); i.castShadow = true; i.computeBoundingSphere(); g.add(i);
  }
  return g;
}

export async function buildAirport(l: Layout, city: CityData): Promise<Airport> {
  const group = new THREE.Group(); group.name = 'airport'; const isLand = (x: number, y: number) => l.land.some((r) => pointInRings(x, y, r));
  const prop = (n: string) => loadModel(n, () => fallbackProp(n));
  const [tower, terminals, pole, sock, papi, edge, gse, grass] = await Promise.all([
    loadModel('tower', fallbackTower), loadModel('terminals', () => fallbackTerminals(l)),
    prop('light_pole'), prop('windsock'), prop('papi'), prop('edge_light'), prop('gse'),
    buildGrass().catch((e) => { console.warn('Grass disabled', e); return null; }),
  ]);
  group.add(buildGround(l), buildWater(), buildMarkings(l), buildCity(city));
  tower.position.set(TOWER.x, 0, -TOWER.y); tower.updateMatrixWorld(true); group.add(tower, terminals);
  const at = (n: string) => tower.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());

  const poles = polePositions(l); G.uFlood.value = floodMap(poles); group.add(instanced(pole, poles.map(([x, y]) => place(x, y))));
  const { group: lights, papis, fixtures, mirror } = buildLights(l, poles); group.add(lights);
  group.add(instanced(papi, papis.map((p) => place(p.x, p.y, p.hdg)))); group.add(instanced(edge, fixtures.map((f) => place(f.x, f.y)), false));
  group.add(buildApproachPiers(isLand, patch(new THREE.MeshStandardMaterial({ color: 0x7c766b, roughness: 0.9 }), { key: 'plain' })), holdSigns(l));

  const kinds = gse.children.length ? (gse.children[0].children.length && gse.children.length === 1 ? gse.children[0].children : gse.children) : [];
  kinds.forEach((k, n) => { const m = l.stands.filter((s, i) => s.gate && i % kinds.length === n).map((s) => { const h = s.hdg * DEG, r = n === 2 ? 0 : 15.5, a = n === 2 ? 9 : -9 - n * 6; return place(s.x + Math.sin(h) * a + Math.cos(h) * r, s.y + Math.cos(h) * a - Math.sin(h) * r, s.hdg + (n === 2 ? 180 : 90)); }).filter((m) => { const x = m.elements[12], y = -m.elements[14]; return !l.buildings.some((b) => b.poly.some((p) => pointInRings(x, y, p))); }); k.position.set(0, 0, 0); group.add(instanced(k, m)); });

  const pivots: THREE.Object3D[] = [];
  for (let i = 0; i < l.windsocks.length; i += 2) { const s = sock.clone(); s.position.set(l.windsocks[i], 0, -l.windsocks[i + 1]); group.add(s); const p = s.getObjectByName('sock_pivot'); if (p) { p.rotation.order = 'YXZ'; pivots.push(p); } }
  if (grass) group.add(grass);
  const near = l.buildings.map((b) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of b.poly) for (let i = 0; i < p[0].length; i += 2) { x0 = Math.min(x0, p[0][i]); x1 = Math.max(x1, p[0][i]); y0 = Math.min(y0, p[0][i + 1]); y1 = Math.max(y1, p[0][i + 1]); } return { b, x0, x1, y0, y1 }; });
  return {
    group, cabEye: at('cab_eye'), cabCentre: at('cab_centre'), grass, isLand,
    blocked: (x, y) => near.some((n) => x > n.x0 && x < n.x1 && y > n.y0 && y < n.y1 && n.b.poly.some((p) => pointInRings(x, y, p))) || Math.hypot(x - TOWER.x, y - TOWER.y) < 11,
    update: () => {
      mirror.visible = G.uWet.value > 0.3 && G.uSnow.value < 0.1; const w = G.uWind.value, v = w.length(), t = G.uTime.value;
      pivots.forEach((p, i) => { p.rotation.y = Math.atan2(-w.x, -w.y) + 0.10 * Math.sin(t * 1.7 + i * 2) * Math.min(1, v / 4); p.rotation.x = -(1.38 * Math.exp(-((v / 5.2) ** 2))) + 0.05 * Math.sin(t * 3.1 + i); });
    },
  };
}
