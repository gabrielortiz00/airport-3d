import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import type { Weather } from '../../data/metar';
import { DEG, KT } from '../../geo/enu';
import { G, setCsm } from '../shaderPatches';
import { bodyDirection, moonPosition, sunPosition } from './astronomy';
import { Clouds } from './clouds';
import { Precipitation } from './precipitation';
import { Sky, SUN_E, sunTransmittance } from './sky';

export type ViewKind = 'walk' | 'tower' | 'orbit';

/** Owns every light level in the scene: sun, moon, sky, clouds, haze, wetness and exposure. */
export class Atmosphere {
  readonly sky: Sky; readonly clouds = new Clouds(); readonly precipitation = new Precipitation(); readonly csm: CSM;
  sunElevation = 0;
  private sun = new THREE.Vector3(0, 1, 0); private moon = new THREE.Vector3(0, -1, 0); private moonLit = 0;
  private weather: Weather | null = null; private dirty = true; private lastSun = new THREE.Vector3(9, 9, 9);
  private exposure = 1; private snow = 0; private wet = 0; private wetTarget = 0; private snowTarget = 0; private first = true;
  private splits = [0.02, 0.15, 1]; private splitKey = ''; private frame = 0;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    this.sky = new Sky(renderer);
    scene.fog = new THREE.FogExp2(0xffffff, 1e-5);
    this.csm = new CSM({ camera, parent: scene, cascades: 3, maxFar: 900, mode: 'custom', shadowMapSize: 2048, shadowBias: -0.00003, lightNear: 1, lightFar: 5200, lightMargin: 1400, lightDirection: new THREE.Vector3(0, -1, 0), lightIntensity: 1,
      customSplitsCallback: (_n: number, _near: number, _far: number, out: number[]) => { out.push(...this.splits); } });
    this.csm.fade = true;
    setCsm(this.csm);
    scene.add(this.sky.dome, this.clouds.group, this.precipitation.mesh);
  }

  setWeather(w: Weather): void {
    this.weather = w; this.dirty = true;
    this.clouds.set(w.layers); this.precipitation.set(w.precip, w.intensity);
    const to = (w.windDir + 180) * DEG, v = w.windKt * KT;
    G.uWind.value.set(Math.sin(to) * v, -Math.cos(to) * v);
    const damp = w.tempC - w.dewC <= 1.2 && w.visM < 5000 ? 0.35 : 0;
    this.wetTarget = w.precip === 'rain' ? 0.65 + 0.35 * w.intensity : w.precip === 'none' ? damp : 0.45;
    this.snowTarget = w.precip === 'snow' ? 0.35 + 0.5 * w.intensity : 0;
  }

  /** Shadow cascade reach per camera: centimetre texels underfoot, metres across the apron. */
  setView(kind: ViewKind, distance: number): void {
    const d = Math.round(Math.log2(Math.max(20, distance)) * 3) / 3, key = `${kind}|${kind === 'orbit' ? d : 0}|${this.camera.aspect.toFixed(3)}|${this.camera.fov}`;
    if (key === this.splitKey) return;
    this.splitKey = key;
    const [far, a, b] = kind === 'walk' ? [1100, 16, 130] : kind === 'tower' ? [1500, 9, 520] : [Math.min(9000, 2 ** d * 2.6), 2 ** d * 0.75, 2 ** d * 1.35];
    this.csm.maxFar = far; this.splits = [a / far, b / far, 1]; this.csm.updateFrustums();
    this.csm.lights.forEach((l) => { const s = l.shadow.camera as THREE.OrthographicCamera; l.shadow.normalBias = ((s.right - s.left) / 2048) * 1.2; });
  }

  update(dt: number, timeMs: number, view: ViewKind): void {
    const s = sunPosition(timeMs); this.sunElevation = s.elevation; this.sun.set(...bodyDirection(s)).normalize();
    const w = this.weather; if (!w) return;
    const k = this.first ? 1 : 1 - Math.exp(-dt / 6);
    this.wet += (this.wetTarget - this.wet) * k; this.snow += (this.snowTarget - this.snow) * k; G.uWet.value = this.wet; G.uSnow.value = this.snow;
    if (this.dirty || this.sun.distanceTo(this.lastSun) > 0.0045) {
      this.dirty = false; this.lastSun.copy(this.sun);
      const m = moonPosition(timeMs); this.moon.set(...bodyDirection(m)).normalize(); this.moonLit = m.illumination;
      this.relight(w);
    }
    const target = this.targetExposure; this.exposure = this.first ? target : this.exposure + (target - this.exposure) * (1 - Math.exp(-dt / 0.8)); this.first = false;
    this.renderer.toneMappingExposure = this.exposure * (view === 'tower' ? 0.94 : 1);
    this.clouds.update(dt, this.camera.position); this.precipitation.update(dt);
    // Distant cascades change slowly: refresh them on alternate frames.
    this.frame++; const L = this.csm.lights;
    L[1].shadow.autoUpdate = L[2].shadow.autoUpdate = false; if (this.frame % 2 === 0) L[1].shadow.needsUpdate = true; if (this.frame % 4 === 1) L[2].shadow.needsUpdate = true;
    this.csm.update();
  }

  private targetExposure = 1;
  private relight(w: Weather): void {
    const opaque = w.layers.reduce((a, l) => 1 - (1 - a) * (1 - l.cover ** 2.2), 0);
    const foggy = THREE.MathUtils.smoothstep(6000 - w.visM, 0, 5000), overcast = Math.max(THREE.MathUtils.smoothstep(opaque, 0.35, 0.98), foggy);
    // Koschmieder: extinction = 3.912 / visual range. "10SM" is a reporting cap, so assume clearer air beyond it.
    const range = w.visM >= 16000 ? 95000 : w.visM, beta = 3.912 / range; G.uHaze.value.set(beta, w.visM < 2000 ? 260 : w.visM < 8000 ? 700 : 1300);
    const mie = 3.2e-6 + Math.min(4e-5, beta * 0.05), dark = 1 - 0.45 * (w.thunder ? 1 : w.precip === 'rain' ? w.intensity * 0.6 : 0);
    this.scene.environment = this.sky.update({ sun: this.sun, moon: this.moon, mie, overcast, dark, haze: beta });

    const el = Math.asin(this.sun.y), T = sunTransmittance(el, mie), direct = 1 - 0.985 * overcast, up = THREE.MathUtils.smoothstep(el / DEG, -0.9, 0.6);
    const sunE = SUN_E * direct * up; G.uSunColor.value.setRGB(T[0] * sunE, T[1] * sunE, T[2] * sunE); G.uSunDir.value.copy(this.sun);
    const day = THREE.MathUtils.smoothstep(el / DEG, -14, 4), s = Math.max(0, this.sun.y);
    const amb = SUN_E * (0.0012 + 0.018 * THREE.MathUtils.smoothstep(el / DEG, -8, 6) + 0.045 * s) * (1 - 0.2 * overcast) * dark;
    G.uSkyAmbient.value.setRGB(amb * 0.92, amb * 0.98, amb * 1.08).multiplyScalar(day).add(new THREE.Color(0.0045, 0.0042, 0.0044));

    // One shadow-casting light: the sun by day, the moon once the sun is well down.
    const moonE = 0.028 * this.moonLit * (1 - 0.97 * overcast) * Math.max(0, this.moon.y), useMoon = el / DEG < -2;
    const dir = useMoon ? this.moon : this.sun; const c = useMoon ? new THREE.Color(0.72, 0.82, 1).multiplyScalar(moonE) : G.uSunColor.value;
    const safe = dir.clone(); safe.y = Math.max(safe.y, 0.035); this.csm.lightDirection.copy(safe).normalize().negate();
    const peak = Math.max(c.r, c.g, c.b, 1e-6);
    for (const l of this.csm.lights) { l.color.setRGB(c.r / peak, c.g / peak, c.b / peak); l.intensity = peak; l.castShadow = peak > 0.004; }

    // Eye adaptation from the light reaching an average surface, compressed so dusk still reads as dusk.
    const lum = (0.2126 * G.uSunColor.value.r + 0.7152 * G.uSunColor.value.g + 0.0722 * G.uSunColor.value.b) * s + Math.PI * amb * day + 0.02;
    this.targetExposure = THREE.MathUtils.clamp(1.62 * lum ** -0.62, 0.3, 11);
    G.uNight.value = Math.max(THREE.MathUtils.smoothstep(-el / DEG, -3.5, 4), overcast * foggy * 0.25 * day);
  }
}
