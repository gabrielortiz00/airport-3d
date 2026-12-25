import * as THREE from 'three';
import { FT } from '../../geo/enu';
import type { Layout } from '../../geo/layoutData';
import { RUNWAY_ENDS, runwayCoords, type RunwayEnd } from '../../geo/runways';
import { patch } from '../shaderPatches';
import { LAYER } from './ground';

/** Pavement markings to FAA AC 150/5340-1 dimensions, batched into one mesh. */
class Paint {
  pos: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = [];
  constructor(private y: number) {}
  poly(p: [number, number][], c: THREE.Color, uv?: [number, number][]): void {
    const b = this.pos.length / 3;
    p.forEach((q, i) => { this.pos.push(q[0], this.y, -q[1]); this.col.push(c.r, c.g, c.b); this.uv.push(...(uv?.[i] ?? [-1, -1])); });
    for (let i = 2; i < p.length; i++) {
      const [a, d, e] = [p[0], p[i - 1], p[i]], ccw = (d[0] - a[0]) * (e[1] - a[1]) - (d[1] - a[1]) * (e[0] - a[0]) > 0;
      this.idx.push(b, b + (ccw ? i - 1 : i), b + (ccw ? i : i - 1));
    }
  }
  line(pts: number[], w: number, c: THREE.Color, off = 0): void {
    const n = pts.length / 2, L: [number, number][] = [], R: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let tx = pts[2 * b] - pts[2 * a], ty = pts[2 * b + 1] - pts[2 * a + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      L.push([pts[2 * i] - ty * (off + w / 2), pts[2 * i + 1] + tx * (off + w / 2)]); R.push([pts[2 * i] - ty * (off - w / 2), pts[2 * i + 1] + tx * (off - w / 2)]);
    }
    for (let i = 1; i < n; i++) this.poly([L[i - 1], R[i - 1], R[i], L[i]], c);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(this.pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(this.idx); return g;
  }
}
const WHITE = new THREE.Color(0.80, 0.80, 0.77), YELLOW = new THREE.Color(0.72, 0.47, 0.03), BLACK = new THREE.Color(0.02, 0.02, 0.02);
const GLYPHS = '0123456789LRC';

/** Condensed bold numerals, stretched to the FAA 60 ft x 20 ft proportions on the pavement. */
function glyphAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = GLYPHS.length * 128; c.height = 384; const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.font = '700 178px "Arial Narrow", "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  [...GLYPHS].forEach((ch, i) => { const w = g.measureText(ch).width; g.save(); g.translate(i * 128 + 64, 378); g.scale(114 / Math.max(w, 80), 372 / 128); g.fillText(ch, 0, 0); g.restore(); });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

function runway(p: Paint, e: RunwayEnd): void {
  const W = e.width, F = FT, wide = e.runway.widthFt >= 150, d = e.displaced, at = (a: number, r: number): [number, number] => [e.x + e.ux * a + e.rx * r, e.y + e.uy * a + e.ry * r];
  const rect = (a0: number, a1: number, r0: number, r1: number, c = WHITE) => p.poly([at(a0, r0), at(a0, r1), at(a1, r1), at(a1, r0)], c);
  if (e.def.landing || e.def.marking === 'basic') {
    if (e.def.marking === 'precision') {                                        // threshold stripes: 12 on 150 ft, 8 on 100 ft
      const n = wide ? 6 : 4, sw = 5.75 * F;
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const r = s * (3 * F + sw * 0.5 + i * sw * 2 + (s * i >= 0 ? 0 : 0)); rect(d + 20 * F, d + 170 * F, r - sw / 2, r + sw / 2); }
    }
    const m = e.def.id.match(/^(\d+)([LRC]?)$/)!, base = d + (e.def.marking === 'precision' ? 210 : 60) * F, h = 60 * F, gw = 20 * F, gap = 5 * F;
    const word = (t: string, a: number) => [...t].forEach((ch, i) => { const w = t.length * gw + (t.length - 1) * gap, r0 = -w / 2 + i * (gw + gap), k = GLYPHS.indexOf(ch), u0 = k / GLYPHS.length, u1 = (k + 1) / GLYPHS.length; p.poly([at(a, r0), at(a, r0 + gw), at(a + h, r0 + gw), at(a + h, r0)], WHITE, [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]); });
    if (m[2]) { word(m[2], base); word(m[1], base + h + 20 * F); } else word(m[1], base);
  }
  if (e.def.marking === 'precision' && e.def.landing) {
    const aw = (wide ? 30 : 20) * F, inner = (wide ? 72 : 48) * F / 2;               // aiming point at 1,020 ft
    for (const s of [-1, 1]) { rect(d + 1020 * F, d + 1170 * F, s * inner, s * (inner + aw)); }
    const mid = (e.length - d) / 2;
    for (const [ft, n] of [[500, 3], [1500, 2], [2000, 2], [2500, 1], [3000, 1]] as const) {
      if (ft * F > mid - 900 * F) continue;
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const r = inner + i * 11 * F; rect(d + ft * F, d + (ft + 75) * F, s * r, s * (r + 6 * F)); }
    }
  }
  if (d > 0) {                                                                 // displaced threshold: 10 ft bar, arrowheads, arrows
    rect(d, d + 10 * F, -W / 2 + 1, W / 2 - 1);
    const n = wide ? 5 : 4; for (let i = 0; i < n; i++) { const r = ((i + 0.5) / n - 0.5) * W * 0.9; p.poly([at(d - 5 * F, r), at(d - 50 * F, r - 7.5 * F), at(d - 50 * F, r - 4.5 * F), at(d - 20 * F, r)], WHITE); p.poly([at(d - 5 * F, r), at(d - 20 * F, r), at(d - 50 * F, r + 4.5 * F), at(d - 50 * F, r + 7.5 * F)], WHITE); }
    for (let a = d - 150 * F; a > 40 * F; a -= 200 * F) { rect(a - 80 * F, a - 38 * F, -1.5 * F, 1.5 * F); p.poly([at(a, 0), at(a - 45 * F, -7.5 * F), at(a - 45 * F, -4.5 * F), at(a - 15 * F, 0)], WHITE); p.poly([at(a, 0), at(a - 15 * F, 0), at(a - 45 * F, 4.5 * F), at(a - 45 * F, 7.5 * F)], WHITE); }
  }
  // yellow chevrons on the blast pad / overrun
  for (let k = 0; k < 3; k++) { const a = -(20 + k * 22); for (const s of [-1, 1]) p.poly([at(a, 0), at(a - 1.3, 0), at(a - 1.3 - W * 0.36, s * W * 0.36), at(a - W * 0.36, s * W * 0.36)], YELLOW); }
}

function centreAndEdges(p: Paint, a: RunwayEnd, b: RunwayEnd): void {
  const F = FT, at = (s: number, r: number): [number, number] => [a.x + a.ux * s + a.rx * r, a.y + a.uy * s + a.ry * r], hw = a.width / 2;
  const s0 = a.displaced + (a.def.marking === 'precision' ? 390 : 140) * F, s1 = a.length - b.displaced - (b.def.marking === 'precision' ? 390 : 140) * F, n = Math.floor((s1 - s0 + 80 * F) / (200 * F)), pad = (s1 - s0 - (n * 200 - 80) * F) / 2;
  for (let i = 0; i < n; i++) { const s = s0 + pad + i * 200 * F; p.poly([at(s, -1.5 * F), at(s, 1.5 * F), at(s + 120 * F, 1.5 * F), at(s + 120 * F, -1.5 * F)], WHITE); }
  if (a.runway.name !== '15L/33R') for (const s of [-1, 1]) p.poly([at(0, s * (hw - 0.3)), at(0, s * (hw - 0.3 - 0.914)), at(a.length, s * (hw - 0.3 - 0.914)), at(a.length, s * (hw - 0.3))], WHITE);
}

export function buildMarkings(layout: Layout): THREE.Group {
  const taxi = new Paint(LAYER.marking - 0.035), rw = new Paint(LAYER.marking);
  const onRunway = (x: number, y: number) => RUNWAY_ENDS.some((e, i) => { if (i % 2) return false; const c = runwayCoords(e, x, y); return Math.abs(c.right) < e.width / 2 && c.along > 0 && c.along < e.length; });
  for (const t of layout.taxi) { taxi.line(t.pts, 0.5, BLACK); }
  const top = new Paint(LAYER.marking - 0.022);
  for (const t of layout.taxi) top.line(t.pts, t.kind === 'taxiway' ? 0.3 : 0.2, YELLOW);
  for (const s of layout.stands) { top.line(s.line, 0.2, YELLOW); const h = (s.hdg * Math.PI) / 180, c = Math.cos(h), q = Math.sin(h); top.poly([[s.x - c * 1.2, s.y + q * 1.2], [s.x + c * 1.2, s.y - q * 1.2], [s.x + c * 1.2 + q * 0.25, s.y - q * 1.2 + c * 0.25], [s.x - c * 1.2 + q * 0.25, s.y + q * 1.2 + c * 0.25]], YELLOW); }
  for (const e of layout.taxiEdge) { top.line(e, 0.15, YELLOW, 0.4); top.line(e, 0.15, YELLOW, 0.7); }
  for (const h of layout.holds) {                                              // solid lines on the taxiway side, dashed toward the runway
    if (onRunway(h.x, h.y)) continue;
    const a = (h.hdg * Math.PI) / 180, ux = Math.sin(a), uy = Math.cos(a), rx = uy, ry = -ux, at = (s: number, r: number): [number, number] => [h.x + ux * s + rx * r, h.y + uy * s + ry * r], W = 12.5;
    const bar = (s: number, r0: number, r1: number, w = 0.3) => top.poly([at(s, r0), at(s, r1), at(s + w, r1), at(s + w, r0)], YELLOW);
    top.poly([at(-0.4, -W), at(-0.4, W), at(2.6, W), at(2.6, -W)], BLACK);
    if (h.ils) { bar(0.1, -W, W); bar(1.7, -W, W); for (let r = -W; r < W; r += 3) for (const o of [0, 0.6]) top.poly([at(0.1, r + o), at(0.1, r + o + 0.3), at(2, r + o + 0.3), at(2, r + o)], YELLOW); }
    else { bar(0, -W, W); bar(0.6, -W, W); for (let r = -W; r < W; r += 1.83) { bar(1.2, r, r + 0.914); bar(1.8, r, r + 0.914); } }
  }
  RUNWAY_ENDS.forEach((e) => runway(rw, e));
  for (let i = 0; i < RUNWAY_ENDS.length; i += 2) centreAndEdges(rw, RUNWAY_ENDS[i], RUNWAY_ENDS[i + 1]);

  const g = new THREE.Group(); g.name = 'markings'; const atlas = glyphAtlas();
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }), {
    key: 'paint', uniforms: { uGlyph: { value: atlas } }, vertexPars: 'varying vec2 vG;', vertex: 'vG = uv;', pars: 'varying vec2 vG; uniform sampler2D uGlyph;',
    color: /* glsl */ `
      if (vG.x >= -0.5) { float k = texture2D(uGlyph, vG).r; if (k < 0.5) discard; }
      float wear = texture2D(uNoise, wPos.xz / 3.7).a * 0.6 + texture2D(uNoise, wPos.xz / 0.7).a * 0.4;
      diffuseColor.rgb *= 0.70 + 0.38 * texture2D(uNoise, wPos.xz / 11.0).r; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13), smoothstep(0.66, 0.84, wear) * 0.65);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.77, 0.82), uSnow * 0.7); diffuseColor.rgb *= mix(1.0, 0.66, uWet);`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.16, uWet);',
  });
  for (const q of [taxi, top, rw]) { const m = new THREE.Mesh(q.geometry(), mat); m.receiveShadow = true; m.matrixAutoUpdate = false; g.add(m); }
  return g;
}
