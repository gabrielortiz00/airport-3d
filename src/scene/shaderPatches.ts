import * as THREE from 'three';
import type { CSM } from 'three/addons/csm/CSM.js';

/**
 * Uniforms every material in the scene shares. Fog, wetness and night lighting live here so
 * one weather change reaches terrain, buildings and aircraft together.
 */
export const G = {
  uSkyLut: { value: null as THREE.Texture | null },
  uNoise: { value: null as THREE.Texture | null },
  uFlood: { value: null as THREE.Texture | null },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uSkyAmbient: { value: new THREE.Color() },
  /** Extinction per metre and scale height of the haze or fog layer. */
  uHaze: { value: new THREE.Vector2(1e-4, 1200) },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uSnow: { value: 0 },
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector2() },
};
export type GlobalUniforms = typeof G;

/** Tileable RGBA noise: independent fBm fields in each channel. */
export function makeNoiseTexture(n = 512): THREE.DataTexture {
  const out = new Uint8Array(n * n * 4);
  let seed = 1234567;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let ch = 0; ch < 4; ch++) {
    const acc = new Float32Array(n * n); let amp = 1, tot = 0;
    for (let c = ch === 3 ? 32 : 4; c <= n / 2; c *= 2) {
      const g = Float32Array.from({ length: c * c }, rnd);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const fx = (x * c) / n, fy = (y * c) / n, xi = fx | 0, yi = fy | 0;
        let u = fx - xi, v = fy - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        const a = g[yi * c + xi], b = g[yi * c + ((xi + 1) % c)], d = g[((yi + 1) % c) * c + xi], e = g[((yi + 1) % c) * c + ((xi + 1) % c)];
        acc[y * n + x] += amp * (a + (b - a) * u + (d - a) * v + (a - b - d + e) * u * v);
      }
      tot += amp; amp *= 0.5;
    }
    let lo = Infinity, hi = -Infinity; for (const v of acc) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    void tot;
    for (let i = 0; i < acc.length; i++) out[i * 4 + ch] = Math.round(((acc[i] - lo) / (hi - lo)) * 255);
  }
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** Sky LUT parameterisation: azimuth across, signed-sqrt elevation up (more texels at the horizon). */
export const SKY_UV = /* glsl */ `
vec2 skyUv(vec3 d) {
  float el = asin(clamp(d.y, -1.0, 1.0)) / 1.5707963;
  return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, 0.5 + 0.5 * sign(el) * sqrt(abs(el)));
}`;

const FOG_PARS = /* glsl */ `
#ifdef USE_FOG
  uniform sampler2D uSkyLut;
  uniform vec2 uHaze;
  uniform vec3 fogColor;
  varying vec3 vFogRel;
  ${SKY_UV}
  /** Optical depth through an exponentially thinning layer. */
  float hazeDepth(vec3 rel) {
    float h0 = max(cameraPosition.y, 0.0), dh = rel.y / uHaze.y;
    float a = exp(-h0 / uHaze.y);
    float k = abs(dh) > 1e-3 ? (1.0 - exp(-dh)) / dh : 1.0 - 0.5 * dh;
    return uHaze.x * length(rel) * a * clamp(k, 0.0, 50.0);
  }
  vec3 applyHaze(vec3 c) {
    vec3 d = normalize(vFogRel);
    // Aerial perspective takes its colour from the sky just above the horizon in that direction.
    vec3 s = textureLod(uSkyLut, skyUv(normalize(vec3(d.x, max(d.y, 0.02), d.z))), 2.0).rgb;
    return mix(s, c, exp(-hazeDepth(vFogRel)));
  }
#endif`;

let installed = false;
/** Replaces three's fog with physically based aerial perspective, applied before tone mapping. */
export function installGlobalShaderPatches(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogRel;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = FOG_PARS;
  C.fog_fragment = '';
  C.tonemapping_fragment = `#ifdef USE_FOG\n gl_FragColor.rgb = applyHaze(gl_FragColor.rgb);\n#endif\n${C.tonemapping_fragment}`;
  // Default hook so unpatched built-in materials still receive the shared uniforms.
  THREE.Material.prototype.onBeforeCompile = function (shader) { Object.assign(shader.uniforms, G); };
}

export interface PatchOptions {
  key?: string;
  vertexPars?: string; vertex?: string;
  /** GLSL before main(), and hooks into the standard material's main(). */
  pars?: string; color?: string; rough?: string; normal?: string; emissive?: string;
  uniforms?: Record<string, THREE.IUniform>;
  /** Skip apron floodlighting (tower cab interior). */
  noFlood?: boolean;
}

let csm: CSM | null = null;
const pending: THREE.Material[] = [];
export function setCsm(c: CSM): void { csm = c; for (const m of pending) attach(m); pending.length = 0; }
const patches = new WeakMap<THREE.Material, PatchOptions>();

/** Registers a standard material for cascaded shadows, haze, floodlighting and custom hooks. */
export function patch<T extends THREE.MeshStandardMaterial>(m: T, o: PatchOptions = {}): T {
  patches.set(m, o);
  if (csm) attach(m); else pending.push(m);
  return m;
}
export const isPatched = (m: THREE.Material) => patches.has(m);

function attach(m: THREE.Material): void {
  const o = patches.get(m)!;
  csm!.setupMaterial(m);
  const csmHook = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    csmHook.call(m, sh, r);
    Object.assign(sh.uniforms, G, o.uniforms ?? {});
    if (o.vertexPars) sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${o.vertexPars}`);
    if (o.vertex) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertex}`);
    let f = sh.fragmentShader;
    f = f.replace('void main() {', /* glsl */ `
      uniform sampler2D uNoise; uniform sampler2D uFlood; uniform vec3 uSunDir;
      uniform float uNight, uWet, uSnow, uTime; uniform vec2 uWind;
      vec3 floodLight(vec3 p, vec3 n) {
        vec2 uv = vec2(p.x + 2300.0, p.z + 2300.0) / 4600.0;
        if (uNight <= 0.0 || any(greaterThan(abs(uv - 0.5), vec2(0.5)))) return vec3(0.0);
        float e = texture2D(uFlood, uv).r;
        return vec3(1.0, 0.83, 0.62) * pow(e, 1.7) * uNight * 0.10 * smoothstep(26.0, 9.0, p.y) * (0.55 + 0.45 * n.y);
      }
      ${o.pars ?? ''}
      void main() {
      vec3 wPos = cameraPosition + vFogRel;`);
    if (o.color) f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${o.color}`);
    if (o.rough) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough}`);
    if (o.normal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal}`);
    if (o.emissive) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive}`);
    if (!o.noFlood) f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse += floodLight(wPos, transpose(mat3(viewMatrix)) * normal) * material.diffuseColor;`);
    sh.fragmentShader = f;
  };
  const key = `kbos|${o.key ?? ''}|${o.noFlood ? 1 : 0}`;
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}
