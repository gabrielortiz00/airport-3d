import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WATER_LEVEL, wgs84ToEnu } from '../../geo/enu';
import type { Layout, Rings } from '../../geo/layoutData';
import { RUNWAY_ENDS } from '../../geo/runways';
import { patch } from '../shaderPatches';

/** Bounding boxes (w, s, e, n) of the orthophotos; must match tools/fetch_imagery.py. */
const IMAGERY = { airport: [-71.0375, 42.3445, -70.9835, 42.3845], region: [-71.1096, 42.2916, -70.9096, 42.4396] } as const;
/** Vertical stacking of coplanar ground layers, metres. */
export const LAYER = { land: 0, asphalt: 0.02, apron: 0.03, runway: 0.045, marking: 0.1 } as const;

const boxUniform = (b: readonly number[]) => {
  const p = wgs84ToEnu(b[1], b[0]), q = wgs84ToEnu(b[3], b[2]);
  return new THREE.Vector4(p.x, -q.y, q.x - p.x, q.y - p.y);           // scene x0, z0 (north edge), width, height
};
export const ortho = {
  uOrthoA: { value: null as THREE.Texture | null }, uOrthoR: { value: null as THREE.Texture | null },
  uBoxA: { value: boxUniform(IMAGERY.airport) }, uBoxR: { value: boxUniform(IMAGERY.region) },
};
export const ORTHO_GLSL = /* glsl */ `
uniform sampler2D uOrthoA, uOrthoR; uniform vec4 uBoxA, uBoxR;
vec3 orthoAt(vec2 p) {
  vec2 a = (p - uBoxA.xy) / uBoxA.zw, r = (p - uBoxR.xy) / uBoxR.zw;
  vec2 e = min(a, 1.0 - a); float k = smoothstep(0.0, 0.02, min(e.x, e.y));
  vec3 cr = texture2D(uOrthoR, clamp(r, 0.001, 0.999)).rgb, ca = texture2D(uOrthoA, clamp(a, 0.0, 1.0)).rgb;
  vec2 q = min(r, 1.0 - r); cr = mix(vec3(0.200, 0.205, 0.185), cr, smoothstep(0.0, 0.015, min(q.x, q.y)));
  vec3 c = mix(cr, ca, k); c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.22), 0.0);
  return pow(c, vec3(1.22)) * 1.12;                          // NAIP is delivered flat and hazy; restore contrast
}`;

export async function loadOrtho(maxAniso: number): Promise<void> {
  const L = new THREE.TextureLoader();
  const load = async (n: string) => { const t = await L.loadAsync(`/imagery/${n}.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = maxAniso; return t; };
  const fallback = () => { const t = new THREE.DataTexture(new Uint8Array([92, 98, 78, 255]), 1, 1); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  [ortho.uOrthoA.value, ortho.uOrthoR.value] = await Promise.all(['airport', 'region'].map((n) => load(n).catch((e) => { console.warn(`Imagery ${n} missing, using flat colour`, e); return fallback(); })));
}

export function polygonGeometry(polys: Rings[], y: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (const rings of polys) {
    const v = rings.map((r) => { const o: THREE.Vector2[] = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; });
    const base = pos.length / 3; for (const r of v) for (const p of r) pos.push(p.x, y, -p.y);
    for (const t of THREE.ShapeUtils.triangulateShape(v[0], v.slice(1))) {
      const [a, b, c] = t.map((i) => i + base), cross = (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]) - (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[c * 3] - pos[a * 3]);
      if (cross > 0) idx.push(a, c, b); else idx.push(a, b, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

/** World-space bump from the shared noise texture: `h` samples height at a ground position. */
const BUMP = /* glsl */ `
vec3 bumpNormal(vec3 dx, vec3 n0) { return normalize((viewMatrix * vec4(normalize(vec3(-dx.x, 1.0, -dx.y)), 0.0)).xyz) ; }
vec2 turn(vec2 p) { return vec2(p.x * 0.788 + p.y * 0.616, -p.x * 0.616 + p.y * 0.788); }
vec2 noiseGrad(vec2 uv, float e) { float a = texture2D(uNoise, uv).a; return vec2(texture2D(uNoise, uv + vec2(e, 0.0)).a - a, texture2D(uNoise, uv + vec2(0.0, e)).a - a); }`;

function groundMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
  return patch(m, {
    key: 'land', uniforms: ortho, pars: ORTHO_GLSL + BUMP,
    color: /* glsl */ `
      vec3 o = orthoAt(wPos.xz); float dCam = length(vFogRel), near = smoothstep(160.0, 8.0, dCam);
      float n1 = texture2D(uNoise, turn(wPos.xz) / 23.0).a, n2 = texture2D(uNoise, wPos.xz / 57.0).r, n3 = texture2D(uNoise, wPos.xz / 7.3).a;
      float green = smoothstep(-0.005, 0.035, o.g - o.b);
      o *= mix(1.0, 0.62 + 0.76 * n2, 0.35 + 0.25 * near); o *= mix(1.0, 0.55 + 0.9 * mix(n1, n3, 0.5), near * 0.75);
      o = mix(o, o * vec3(0.93, 1.02, 0.78), green * 0.6);
      o = mix(o, vec3(0.80, 0.83, 0.88), uSnow * smoothstep(0.25, 0.6, n2 + uSnow * 0.5));
      diffuseColor.rgb = o * mix(1.0, 0.72, uWet);`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.72, uWet);',
    normal: /* glsl */ `{ float k = smoothstep(90.0, 4.0, length(vFogRel)); vec2 g = noiseGrad(turn(wPos.xz) / 4.1, 0.003) * 0.55 * k; normal = bumpNormal(vec3(g, 0.0), normal); }`,
  });
}

const PAVE = /* glsl */ `
float lineGrid(float x, float period, float w) { float f = abs(fract(x / period - 0.5) - 0.5) * period, a = fwidth(x) * 0.75; return (1.0 - smoothstep(w - a, w + a, f)) * clamp(w * 2.5 / max(a, 1e-4), 0.0, 1.0); }
vec2 field(vec2 p) { const float c = 0.9413, s = 0.3376; return vec2(p.x * c + p.y * s, -p.x * s + p.y * c); }
/** Standing water: patches that grow with wetness. */
float puddle(vec2 p) { float n = texture2D(uNoise, p / 31.0).r * 0.7 + texture2D(uNoise, p / 7.0).g * 0.3; return smoothstep(0.80 - 0.36 * uWet, 0.88 - 0.30 * uWet, n) * smoothstep(0.25, 0.8, uWet); }`;
const PAVE_COMMON = /* glsl */ `
  float pud = puddle(wPos.xz); c = mix(c, c * 0.42, uWet * (0.75 + 0.25 * pud));
  c = mix(c, vec3(0.74, 0.77, 0.82), uSnow * smoothstep(0.45, 0.85, texture2D(uNoise, wPos.xz / 23.0).r + uSnow * 0.25));
  diffuseColor.rgb = c;`;
const PAVE_ROUGH = 'roughnessFactor = mix(roughnessFactor, mix(0.30, 0.045, puddle(wPos.xz)), uWet);';
/** Wet pavement mirrors the floodlit buildings beyond it; the baked mast map stands in for them. */
const PAVE_WET_GLOW = /* glsl */ `if (uNight * uWet > 0.01) { vec3 v = normalize(vFogRel); float fr = 0.03 + 0.75 * pow(1.0 - max(-v.y, 0.0), 5.0), m = mix(0.45, 1.0, puddle(wPos.xz));
  totalEmissiveRadiance += floodLight(vec3(wPos.x, 0.0, wPos.z) + vec3(v.x, 0.0, v.z) * 38.0, vec3(0.0, 1.0, 0.0)) * fr * m * uWet * 0.55; }`;
const paveNormal = (amp: string) => /* glsl */ `{ float d = length(vFogRel), k = smoothstep(26.0, 2.0, d) * ${amp} * (1.0 - uWet * 0.6) * (1.0 - puddle(wPos.xz)); vec2 g = noiseGrad(turn(wPos.xz) / 3.7, 0.003) * 1.1 * k;
  g += puddle(wPos.xz) * 0.010 * sin(uTime * 7.0 + wPos.xz * 9.0) * smoothstep(40.0, 5.0, d) * step(0.5, uWet); normal = bumpNormal(vec3(g, 0.0), normal); }`;

export function asphaltMaterial(): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }), {
    key: 'asphalt', pars: BUMP + PAVE, normal: paveNormal('1.0'), rough: PAVE_ROUGH, emissive: PAVE_WET_GLOW,
    color: /* glsl */ `
      vec2 f = field(wPos.xz); float a = texture2D(uNoise, wPos.xz / 71.0).r, b = texture2D(uNoise, turn(wPos.xz) / 27.0).g, s = texture2D(uNoise, turn(wPos.xz) / 5.9).a;
      float near = smoothstep(60.0, 4.0, length(vFogRel));
      vec3 c = vec3(0.178, 0.176, 0.172) * (0.74 + 0.36 * a + 0.18 * b); c *= mix(1.0, 0.62 + 0.76 * s, near);
      c *= 1.0 - 0.30 * lineGrid(f.y, 7.6, 0.03);
      float crack = smoothstep(0.016, 0.0, abs(texture2D(uNoise, wPos.xz / 19.0).b - 0.5)) * smoothstep(0.55, 0.7, a); c *= 1.0 - 0.45 * crack * near;
      ${PAVE_COMMON}`,
  });
}
export function apronMaterial(): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 }), {
    key: 'apron', pars: BUMP + PAVE, normal: paveNormal('0.6'), rough: PAVE_ROUGH, emissive: PAVE_WET_GLOW,
    color: /* glsl */ `
      vec2 f = field(wPos.xz); vec2 slab = floor(f / 7.62); float id = texture2D(uNoise, slab * 0.0713 + 0.013).a;
      float a = texture2D(uNoise, wPos.xz / 47.0).r, b = texture2D(uNoise, turn(wPos.xz) / 24.0).g, s = texture2D(uNoise, turn(wPos.xz) / 6.3).a, near = smoothstep(60.0, 4.0, length(vFogRel));
      vec3 c = vec3(0.335, 0.325, 0.30) * (0.70 + 0.22 * a + 0.20 * id + 0.12 * b); c *= mix(1.0, 0.8 + 0.4 * s, near);
      float stain = smoothstep(0.42, 0.75, texture2D(uNoise, turn(wPos.xz) / 41.0).b * texture2D(uNoise, wPos.xz / 173.0 + 0.4).g * 1.6); c *= 1.0 - 0.20 * stain;
      c *= 1.0 - 0.52 * max(lineGrid(f.x, 7.62, 0.022), lineGrid(f.y, 7.62, 0.022));
      ${PAVE_COMMON}`,
  });
}
/** Runway asphalt with centreline rubber concentrated in each touchdown zone, plus transverse grooving. */
function runwayMaterial(): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }), {
    key: 'runway', vertexPars: 'attribute vec4 rw; attribute vec2 rl; varying vec4 vRw; varying vec2 vRl;', vertex: 'vRw = rw; vRl = rl;', pars: 'varying vec4 vRw; varying vec2 vRl;' + BUMP + PAVE, normal: paveNormal('0.8'), rough: PAVE_ROUGH, emissive: PAVE_WET_GLOW,
    color: /* glsl */ `
      float al = vRw.x, ac = vRw.y, L = vRl.x; float near = smoothstep(60.0, 4.0, length(vFogRel));
      float a = texture2D(uNoise, wPos.xz / 63.0).r, b = texture2D(uNoise, turn(wPos.xz) / 29.0).g, s = texture2D(uNoise, turn(wPos.xz) / 5.3).a, st = texture2D(uNoise, vec2(ac / 9.0, al / 420.0)).g;
      vec3 c = vec3(0.205, 0.203, 0.198) * (0.78 + 0.30 * a + 0.14 * b); c *= mix(1.0, 0.66 + 0.68 * s, near); c *= 0.93 + 0.14 * st;
      vec2 tz = vec2(al - vRw.z, L - al - vRw.w); vec2 z = smoothstep(120.0, 330.0, tz) * smoothstep(1050.0, 480.0, tz);
      float track = exp(-pow((abs(ac) - 4.2) / 2.9, 2.0)) + 0.75 * exp(-pow(ac / 4.0, 2.0));
      float rubber = clamp(max(z.x, z.y) * vRl.y, 0.0, 1.0) * track * (0.62 + 0.5 * st); rubber += 0.12 * track;
      c = mix(c, vec3(0.032), clamp(rubber * 0.82, 0.0, 0.86));
      c *= 1.0 - 0.20 * lineGrid(ac, 7.62, 0.025); c *= 1.0 - 0.13 * near * lineGrid(al, 0.038, 0.004);
      ${PAVE_COMMON}`,
  });
}

function runwayGeometry(): THREE.BufferGeometry {
  const geos = RUNWAY_ENDS.filter((_, i) => i % 2 === 0).map((e, k) => {
    const other = RUNWAY_ENDS[RUNWAY_ENDS.indexOf(e) + 1], n = 40, pos: number[] = [], rw: number[] = [], rl: number[] = [], nr: number[] = [], idx: number[] = [], y = LAYER.runway + k * 0.006;
    for (let i = 0; i <= n; i++) for (const s of [-1, 1]) {
      const a = (e.length * i) / n, r = (s * e.width) / 2;
      pos.push(e.x + e.ux * a + e.rx * r, y, -(e.y + e.uy * a + e.ry * r)); rw.push(a, r, e.displaced, other.displaced); rl.push(e.length, e.width > 40 ? 1 : 0.35); nr.push(0, 1, 0);
      if (i < n && s === -1) { const b = i * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
    g.setAttribute('rw', new THREE.Float32BufferAttribute(rw, 4)); g.setAttribute('rl', new THREE.Float32BufferAttribute(rl, 2)); g.setIndex(idx); return g;
  });
  return mergeGeometries(geos);
}

/** Riprap seawall: a skirt from the shoreline down into the water. */
function shoreGeometry(land: Rings[]): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (const rings of land) for (const r of rings) {
    const n = r.length / 2; if (n < 3) continue;
    let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1]; }
    const sg = (area > 0 ? 1 : -1) * (r === rings[0] ? 1 : -1), base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const p = (i + n - 1) % n, q = (i + 1) % n;
      let tx = r[2 * q] - r[2 * p], ty = r[2 * q + 1] - r[2 * p + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const nx = ty * sg, ny = -tx * sg, x = r[2 * i], y = r[2 * i + 1];
      pos.push(x - nx * 0.5, 0.012, -(y - ny * 0.5), x + nx * 3.2, -1.3, -(y + ny * 3.2), x + nx * 10, WATER_LEVEL - 1.8, -(y + ny * 10));
    }
    for (let i = 0; i < n; i++) { const a = base + i * 3, b = base + ((i + 1) % n) * 3; for (const k of [0, 1]) if (sg > 0) idx.push(a + k, a + k + 1, b + k, b + k, a + k + 1, b + k + 1); else idx.push(a + k, b + k, a + k + 1, b + k, b + k + 1, a + k + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function buildGround(layout: Layout): THREE.Group {
  const g = new THREE.Group(); g.name = 'ground';
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, name: string) => { const o = new THREE.Mesh(geo, m); o.receiveShadow = true; o.name = name; o.matrixAutoUpdate = false; g.add(o); return o; };
  const land = groundMaterial();
  add(polygonGeometry(layout.land, LAYER.land), land, 'land');
  // Beyond the mapped region the mainland continues inland to the horizon; the east stays ocean.
  const E = 8200, F = 60000, far = [[[-F, -F, -E, -F, -E, F, -F, F]], [[-E, E, 3880, E, 9000, 17000, 16000, F, -E, F]], [[-E, -F, 16000, -F, 9000, -24000, -2500, -E, -E, -E]]];
  add(polygonGeometry(far, LAYER.land - 0.05), land, 'land-far');
  add(polygonGeometry(layout.asphalt, LAYER.asphalt), asphaltMaterial(), 'asphalt');
  add(polygonGeometry(layout.apron, LAYER.apron), apronMaterial(), 'apron');
  add(runwayGeometry(), runwayMaterial(), 'runways');
  const rock = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide }), {
    key: 'rock', pars: '',
    color: /* glsl */ `float r1 = texture2D(uNoise, wPos.xz / 5.0 + wPos.y * 0.21).a, r2 = texture2D(uNoise, wPos.xz / 1.7 + wPos.y * 0.5).g;
      vec3 c = mix(vec3(0.075, 0.072, 0.067), vec3(0.27, 0.26, 0.24), r1 * 0.75 + r2 * 0.35); c *= smoothstep(${(WATER_LEVEL - 0.4).toFixed(2)}, ${(WATER_LEVEL + 1.7).toFixed(2)}, wPos.y) * 0.72 + 0.28; diffuseColor.rgb = c * mix(1.0, 0.6, uWet);`,
    normal: `{ vec2 q = wPos.xz / 3.1 + wPos.y * 0.3; float a = texture2D(uNoise, q).a; vec3 b = vec3(texture2D(uNoise, q + vec2(0.012, 0.0)).a - a, 0.0, texture2D(uNoise, q + vec2(0.0, 0.012)).a - a) * 5.0 * smoothstep(500.0, 30.0, length(vFogRel)); normal = normalize(normal - (viewMatrix * vec4(b, 0.0)).xyz); }`,
  });
  add(shoreGeometry(layout.land), rock, 'shore');
  return g;
}
