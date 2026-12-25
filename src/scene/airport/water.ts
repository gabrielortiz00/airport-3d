import * as THREE from 'three';
import { WATER_LEVEL } from '../../geo/enu';
import { patch } from '../shaderPatches';

/** Boston Harbor: a physically shaded surface whose waves fade into roughness with distance. */
export function buildWater(): THREE.Mesh {
  const m = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0 }), {
    key: 'water', noFlood: true,
    pars: /* glsl */ `
      vec2 wg(vec2 uv) { const float e = 0.006; float a = texture2D(uNoise, uv).r; return vec2(texture2D(uNoise, uv + vec2(e, 0.0)).r - a, texture2D(uNoise, uv + vec2(0.0, e)).r - a) / e; }
      float windK() { return clamp(length(uWind) / 9.0, 0.12, 1.5); }`,
    color: /* glsl */ `
      float chop = texture2D(uNoise, wPos.xz / 900.0 + uTime * 0.0006).r;
      diffuseColor.rgb = mix(vec3(0.008, 0.026, 0.030), vec3(0.018, 0.044, 0.042), chop);
      float crest = texture2D(uNoise, wPos.xz / 23.0 - uWind * uTime * 0.012).a * texture2D(uNoise, wPos.xz / 61.0 - uWind * uTime * 0.007).g;
      diffuseColor.rgb += vec3(0.55) * smoothstep(0.60 - 0.09 * windK(), 0.72, crest) * smoothstep(0.75, 1.4, windK()) * smoothstep(1800.0, 60.0, length(vFogRel));`,
    // Unresolved wave slopes become microfacet roughness, which stretches the sun glitter correctly.
    rough: 'roughnessFactor = mix(0.055, 0.17 + 0.13 * windK(), smoothstep(40.0, 2600.0, length(vFogRel)));',
    normal: /* glsl */ `{
      float d = length(vFogRel), w = windK(); vec2 p = wPos.xz, v = uWind + vec2(0.6, 0.3), g = vec2(0.0);
      g += wg((p - v * uTime * 0.55) / 173.0) * 0.010 * smoothstep(9000.0, 1500.0, d);
      g += wg((p * mat2(0.8, 0.6, -0.6, 0.8) - v.yx * uTime * 0.42) / 61.0) * 0.016 * smoothstep(3600.0, 500.0, d);
      g += wg((p - v * uTime * 0.31) / 19.0) * 0.022 * smoothstep(1100.0, 120.0, d);
      g += wg((p * mat2(0.6, -0.8, 0.8, 0.6) + v * uTime * 0.21) / 6.1) * 0.022 * smoothstep(320.0, 30.0, d);
      g *= 0.35 + 0.75 * w; normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x, 1.0, -g.y)), 0.0)).xyz); }`,
  });
  const o = new THREE.Mesh(new THREE.CircleGeometry(64000, 96).rotateX(-Math.PI / 2), m);
  o.position.y = WATER_LEVEL; o.receiveShadow = true; o.name = 'water';
  return o;
}
