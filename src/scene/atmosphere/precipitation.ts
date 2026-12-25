import * as THREE from 'three';
import type { PrecipType } from '../../data/metar';
import { G } from '../shaderPatches';

const N = 9000;
/** Rain streaks or snowflakes in a box that wraps around the camera, animated on the GPU. */
export class Precipitation {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Keeps drops out of the tower cab: nothing is drawn nearer than this. */
  minDistance = 0.6;
  private fall = 0; private speed = 9; private drift = new THREE.Vector2();

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: N * 4 }, Math.random), 4));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...G, uFall: { value: 0 }, uDrift: { value: this.drift }, uVel: { value: new THREE.Vector3() }, uSnowMode: { value: 0 }, uAmount: { value: 0 }, uMin: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uFall, uSnowMode, uMin, uTime, uAmount; uniform vec2 uDrift; uniform vec3 uVel; varying vec2 vQ; varying float vA;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vec3 box = mix(vec3(44.0, 26.0, 44.0), vec3(34.0, 20.0, 34.0), uSnowMode);
          vec3 p = seed.xyz * box; float sp = 0.8 + 0.4 * seed.w; p.y -= uFall * sp; p.xz += uDrift * sp;
          p.xz += uSnowMode * 0.5 * vec2(sin(uTime * 1.3 + seed.w * 40.0), cos(uTime * 1.1 + seed.x * 50.0));
          p = mod(p - cameraPosition, box) - 0.5 * box; float d = length(p);
          vec3 w = cameraPosition + p; vec3 dir = normalize(uVel); vec3 side = normalize(cross(dir, p));
          float len = mix(0.55, 0.0, uSnowMode), wid = max(mix(0.0035, 0.011, uSnowMode) * (0.7 + 0.6 * seed.w), d * 0.00055);
          vec3 v = uSnowMode > 0.5 ? w + (position.x * vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) + (position.y * 2.0 - 1.0) * vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1])) * wid : w + side * position.x * wid - dir * position.y * len;
          vQ = vec2(position.x, position.y * 2.0 - 1.0); vA = step(seed.w, uAmount) * smoothstep(uMin, uMin + 1.0, d) * smoothstep(22.0, 10.0, d) * step(0.0, w.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(v, 1.0); if (vA <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ; varying float vA; uniform vec3 uSkyAmbient; uniform float uSnowMode, uNight;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          float s = uSnowMode > 0.5 ? smoothstep(1.0, 0.3, length(vQ)) * 0.85 : (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y) * 0.42;
          gl_FragColor = vec4(uSkyAmbient * mix(1.25, 1.6, uSnowMode) + vec3(0.012, 0.010, 0.008) * uNight, s * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; this.mesh.visible = false;
  }
  set(type: PrecipType, intensity: number): void {
    this.mesh.visible = type !== 'none' && intensity > 0; const u = this.mesh.material.uniforms, snow = type === 'snow';
    u.uSnowMode.value = snow ? 1 : 0; u.uAmount.value = 0.25 + 0.75 * intensity; this.speed = snow ? 1.5 : 9;
  }
  update(dt: number): void {
    if (!this.mesh.visible) return;
    const w = G.uWind.value, u = this.mesh.material.uniforms; this.fall += this.speed * dt; this.drift.x += w.x * dt; this.drift.y += w.y * dt;
    u.uFall.value = this.fall; u.uMin.value = this.minDistance; (u.uVel.value as THREE.Vector3).set(w.x, -this.speed, w.y);
  }
}
