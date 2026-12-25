import * as THREE from 'three';
import { patch } from '../shaderPatches';
import { ortho, ORTHO_GLSL } from './ground';

/** World bounds of public/data/mask.png; must match MASK in tools/build_airport_data.py. */
export const GRASS_MASK = { min: -2300, size: 4600 } as const;
const COUNT = 30000, AREA = 40;

/** Blades around the walker, wrapped on the GPU and culled by the baked airfield mask. */
export async function buildGrass(): Promise<THREE.InstancedMesh> {
  const mask = await new THREE.TextureLoader().loadAsync('/data/mask.png'); mask.flipY = false; mask.generateMipmaps = false; mask.minFilter = THREE.LinearFilter;
  const pos: number[] = [], nr: number[] = []; let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < 7; b++) {
    const a = r() * 6.28, x = (r() - 0.5) * 0.30, z = (r() - 0.5) * 0.30, h = 0.07 + r() * 0.11, w = 0.0045 + r() * 0.003, l = (r() - 0.3) * 0.10, c = Math.cos(a), s = Math.sin(a);
    const v = (o: number, y: number, k: number) => [x + c * o - s * k, y, z + s * o + c * k];
    pos.push(...v(-w, 0, 0), ...v(w, 0, 0), ...v(w * 0.7, h * 0.6, l * 0.4), ...v(-w, 0, 0), ...v(w * 0.7, h * 0.6, l * 0.4), ...v(-w * 0.7, h * 0.6, l * 0.4), ...v(-w * 0.7, h * 0.6, l * 0.4), ...v(w * 0.7, h * 0.6, l * 0.4), ...v(0, h, l));
    for (let k = 0; k < 9; k++) nr.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  const mat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85 }), {
    key: 'grass', uniforms: { ...ortho, uMask: { value: mask } },
    vertexPars: 'varying float vTip; varying float vRnd; uniform sampler2D uMask; uniform sampler2D uNoise; uniform float uTime; uniform vec2 uWind;',
    vertex: /* glsl */ `
      #ifdef USE_INSTANCING
      { vec2 o = vec2(instanceMatrix[3][0], instanceMatrix[3][2]); vec2 c = cameraPosition.xz + mod(o - cameraPosition.xz, ${AREA}.0) - ${AREA / 2}.0;
        float d = distance(c, cameraPosition.xz); float k = step(0.5, texture2D(uMask, (c + 2300.0) / 4600.0).r); vRnd = fract(o.x * 7.13 + o.y * 3.7); vTip = position.y / 0.2;
        float clump = 0.55 + 0.9 * texture2D(uNoise, c / 11.0).r; float grow = k * smoothstep(${AREA / 2}.0, ${AREA / 2 - 9}.0, d);
        transformed *= grow * clump; transformed.y *= 1.0 + smoothstep(6.0, 18.0, d) * 0.2;
        float sway = sin(uTime * 2.2 + c.x * 0.7 + c.y * 0.5) * 0.5 + 0.6; transformed.xz += uWind * 0.010 * sway * vTip * vTip * grow;
        transformed.xz += c - o; if (grow < 0.01) transformed = vec3(0.0, -50.0, 0.0); }
      #endif`,
    pars: `varying float vTip; varying float vRnd; ${ORTHO_GLSL}`,
    color: 'vec3 o = orthoAt(wPos.xz); o = mix(o * vec3(0.95, 1.04, 0.74), vec3(0.30, 0.25, 0.13), step(0.78, vRnd) * 0.55); diffuseColor.rgb = o * (0.50 + 0.85 * clamp(vTip, 0.0, 1.2)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88), uSnow * 0.7);',
    normal: 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
  });
  const m = new THREE.InstancedMesh(g, mat, COUNT), M = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i++) m.setMatrixAt(i, M.makeTranslation(r() * AREA, 0.0, r() * AREA));
  m.frustumCulled = false; m.receiveShadow = true; m.name = 'grass'; return m;
}
