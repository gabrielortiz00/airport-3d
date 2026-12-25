import * as THREE from 'three';
import { G, SKY_UV } from '../shaderPatches';

/** Irradiance of the unattenuated sun in scene units; every other light level follows from it. */
export const SUN_E = 10;
const RAYLEIGH = [5.802e-6, 13.558e-6, 33.1e-6], OZONE = [0.65e-6, 1.881e-6, 0.085e-6];
const R0 = 6371e3, R1 = 6451e3;

/** Transmittance from the airfield to space along elevation `el` (radians), per RGB channel. */
export function sunTransmittance(el: number, mie: number): [number, number, number] {
  const mu = Math.sin(el), y0 = R0 + 10;
  if (el < -0.02) return [0, 0, 0];
  const b = y0 * mu, L = -b + Math.sqrt(b * b + R1 * R1 - y0 * y0), n = 48; let r = 0, m = 0, o = 0;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) ** 2 * L, dt = (((i + 1) / n) ** 2 - (i / n) ** 2) * L;
    const h = Math.max(0, Math.sqrt(y0 * y0 + t * t + 2 * y0 * t * mu) - R0);
    r += Math.exp(-h / 8000) * dt; m += Math.exp(-h / 1200) * dt; o += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * dt;
  }
  return RAYLEIGH.map((k, i) => Math.exp(-(k * r + 1.1 * mie * m + OZONE[i] * o))) as [number, number, number];
}

const ATMOSPHERE = /* glsl */ `
const float R0 = 6371e3, R1 = 6451e3;
const vec3 BR = vec3(5.802e-6, 13.558e-6, 33.1e-6), BO = vec3(0.65e-6, 1.881e-6, 0.085e-6);
uniform float uMie; uniform vec3 uSun; uniform float uSunE; uniform float uOvercast; uniform float uDark;
float shell(vec3 p, vec3 d, float r) { float b = dot(p, d), c = dot(p, p) - r * r, q = b * b - c; return q < 0.0 ? -1.0 : -b + sqrt(q); }
vec3 dens(float h) { return vec3(exp(-h / 8000.0), exp(-h / 1200.0), max(0.0, 1.0 - abs(h - 25000.0) / 15000.0)); }
vec3 od(vec3 k) { return BR * k.x + 1.1 * uMie * k.y + BO * k.z; }
vec3 scatter(vec3 rd) {
  vec3 ro = vec3(0.0, R0 + 60.0, 0.0);
  float L = shell(ro, rd, R1), mu = dot(rd, uSun), g = 0.78;
  float pr = 0.0596831 * (1.0 + mu * mu), pm = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 acc = vec3(0.0), sr = vec3(0.0), sm = vec3(0.0), ms = vec3(0.0);
  const int N = 28;
  for (int i = 0; i < N; i++) {
    float a = float(i) / float(N), b = float(i + 1) / float(N), t0 = a * a * L, t1 = b * b * L, dt = t1 - t0;
    vec3 p = ro + rd * (0.5 * (t0 + t1)); float h = max(length(p) - R0, 0.0); vec3 k = dens(h) * dt; acc += k;
    float e = dot(normalize(p), uSun), blk = smoothstep(-0.02, 0.02, sqrt(max(0.0, 1.0 - (R0 / length(p)) * (R0 / length(p)))) + e);
    float Ls = shell(p, uSun, R1); vec3 la = vec3(0.0);
    for (int j = 0; j < 8; j++) { float u = (float(j) + 0.5) / 8.0; vec3 q = p + uSun * u * Ls; la += dens(max(length(q) - R0, 0.0)) * Ls / 8.0; }
    vec3 T = exp(-od(acc) + 0.5 * od(k)); vec3 S = T * exp(-od(la)) * blk;
    sr += S * k.x; sm += S * k.y;
    ms += T * exp(-od(la) * 0.25) * (BR * k.x + uMie * k.y) * smoothstep(-0.16, 0.12, e) ;
  }
  return uSunE * (sr * BR * pr + sm * uMie * pm + ms * 0.055);
}`;

const LUT_FRAG = /* glsl */ `
varying vec2 vUv;
${ATMOSPHERE}
void main() {
  float az = (vUv.x - 0.5) * 6.2831853, s = vUv.y * 2.0 - 1.0, el = sign(s) * s * s * 1.5707963;
  float up = max(el, 0.002);
  vec3 rd = vec3(cos(up) * cos(az), sin(up), cos(up) * sin(az));
  vec3 c = scatter(rd);
  // City glow: strongest to the west-southwest over downtown, much stronger under cloud.
  float dt = 0.55 + 0.45 * dot(rd.xz, normalize(vec2(-0.95, 0.3)));
  vec3 night = vec3(0.00035, 0.0006, 0.0014) + vec3(0.0062, 0.0044, 0.0030) * dt * exp(-up * 8.0);
  vec3 nightOc = vec3(0.0052, 0.0043, 0.0036) * (0.45 + 0.55 * dt) * (0.55 + 0.45 * exp(-up * 2.0));
  // Overcast: diffuse, nearly uniform, a little brighter overhead.
  float sunUp = max(uSun.y, 0.0);
  float lum = uSunE * (0.030 * smoothstep(-0.12, 0.10, uSun.y) * 0.25 + 0.052 * sunUp);
  vec3 oc = lum * vec3(0.90, 0.96, 1.04) * (0.78 + 0.44 * sin(up)) * uDark;
  // Civil/nautical twilight: multiply scattered light keeps the dome deep blue after the direct term has gone.
  float tw = smoothstep(-0.27, -0.02, uSun.y) * smoothstep(0.10, -0.03, uSun.y), toSun = 0.5 + 0.5 * dot(normalize(rd.xz), normalize(uSun.xz + 1e-5));
  c += uSunE * tw * tw * (vec3(0.00055, 0.00120, 0.00300) * (0.7 + 0.5 * toSun) + vec3(0.0034, 0.0016, 0.0006) * pow(toSun, 3.0) * exp(-up * 9.0));
  oc += uSunE * tw * vec3(0.00090, 0.00110, 0.00150) * uDark;
  c = mix(c, oc, uOvercast) + mix(night, nightOc, uOvercast);
  if (el < 0.0) c = mix(c, c * vec3(0.40, 0.41, 0.38), smoothstep(0.0, -0.22, el));
  gl_FragColor = vec4(c, 1.0);
}`;

const DOME_FRAG = /* glsl */ `
varying vec3 vDir;
uniform sampler2D uSkyLut; uniform vec3 uSun, uSunTint, uMoon, uMoonSun; uniform float uSunE, uOvercast, uStars, uHazeOpt;
#include <common>
#include <logdepthbuf_pars_fragment>
${SKY_UV}
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  vec3 c = textureLod(uSkyLut, skyUv(d), 0.0).rgb;
  float clear = (1.0 - uOvercast) * exp(-uHazeOpt / max(d.y + 0.03, 0.03));
  float a = acos(clamp(dot(d, uSun), -1.0, 1.0));
  c += uSunTint * clear * (smoothstep(0.00480, 0.00440, a) * 900.0 + 0.9 * exp(-a * 60.0));
  float ma = acos(clamp(dot(d, uMoon), -1.0, 1.0));
  if (ma < 0.0055) {
    vec3 r = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), u = cross(r, uMoon);
    vec2 q = vec2(dot(d, r), dot(d, u)) / 0.0047; float z = 1.0 - dot(q, q);
    if (z > 0.0) { vec3 n = normalize(q.x * r + q.y * u - sqrt(z) * uMoon); float l = max(dot(n, uMoonSun), 0.0);
      float mare = 0.75 + 0.25 * sin(q.x * 5.0 + 1.0) * cos(q.y * 4.0 - q.x * 2.0);
      c += vec3(1.0, 0.95, 0.86) * (0.004 + 0.30 * l * mare) * clear * smoothstep(0.0, 0.12, z); }
  }
  if (uStars > 0.0 && d.y > 0.0) {
    vec3 p = d * 190.0, i = floor(p); float r = h13(i);
    if (r > 0.9962) { float m = length(fract(p) - 0.5); c += vec3(0.8 + 0.4 * h13(i + 3.0), 0.9, 1.0) * uStars * clear * smoothstep(0.22, 0.0, m) * 0.05 * pow(h13(i + 7.0), 3.0); }
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface SkyState { sun: THREE.Vector3; moon: THREE.Vector3; mie: number; overcast: number; dark: number; haze: number }

/** Scatters the sky into a small LUT when conditions change; dome, haze and IBL all read it. */
export class Sky {
  readonly dome: THREE.Mesh;
  private lut = new THREE.WebGLRenderTarget(512, 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false });
  private quad: THREE.Mesh; private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private lutScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator; private envScene = new THREE.Scene(); private envRt: THREE.WebGLRenderTarget | null = null;
  private lutMat: THREE.ShaderMaterial; private domeMat: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.lutMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: LUT_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uMie: { value: 4e-6 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunE: { value: SUN_E }, uOvercast: { value: 0 }, uDark: { value: 1 } },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lutMat); this.quad.frustumCulled = false; this.lutScene.add(this.quad);
    G.uSkyLut.value = this.lut.texture;
    this.domeMat = new THREE.ShaderMaterial({
      vertexShader: `varying vec3 vDir;\n#include <common>\n#include <logdepthbuf_pars_vertex>\nvoid main(){ vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 60000.0, 1.0);\n#include <logdepthbuf_vertex>\n }`,
      fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { uSkyLut: G.uSkyLut, uSun: { value: new THREE.Vector3() }, uSunTint: { value: new THREE.Vector3() }, uMoon: { value: new THREE.Vector3() }, uMoonSun: { value: new THREE.Vector3() }, uSunE: { value: SUN_E }, uOvercast: { value: 0 }, uStars: { value: 0 }, uHazeOpt: { value: 0 } },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.domeMat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -1000; this.dome.matrixAutoUpdate = false;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uSkyLut: G.uSkyLut }, vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir; uniform sampler2D uSkyLut; ${SKY_UV}\nvoid main(){ gl_FragColor = vec4(min(textureLod(uSkyLut, skyUv(normalize(vDir)), 0.0).rgb, vec3(20.0)), 1.0); }`, toneMapped: false,
    }));
    this.envScene.add(env);
  }

  /** Returns the image-based-lighting environment for the new state. */
  update(s: SkyState): THREE.Texture {
    const u = this.lutMat.uniforms, d = this.domeMat.uniforms;
    u.uMie.value = s.mie; u.uSun.value.copy(s.sun); u.uOvercast.value = s.overcast; u.uDark.value = s.dark;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.lut); this.renderer.render(this.lutScene, this.cam); this.renderer.setRenderTarget(prev);
    const t = sunTransmittance(Math.asin(s.sun.y), s.mie);
    d.uSun.value.copy(s.sun); d.uSunTint.value.set(t[0], t[1], t[2]); d.uMoon.value.copy(s.moon); d.uMoonSun.value.copy(s.sun);
    d.uOvercast.value = s.overcast; d.uStars.value = THREE.MathUtils.smoothstep(-s.sun.y, 0.1, 0.26); d.uHazeOpt.value = Math.min(4, s.haze * 260);
    const next = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    this.envRt?.dispose(); this.envRt = next;
    return next.texture;
  }
}
