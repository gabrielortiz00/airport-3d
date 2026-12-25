import * as THREE from 'three';
import type { CityData } from '../../geo/layoutData';
import { patch } from '../shaderPatches';
import { lightGeometry, lightMaterial, type LightDef } from './lights';
import { ortho, ORTHO_GLSL } from './ground';

/** Surrounding Boston: 21k instanced buildings plus the real skyline footprints and heights. */
function facadeMaterial(tall: boolean): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }), {
    key: `city${tall ? 1 : 0}`, uniforms: ortho, pars: `${ORTHO_GLSL}
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec4 winCell(vec3 p, vec3 n) { vec2 t = normalize(vec2(-n.z, n.x) + 1e-5); float u = dot(p.xz, t); vec2 g = vec2(u / ${tall ? '3.0' : '2.7'}, p.y / ${tall ? '3.9' : '3.0'}); vec2 f = fract(g), i = floor(g);
        vec2 aa = fwidth(g); float w = smoothstep(0.0, aa.x + 0.02, f.x - ${tall ? '0.10' : '0.30'}) * smoothstep(0.0, aa.x + 0.02, ${tall ? '0.90' : '0.70'} - f.x) * smoothstep(0.0, aa.y + 0.02, f.y - ${tall ? '0.22' : '0.32'}) * smoothstep(0.0, aa.y + 0.02, ${tall ? '0.92' : '0.78'} - f.y);
        float far = clamp(max(aa.x, aa.y) * 1.6 - 0.3, 0.0, 1.0); return vec4(mix(w, ${tall ? '0.55' : '0.18'}, far), hash2(i + floor(n.xz * 7.0)), far, 0.0); }`,
    color: /* glsl */ `
      vec3 wn = normalize(transpose(mat3(viewMatrix)) * normalize(vNormal)); vec4 wc = vec4(0.0); float roof = step(0.6, wn.y); vec3 base = orthoAt(wPos.xz);
      if (roof > 0.5) diffuseColor.rgb = mix(base, vec3(0.8, 0.83, 0.88), uSnow * 0.8);
      else { wc = winCell(wPos, wn); float id = hash2(floor(wPos.xz / 34.0)); ${tall ? 'vec3 wall = mix(vec3(0.30, 0.31, 0.32), vec3(0.46, 0.41, 0.35), id);' : 'vec3 wall = mix(vec3(0.42, 0.40, 0.37), mix(vec3(0.33, 0.18, 0.13), vec3(0.52, 0.53, 0.52), hash2(vec2(id, 3.0))), id);'}
        diffuseColor.rgb = mix(wall, vec3(0.055, 0.075, 0.092), wc.x); }`,
    rough: `roughnessFactor = mix(0.86, ${tall ? '0.16' : '0.3'}, wc.x);`,
    emissive: /* glsl */ `if (uNight > 0.0 && roof < 0.5) { float on = mix(step(${tall ? '0.60' : '0.72'}, wc.y), ${tall ? '0.36' : '0.24'}, wc.z); totalEmissiveRadiance += mix(vec3(1.0, 0.70, 0.40), vec3(0.85, 0.92, 1.0), step(0.86, wc.y)) * wc.x * on * uNight * ${tall ? '0.055' : '0.075'}; }`,
  });
}

export function buildCity(d: CityData): THREE.Group {
  const g = new THREE.Group(); g.name = 'city'; const n = d.boxes.length / 6;
  // No bottom face: it is never seen.
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); const idx = box.getIndex()!; box.setIndex([...idx.array].filter((_, i) => i < 18 || i >= 24));
  const inst = new THREE.InstancedMesh(box, facadeMaterial(false), n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const [x, y, w, dd, rot, h] = d.boxes.slice(i * 6, i * 6 + 6); inst.setMatrixAt(i, m.compose(p.set(x, 0, -y), q.setFromAxisAngle(up, (rot * Math.PI) / 180), s.set(w, h, dd))); }
  inst.frustumCulled = false; inst.matrixAutoUpdate = false; g.add(inst);
  const pos: number[] = [], nr: number[] = [];
  for (const b of d.skyline) {
    const v: THREE.Vector2[] = []; for (let i = 0; i < b.p.length; i += 2) v.push(new THREE.Vector2(b.p[i], b.p[i + 1])); if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
    v.forEach((a, i) => { const c = v[(i + 1) % v.length], l = a.distanceTo(c) || 1, nx = (c.y - a.y) / l, ny = -(c.x - a.x) / l; pos.push(a.x, 0, -a.y, c.x, 0, -c.y, c.x, b.h, -c.y, a.x, 0, -a.y, c.x, b.h, -c.y, a.x, b.h, -a.y); for (let k = 0; k < 6; k++) nr.push(nx, 0, -ny); });
    for (const t of THREE.ShapeUtils.triangulateShape(v, [])) for (const k of t) { pos.push(v[k].x, b.h, -v[k].y); nr.push(0, 1, 0); }
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  const sky = new THREE.Mesh(sg, facadeMaterial(true)); sky.matrixAutoUpdate = false; g.add(sky);
  const lamps: LightDef[] = [];                                                // street lighting, one lamp per few buildings
  for (let i = 0; i < n; i += 3) { const [x, y, w] = d.boxes.slice(i * 6, i * 6 + 3); lamps.push({ p: [x + w * 0.7 + 5, y + 7, 8.5], c: i % 5 ? [1, 0.80, 0.55] : [1, 0.58, 0.22], i: 0.8, day: 0, size: 1.4 }); }
  const pts = new THREE.Points(lightGeometry(lamps), lightMaterial()); pts.frustumCulled = false; pts.renderOrder = 17; g.add(pts); return g;
}
