import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { isPatched, patch, type PatchOptions } from '../scene/shaderPatches';
import { ortho, ORTHO_GLSL } from '../scene/airport/ground';

const loader = new GLTFLoader();
export const missingModels: string[] = [];

/** Loads public/models/<name>.glb, or builds the fallback when it is absent or unreadable. */
export async function loadModel(name: string, fallback: () => THREE.Group): Promise<THREE.Group> {
  let root: THREE.Group;
  try {
    const url = `/models/${name}.glb`, r = await fetch(url);
    // Vite's SPA fallback answers missing files with index.html, so check the magic number too.
    const buf = r.ok ? await r.arrayBuffer() : null;
    if (!buf || buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== 0x46546c67) throw new Error('not generated');
    root = (await loader.parseAsync(buf, '')).scene;
  } catch (e) {
    console.warn(`[models] ${name}.glb unavailable (${e instanceof Error ? e.message : e}); using fallback geometry. Run "npm run models".`);
    missingModels.push(name); root = fallback();
  }
  root.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = o.receiveShadow = true; for (const m of Array.isArray(o.material) ? o.material : [o.material]) prepare(m as THREE.MeshStandardMaterial); } });
  return root;
}

/** Behaviour attached by material name, so the Blender scripts stay renderer-agnostic. */
const HOOKS: Record<string, PatchOptions> = {
  roof_ortho: { key: 'roof', uniforms: ortho, pars: ORTHO_GLSL, color: 'diffuseColor.rgb = mix(orthoAt(wPos.xz) * (0.82 + 0.3 * texture2D(uNoise, wPos.xz / 9.0).g), vec3(0.8, 0.83, 0.88), uSnow * 0.85) * mix(1.0, 0.7, uWet);' },
  screen_scope: { key: 'screen', noFlood: true, uniforms: { uScreen: { value: 0 } }, pars: 'uniform float uScreen;', emissive: 'totalEmissiveRadiance *= uScreen;' },
  downlight: { key: 'downlight', noFlood: true, emissive: 'totalEmissiveRadiance *= 0.02 * uNight;' },
  flood_lens: { key: 'floodlens', emissive: 'totalEmissiveRadiance *= 2.5 * uNight;' },
};
HOOKS.screen_wx = HOOKS.screen_scope;
export const screenUniform = HOOKS.screen_scope.uniforms!.uScreen;
const INTERIOR = /^(carpet|acoustic_ceiling|cab_wall|desk_laminate|cabinet|black_plastic|keycaps|paper|strip_holder|mug|chair_fabric|cab_frame|downlight|screen_)/;

function prepare(m: THREE.MeshStandardMaterial): void {
  if (isPatched(m) || !m.isMeshStandardMaterial) return;
  for (const t of [m.map, m.normalMap, m.roughnessMap, m.emissiveMap]) if (t) t.anisotropy = 8;
  const name = m.name.replace(/\.\d+$/, '');
  if (INTERIOR.test(name)) m.envMapIntensity = 0.42;                    // the roof blocks most of the sky dome
  if (name === 'cab_glass') { m.envMapIntensity = 0.35; m.depthWrite = false; }
  const lit = m.emissiveMap && !name.startsWith('screen');
  patch(m, HOOKS[name] ?? (INTERIOR.test(name) || name === 'cab_glass' ? { key: 'interior', noFlood: true, color: 'diffuseColor.rgb *= vec3(1.22, 1.0, 0.76);', emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(0.9, 0.95, 1.0) * 0.010 * uNight;' }
    : lit ? { key: 'facade', emissive: 'totalEmissiveRadiance = (totalEmissiveRadiance * 0.055 + step(0.02, dot(totalEmissiveRadiance, vec3(1.0))) * vec3(0.006, 0.005, 0.0036)) * uNight;' } : { key: 'plain' }));
}

/** Draws many copies of a model with one InstancedMesh per primitive. */
export function instanced(src: THREE.Object3D, at: THREE.Matrix4[], shadows = true): THREE.Group {
  const g = new THREE.Group(), m = new THREE.Matrix4(); src.updateWorldMatrix(true, true); const inv = src.matrixWorld.clone().invert();
  src.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return; const local = inv.clone().multiply(o.matrixWorld);
    const i = new THREE.InstancedMesh(o.geometry, o.material, at.length); at.forEach((k, n) => i.setMatrixAt(n, m.multiplyMatrices(k, local)));
    i.castShadow = shadows; i.receiveShadow = true; i.computeBoundingSphere(); g.add(i);
  });
  return g;
}
