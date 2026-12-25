import * as THREE from 'three';
import { MODELS, type Livery, type ModelId } from './aircraftRegistry';

/** Paints the atlas laid out in blender/aircraft.py. Canvas y = (1 - v) * H. */
const W = 2048, H = 1024;
const FUS_TOP = 0, FUS_H = 0.7 * H, REG_Y = 0.72 * H, REG_H = 0.28 * H;
/** f: 0 belly, .25 port, .5 crown, .75 starboard, 1 belly. */
const fy = (f: number) => FUS_TOP + FUS_H * (1 - f);

function paintFin(g: CanvasRenderingContext2D, l: Livery, x: number, y: number, w: number, h: number): void {
  const c = l.fin.colors;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = c[0]; g.fillRect(x, y, w, h);
  const slant = (x0: number, w0: number, col: string) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(x + x0 * w, y + h); g.lineTo(x + (x0 + 0.62) * w, y); g.lineTo(x + (x0 + w0 + 0.62) * w, y); g.lineTo(x + (x0 + w0) * w, y + h); g.fill();
  };
  switch (l.fin.style) {
    case 'solid': if (c[1]) { g.fillStyle = c[1]; g.beginPath(); g.arc(x + w * 0.66, y + h * 0.42, h * 0.19, 0, Math.PI * 2); g.fill(); } break;
    case 'fade': { const gr = g.createLinearGradient(x, y + h, x + w, y); c.forEach((k, i) => gr.addColorStop(i / Math.max(1, c.length - 1), k)); g.fillStyle = gr; g.fillRect(x, y, w, h); break; }
    case 'stripes': for (let i = 0; i < 11; i++) { g.fillStyle = i < 6 ? (i % 2 ? c[1] : c[0]) : (i % 2 ? c[1] : c[2]); g.beginPath(); const t = y + (i / 11) * h; g.moveTo(x, t + h * 0.06); g.lineTo(x + w, t - h * 0.02); g.lineTo(x + w, t + h * 0.08); g.lineTo(x, t + h * 0.16); g.fill(); } break;
    case 'split': slant(0.18, 0.28, c[1]); slant(0.46, 0.5, c[2] ?? c[1]); break;
    case 'bands': slant(0.12, 0.14, c[1]); slant(0.32, 0.14, c[2] ?? c[1]); break;
    case 'grid': for (let i = 0; i < 9; i++) for (let j = 0; j < 6; j++) { if ((i * 7 + j * 5) % 4 === 0) continue; g.fillStyle = (i + j * 2) % 3 ? c[1] : c[2]; g.globalAlpha = 0.35 + 0.65 * (i / 9); const s = w / 13; g.fillRect(x + w * 0.12 + i * s * 1.4, y + h * 0.05 + j * s * 1.4, s, s); } break;
  }
  g.restore();
}

export function paintLivery(l: Livery, model: ModelId): HTMLCanvasElement {
  const m = MODELS[model];
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const px = W / m.length;                                    // pixels per metre along the fuselage
  const pr = FUS_H / (Math.PI * m.depth);                     // and around it
  g.fillStyle = '#c9cdd0'; g.fillRect(0, 0, W, H);
  g.fillStyle = l.body; g.fillRect(0, 0, W, FUS_H + 4);
  const both = (fn: (side: 1 | -1) => void) => { fn(1); fn(-1); };
  /** Side-relative ordinate: s = +1 port, -1 starboard; up = fraction of circumference above the waterline. */
  const sy = (side: 1 | -1, up: number) => fy(side === 1 ? 0.25 + up : 0.75 - up);

  if (l.belly) {
    g.fillStyle = l.belly; const b = 0.155 * FUS_H;
    g.fillRect(0, fy(0) - b, W, b + 4); g.fillRect(0, 0, W, b);
  }
  for (const c of l.cheat ?? []) both((s) => { g.fillStyle = c.color; const a = sy(s, c.y), b = sy(s, c.y + c.h); g.fillRect(0, Math.min(a, b), W, Math.abs(b - a)); });
  if (l.tailWrap) {
    g.fillStyle = l.fin.colors[0]; const x = W * (1 - l.tailWrap);
    both((s) => { g.beginPath(); g.moveTo(x + 0.06 * W, sy(s, -0.25)); g.quadraticCurveTo(x, sy(s, 0), x - 0.03 * W, sy(s, 0.25)); g.lineTo(W, sy(s, 0.25)); g.lineTo(W, sy(s, -0.25)); g.fill(); });
  }
  // Panel joints and a little grime so large white areas are not perfectly flat.
  g.strokeStyle = 'rgba(40,48,56,.13)'; g.lineWidth = 1;
  for (let d = 2.4; d < m.length - 1; d += 2.67) { g.beginPath(); g.moveTo(d * px, 0); g.lineTo(d * px, FUS_H); g.stroke(); }
  for (const f of [0.12, 0.2, 0.36, 0.64, 0.8, 0.88]) { g.beginPath(); g.moveTo(2 * px, fy(f)); g.lineTo(W * 0.94, fy(f)); g.stroke(); }
  const grime = g.createLinearGradient(0, fy(0.12), 0, fy(0)); grime.addColorStop(0, 'rgba(60,55,48,0)'); grime.addColorStop(1, 'rgba(60,55,48,.22)');
  g.fillStyle = grime; g.fillRect(W * 0.3, fy(0.12), W * 0.7, FUS_H * 0.12);
  g.save(); g.translate(0, FUS_H); g.scale(1, -1); g.fillStyle = grime; g.fillRect(W * 0.3, fy(0.12), W * 0.7, FUS_H * 0.12); g.restore();

  if (m.cabin) {
    const { from, to, pitch, doors } = m.cabin;
    const wu = 0.026, ww = 0.235 * px, wh = 0.34 * pr;
    both((s) => {
      const y = sy(s, wu);
      for (const d of doors) {
        g.strokeStyle = 'rgba(30,36,42,.62)'; g.lineWidth = 2;
        const top = sy(s, 0.098), bot = sy(s, -0.05);
        g.beginPath(); g.roundRect(d * px - 0.42 * px, Math.min(top, bot), 0.84 * px, Math.abs(top - bot), 5); g.stroke();
      }
      if (l.key !== 'fedex' && l.key !== 'ups') for (let d = from; d < to; d += pitch) {
        if (doors.some((q) => Math.abs(q - d) < 0.75)) continue;
        g.fillStyle = 'rgba(200,205,210,.9)'; g.beginPath(); g.roundRect(d * px - ww * 0.68, y - wh * 0.64, ww * 1.36, wh * 1.28, ww * 0.55); g.fill();
        g.fillStyle = '#12171d'; g.beginPath(); g.roundRect(d * px - ww / 2, y - wh / 2, ww, wh, ww * 0.42); g.fill();
      }
    });
    if (l.title) both((s) => {
      const size = 0.17 * m.depth * pr * 1.25 * (l.titleScale ?? 1);
      g.save(); g.font = `700 ${size}px ${l.titleFont ?? '"Helvetica Neue", Arial, sans-serif'}`; g.fillStyle = l.titleColor ?? '#222'; g.textBaseline = 'middle';
      const wpx = g.measureText(l.title!).width, x0 = (doors[0] + 1.3) * px;
      g.translate(x0 + wpx / 2, sy(s, 0.118 + 0.012 * (l.titleScale ?? 1))); if (s === -1) g.rotate(Math.PI);
      g.textAlign = 'center'; g.fillText(l.title!, 0, 0); g.restore();
    });
  }
  paintFin(g, l, 0, REG_Y, 0.34 * W, REG_H);
  g.fillStyle = l.engine ?? l.body; g.fillRect(0.355 * W, REG_Y, 0.29 * W, REG_H);
  g.fillStyle = 'rgba(30,36,42,.35)'; g.fillRect(0.50 * W, REG_Y, 2, REG_H); g.fillRect(0.585 * W, REG_Y, 2, REG_H);
  g.fillStyle = l.winglet ?? l.fin.colors[0]; g.fillRect(0.655 * W, REG_Y, 0.15 * W, REG_H);
  g.fillStyle = '#b9bec3'; g.fillRect(0.815 * W, REG_Y, 0.19 * W, REG_H);
  return cv;
}

/** Cabin windows glow at night: shared per model, white where a window is lit. */
function paintWindows(model: ModelId): HTMLCanvasElement {
  const m = MODELS[model], cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  if (!m.cabin) return cv;
  const px = W / m.length, pr = FUS_H / (Math.PI * m.depth); let seed = 7;
  for (const f of [0.276, 0.724]) for (let d = m.cabin.from; d < m.cabin.to; d += m.cabin.pitch) {
    seed = (seed * 16807) % 2147483647;
    if (m.cabin.doors.some((q) => Math.abs(q - d) < 0.75) || seed % 100 < 22) continue;
    const b = 150 + (seed % 90); g.fillStyle = `rgb(${b},${b * 0.86 | 0},${b * 0.66 | 0})`;
    g.fillRect(d * px - 0.1 * px, fy(f) - 0.15 * pr, 0.2 * px, 0.3 * pr);
  }
  return cv;
}

const cache = new Map<string, THREE.Texture>();
function texture(key: string, make: () => HTMLCanvasElement): THREE.Texture {
  let t = cache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(make());
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    cache.set(key, t);
  }
  return t;
}
export const liveryTexture = (l: Livery, m: ModelId) => texture(`${l.key}|${m}`, () => paintLivery(l, m));
export const windowTexture = (m: ModelId) => texture(`win|${m}`, () => paintWindows(m));
