import * as THREE from 'three';
import type { CloudLayer } from '../../data/metar';
import { FT } from '../../geo/enu';
import { G } from '../shaderPatches';

const MAX = 3;
/**
 * Each METAR layer is a slab of ray-marched noise hung on a real plane at the reported base,
 * so aircraft genuinely disappear into the ceiling. Seen from above (orbit view) it fades out.
 */
export class Clouds {
  readonly group = new THREE.Group();
  private layers: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];

  constructor() {
    const geo = new THREE.CircleGeometry(60000, 64).rotateX(Math.PI / 2);
    for (let i = 0; i < MAX; i++) {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...G, uCover: { value: 0 }, uThick: { value: 300 }, uOffset: { value: new THREE.Vector2(i * 1711, i * 977) }, uFade: { value: 1 }, uScale: { value: 1 } },
        vertexShader: `#include <common>\n#include <fog_pars_vertex>\n#include <logdepthbuf_pars_vertex>\nvoid main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <logdepthbuf_vertex>\n#include <fog_vertex>\n }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          #include <fog_pars_fragment>
          uniform sampler2D uNoise; uniform vec3 uSunDir, uSunColor, uSkyAmbient; uniform vec2 uOffset; uniform float uCover, uThick, uFade, uScale, uNight;
          float dens(vec2 p, float h) {
            vec2 q = (p + uOffset) * uScale;
            float n = texture2D(uNoise, q / 9000.0).r * 0.62 + texture2D(uNoise, q / 2300.0 + 0.37).g * 0.27 + texture2D(uNoise, q / 610.0).b * 0.11;
            float top = 1.0 - h * h * 0.55;
            float lo = mix(0.70, 0.10, uCover);
            return smoothstep(lo, lo + 0.17, n * top);
          }
          void main() {
            #include <logdepthbuf_fragment>
            vec3 d = normalize(vFogRel); vec3 p = cameraPosition + vFogRel;
            float path = uThick / max(abs(d.y), 0.16); vec2 st = d.xz * path / 8.0 * 0.6;
            float T = 1.0, lit = 0.0; vec2 sd = uSunDir.xz / max(uSunDir.y, 0.25) * uThick * 0.35;
            float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.55 + 0.22;
            // A solid deck shows little internal structure and no direct sun: three wider steps, no shadow taps.
            bool deck = uCover > 0.9; int n = deck ? 3 : 7; float inv = 1.0 / float(n); st *= 8.0 * inv; path *= 8.0 * inv;
            for (int i = 0; i < 7; i++) {
              if (i >= n || T < 0.03) break;
              float h = (float(i) + j) * inv; vec2 q = p.xz + st * (float(i) + j);
              float r = dens(q, h); if (r < 0.004) continue;
              float k = 1.0 - exp(-r * path * 0.00082); float s = deck ? 0.6 : dens(q + sd, min(1.0, h + 0.35));
              lit += T * k * (exp(-2.4 * s) * (0.45 + 0.55 * h) + 0.06); T *= 1.0 - k;
            }
            float a = 1.0 - T; if (a < 0.004) discard; lit /= a;
            float mu = dot(d, uSunDir); float silver = 1.0 + 2.2 * pow(max(mu, 0.0), 14.0) * T;
            vec3 c = uSkyAmbient * (0.95 - 0.35 * uCover * (1.0 - T)) + uSunColor * 0.23 * lit * silver * (1.0 - 0.93 * smoothstep(0.75, 1.0, uCover));
            c += vec3(0.0050, 0.0040, 0.0032) * uNight * 0.6;
            gl_FragColor = vec4(c, a * uFade);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.Mesh(geo, m); mesh.visible = false; mesh.renderOrder = 5 + (MAX - i); this.layers.push(mesh); this.group.add(mesh);
    }
  }
  set(layers: CloudLayer[]): void {
    const l = [...layers].sort((a, b) => b.cover - a.cover).slice(0, MAX).sort((a, b) => a.baseFt - b.baseFt);
    this.layers.forEach((m, i) => {
      m.userData.on = m.visible = i < l.length; if (!l[i]) return;
      m.position.y = Math.max(45, l[i].baseFt * FT); const u = m.material.uniforms;
      u.uCover.value = l[i].cover; u.uThick.value = l[i].baseFt > 15000 ? 120 : 260 + 260 * (1 - l[i].cover); u.uScale.value = l[i].baseFt > 15000 ? 0.45 : 1;
    });
  }
  update(dt: number, cam: THREE.Vector3): void {
    let hidden = false;                                        // a solid deck overhead conceals every layer above it
    for (const m of this.layers) {
      m.position.x = cam.x; m.position.z = cam.z;
      const o = m.material.uniforms.uOffset.value as THREE.Vector2; o.x -= G.uWind.value.x * dt * 1.4; o.y -= G.uWind.value.y * dt * 1.4;
      m.material.uniforms.uFade.value = THREE.MathUtils.clamp((m.position.y - cam.y) / 60, 0, 1);
      const fade = m.material.uniforms.uFade.value as number; m.visible = m.userData.on && !hidden && fade > 0;
      if (m.visible && fade === 1 && m.material.uniforms.uCover.value > 0.97) hidden = true;
    }
  }
}
