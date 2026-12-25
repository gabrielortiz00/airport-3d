import * as THREE from 'three';
import { DEG, FT, WATER_LEVEL } from '../../geo/enu';
import type { Layout } from '../../geo/layoutData';
import { RUNWAY_ENDS, runwayCoords, runwayPoint, type RunwayEnd } from '../../geo/runways';
import { G } from '../shaderPatches';

/** kind: 0 steady, 1 sequenced flasher (phase), 2 PAPI (unit angle, deg), 3 strobe pair, 4 beacon. */
export interface LightDef { p: [number, number, number]; c: [number, number, number]; i: number; dir?: [number, number]; kind?: number; phase?: number; day?: number; size?: number }
const WHT: [number, number, number] = [1, 0.86, 0.66], YEL: [number, number, number] = [1, 0.62, 0.12], RED: [number, number, number] = [1, 0.06, 0.03], GRN: [number, number, number] = [0.05, 1, 0.38], BLU: [number, number, number] = [0.08, 0.22, 1], XEN: [number, number, number] = [0.85, 0.92, 1];

const VERT = /* glsl */ `
attribute vec3 aColor; attribute vec4 aData; attribute vec3 aDir; // aData: intensity, kind, phase, daytime visibility; aDir: xz aim, size
uniform float uTime, uNight, uPx, uGain, uMirror; uniform vec2 uHaze; varying vec3 vC; varying float vA, vHalo, vStreak;
#include <common>
#include <logdepthbuf_pars_vertex>
float haze(vec3 a, vec3 b) { float dh = (b.y - a.y) / uHaze.y, k = abs(dh) > 1e-3 ? (1.0 - exp(-dh)) / dh : 1.0; return uHaze.x * distance(a, b) * exp(-max(a.y, 0.0) / uHaze.y) * clamp(k, 0.0, 50.0); }
void main() {
  vec3 w = (modelMatrix * vec4(position, 1.0)).xyz, to = cameraPosition - w; float d = length(to), I = aData.x; vec3 col = aColor;
  float day = 1.0 - uNight; I *= mix(1.0, aData.w, day);
  if (dot(aDir.xy, aDir.xy) > 0.1) I *= smoothstep(-0.05, 0.40, dot(normalize(to.xz), aDir.xy));
  if (aData.y > 0.5 && aData.y < 1.5) { float t = fract(uTime * 2.0 - aData.z); I *= smoothstep(0.07, 0.0, t) * 9.0; }
  else if (aData.y > 1.5 && aData.y < 2.5) { float a = degrees(asin(clamp(to.y / d, -1.0, 1.0))); col = mix(vec3(1.0, 0.05, 0.02), vec3(1.0, 0.92, 0.80), smoothstep(aData.z - 0.035, aData.z + 0.035, a)); }
  else if (aData.y > 2.5 && aData.y < 3.5) { float t = fract(uTime * 0.83 + aData.z); I *= 10.0 * max(step(t, 0.045), step(abs(t - 0.13), 0.02)); }
  else if (aData.y > 3.5) { float t = fract(uTime * 0.9 + aData.z); I *= 4.0 * smoothstep(0.12, 0.0, abs(t - 0.12)); }
  float tau = haze(cameraPosition, w); float px = uPx * 0.32 * aDir.z / d, minPx = 2.1;
  vHalo = clamp(tau * 0.7, 0.0, 1.0) + 0.35 * uNight;
  float s = max(px, minPx) * (1.0 + 2.6 * vHalo + 0.8 * uNight);
  vA = I * uGain * exp(-tau) * clamp(pow(520.0 / d, 0.75), 0.05, 1.6); vC = col; vStreak = 0.0;
  vec3 at = w;
  if (uMirror > 0.5) {  // specular reflection: place the sprite where the mirrored ray meets the wet pavement
    float t = cameraPosition.y / (cameraPosition.y + max(w.y, 0.05)); at = mix(cameraPosition, vec3(w.x, -w.y, w.z), t); at.y = 0.16; s = min(s * 2.8, uPx * 1.6 * max(1.0, aDir.z * 0.9) / distance(cameraPosition, at)); vA *= 0.30 * smoothstep(900.0, 80.0, d); vStreak = 1.0;
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  #include <logdepthbuf_vertex>
  gl_PointSize = min(s, 220.0);
  #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  if (uMirror > 0.5) { float R = 0.5 * gl_PointSize * distance(cameraPosition, at) / uPx; vFragDepth = 1.0 + gl_Position.w * max(0.25, cameraPosition.y / (cameraPosition.y + R) - 0.02); } // depth of the streak's near end
  #endif
  if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAG = /* glsl */ `
varying vec3 vC; varying float vA, vHalo, vStreak;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord * 2.0 - 1.0; if (vStreak > 0.5) q.x *= 5.0; float r = length(q); if (r > 1.0) discard;
  float core = smoothstep(0.42, 0.12, r * (1.0 + vHalo)), halo = pow(1.0 - r, 3.0) * 0.38; float e = vA * (vStreak > 0.5 ? pow(1.0 - r, 2.0) * 0.8 : core + halo);
  gl_FragColor = vec4(mix(vC, vec3(1.0), clamp(core * vA * 0.45, 0.0, 0.75) * (1.0 - vStreak)) * e, 1.0);
  #include <colorspace_fragment>
}`;

export const lightUniforms = { uPx: { value: 900 }, uGain: { value: 1 } };
export function lightMaterial(mirror = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTime: G.uTime, uNight: G.uNight, uHaze: G.uHaze, ...lightUniforms, uMirror: { value: mirror ? 1 : 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
}
export function lightGeometry(defs: LightDef[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = defs.length, p = new Float32Array(n * 3), c = new Float32Array(n * 3), d = new Float32Array(n * 4), a = new Float32Array(n * 3);
  defs.forEach((l, i) => { p.set([l.p[0], l.p[2], -l.p[1]], i * 3); c.set(l.c, i * 3); d.set([l.i, l.kind ?? 0, l.phase ?? 0, l.day ?? 0.12], i * 4); a.set([l.dir?.[0] ?? 0, -(l.dir?.[1] ?? 0), l.size ?? 1], i * 3); });
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(c, 3)); g.setAttribute('aData', new THREE.BufferAttribute(d, 4)); g.setAttribute('aDir', new THREE.BufferAttribute(a, 3));
  return g;
}

function approach(e: RunwayEnd, out: LightDef[]): void {
  const type = e.def.als; if (!type) return;
  const back: [number, number] = [-e.ux, -e.uy], F = FT;
  const put = (ft: number, right: number, c: [number, number, number], i: number, extra: Partial<LightDef> = {}) => { const [x, y] = runwayPoint(e, e.displaced - ft * F, right); out.push({ p: [x, y, ft * F > e.displaced ? 0.9 : 0.14], c, i, dir: back, day: 0.5, size: 1.15, ...extra }); };
  const bar = (ft: number, half: number, n: number, c = WHT, at = 0) => { for (let i = 0; i < n; i++) put(ft, at + (i / (n - 1) - 0.5) * 2 * half, c, 1.5); };
  const step = type === 'ALSF2' ? 100 : 200, last = type === 'ALSF2' ? 2400 : 1400;
  for (let ft = step; ft <= last; ft += step) bar(ft, 2.05, 5);
  if (type === 'ALSF2') {
    for (let ft = 100; ft <= 900; ft += 100) for (const s of [-1, 1]) bar(ft, 0.75, 3, RED, s * 11);
    for (const s of [-1, 1]) { bar(500, 2.4, 4, WHT, s * 6.8); bar(1000, 5.4, 8, WHT, s * 9.6); }
    for (let ft = 1000, k = 14; ft <= 2400; ft += 100, k--) put(ft, 0, XEN, 2.4, { kind: 1, phase: (14 - k) / 15, size: 2, day: 0.8 });
  } else {
    for (const s of [-1, 1]) bar(1000, 3.0, 5, WHT, s * 7.6);
    const fl = type === 'MALSR' ? [2400, 2200, 2000, 1800, 1600] : [1400, 1200, 1000]; fl.forEach((ft, k) => put(ft, 0, XEN, 2.4, { kind: 1, phase: (fl.length - k) / fl.length, size: 2, day: 0.8 }));
  }
}

export interface PapiUnit { x: number; y: number; hdg: number }
export interface Fixture { x: number; y: number }
export function buildLights(layout: Layout, masts: [number, number][] = []): { group: THREE.Group; papis: PapiUnit[]; fixtures: Fixture[]; mirror: THREE.Points } {
  const L: LightDef[] = [], papis: PapiUnit[] = [], fixtures: Fixture[] = [];
  for (const p of masts) L.push({ p: [...p, 27], c: [1, 0.84, 0.62], i: 2.2, day: 0, size: 5 });
  const crossing = (x: number, y: number, self: string) => RUNWAY_ENDS.some((e, i) => { if (i % 2 || e.runway.name === self) return false; const c = runwayCoords(e, x, y); return Math.abs(c.right) < e.width / 2 + 1 && c.along > 0 && c.along < e.length; });
  RUNWAY_ENDS.forEach((e, i) => {
    const other = RUNWAY_ENDS[i % 2 ? i - 1 : i + 1], name = e.runway.name, back: [number, number] = [-e.ux, -e.uy], hw = e.width / 2, hi = name === '15L/33R' ? 0.6 : 1.1;
    const n = Math.round(e.length / 60);
    // Each direction contributes the half of every fixture that faces its own traffic.
    for (let k = 0; k <= n; k++) {
      const a = (e.length * k) / n; if (a < 2 || a > e.length - 2) continue; const left = e.length - a;
      for (const s of [-1, 1]) { const [x, y] = runwayPoint(e, a, s * (hw + 2.2)); if (crossing(x, y, name)) continue; const c = a < e.displaced ? RED : left < 610 && e.def.marking === 'precision' ? YEL : WHT; L.push({ p: [x, y, 0.42], c, i: hi, dir: back, day: 0.16 }); if (i % 2 === 0) fixtures.push({ x, y }); }
    }
    if (e.runway.centerlineLights) for (let a = 15 + e.displaced; a < e.length - 10; a += 15.24) {
      const left = e.length - a, red = left < 305 || (left < 914 && Math.round(a / 15.24) % 2 === 0), [x, y] = runwayPoint(e, a, 0.6); L.push({ p: [x, y, 0.13], c: red ? RED : WHT, i: 0.62, dir: back, day: 0.1, size: 0.55 });
    }
    if (e.def.tdzLights) for (let ft = 100; ft <= 3000; ft += 100) for (const s of [-1, 1]) for (let q = 0; q < 3; q++) { const [x, y] = runwayPoint(e, e.displaced + ft * FT, s * (10.97 + q * 1.52)); L.push({ p: [x, y, 0.13], c: WHT, i: 0.55, dir: back, day: 0.1, size: 0.55 }); }
    for (let q = 0; q < (e.width > 40 ? 16 : 12); q++) {                         // threshold green toward arrivals, runway-end red toward departures
      const r = (q / ((e.width > 40 ? 16 : 12) - 1) - 0.5) * e.width; const [x, y] = runwayPoint(e, e.displaced, r); if (e.def.landing) L.push({ p: [x, y, e.displaced ? 0.13 : 0.42], c: GRN, i: 1.3, dir: back, day: 0.3 });
      const [u, v] = runwayPoint(e, 0, r); L.push({ p: [u, v, 0.42], c: RED, i: 1.1, dir: [e.ux, e.uy], day: 0.2 });
    }
    if (e.def.reil) for (const s of [-1, 1]) { const [x, y] = runwayPoint(e, e.displaced, s * (hw + 12)); L.push({ p: [x, y, 0.7], c: XEN, i: 1.8, dir: back, kind: 1, phase: 0.5, size: 1.8, day: 0.8 }); }
    approach(e, L);
    if (e.def.papi) {
      const s = e.def.papi === 'L' ? -1 : 1; let along = e.displaced + 320;
      for (let k = 0; k < layout.papi.length; k += 2) { const c = runwayCoords(e, layout.papi[k], layout.papi[k + 1]); if (c.right * s > hw && c.right * s < hw + 70 && c.along - e.displaced > 100 && c.along - e.displaced < 650) along = c.along; }
      for (let q = 0; q < 4; q++) {                                           // outermost unit is set lowest
        const [x, y] = runwayPoint(e, along, s * (hw + 15.2 + q * 9.1)); papis.push({ x, y, hdg: (e.headingTrue + 180) % 360 });
        L.push({ p: [x, y, 0.72], c: WHT, i: 2.4, dir: back, kind: 2, phase: e.def.papiDeg + 0.5 - q / 3, day: 0.9, size: 1.7 });
      }
    }
    void other;
  });
  for (let i = 0; i < layout.taxiLights.length; i += 2) { const x = layout.taxiLights[i], y = layout.taxiLights[i + 1]; L.push({ p: [x, y, 0.42], c: BLU, i: 0.75, day: 0, size: 0.8 }); fixtures.push({ x, y }); }
  for (const t of layout.taxi) {                                              // green taxiway centreline lights
    if (t.kind !== 'taxiway') continue; let carry = 0;
    for (let i = 2; i < t.pts.length; i += 2) { const dx = t.pts[i] - t.pts[i - 2], dy = t.pts[i + 1] - t.pts[i - 1], l = Math.hypot(dx, dy); for (let s = carry; s < l; s += 30) L.push({ p: [t.pts[i - 2] + (dx * s) / l, t.pts[i - 1] + (dy * s) / l, 0.13], c: GRN, i: 0.34, day: 0, size: 0.5 }); carry = (carry - l) % 30; if (carry < 0) carry += 30; }
  }
  const group = new THREE.Group(); group.name = 'airfield-lights'; const geo = lightGeometry(L), pts = new THREE.Points(geo, lightMaterial()), mirror = new THREE.Points(geo, lightMaterial(true));
  for (const o of [pts, mirror]) { o.frustumCulled = false; o.renderOrder = 20; o.matrixAutoUpdate = false; group.add(o); }
  mirror.visible = false; mirror.renderOrder = 19;
  return { group, papis, fixtures, mirror };
}

/** Timber-and-concrete piers that carry the 4R and 33L approach lights over the harbour. */
export function buildApproachPiers(isLand: (x: number, y: number) => boolean, mat: THREE.Material): THREE.InstancedMesh {
  const M: THREE.Matrix4[] = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const e of RUNWAY_ENDS) {
    if (e.def.als !== 'ALSF2') continue; q.setFromAxisAngle(up, -e.headingTrue * DEG); const end = 2400 * FT - e.displaced + 6; let from = -1;
    for (let s = 5; s < end; s += 5) { const [x, y] = runwayPoint(e, -s, 0); if (!isLand(x, y)) { from = s; break; } } if (from < 0) continue;
    const box = (s: number, r: number, y: number, sx: number, sy: number, sz: number) => { const [x, n] = runwayPoint(e, -s, r); M.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, -n), q, new THREE.Vector3(sx, sy, sz))); };
    box((from + end) / 2 - 4, 0, 0.35, 2.2, 0.3, end - from + 8);
    for (let s = from; s < end; s += 12) for (const r of [-0.9, 0.9]) box(s, r, WATER_LEVEL / 2 - 0.9, 0.42, -WATER_LEVEL + 2, 0.42);
    for (const s of [-1, 1]) box((from + end) / 2 - 4, s * 1.05, 1.35, 0.05, 0.05, end - from + 8);
    for (let ft = 100; ft <= 2400; ft += 100) { const s = ft * FT - e.displaced; if (s < from) continue; const half = ft === 1000 ? 15.5 : ft < 1000 ? 12.5 : 2.6; box(s, 0, 0.62, half * 2, 0.18, 0.7); if (half > 3) for (const r of [-half + 1, half - 1]) box(s, r, WATER_LEVEL / 2 - 0.9, 0.36, -WATER_LEVEL + 2.6, 0.36); }
  }
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, M.length); M.forEach((k, i) => m.setMatrixAt(i, k)); m.castShadow = m.receiveShadow = true; m.name = 'approach-piers'; return m;
}
