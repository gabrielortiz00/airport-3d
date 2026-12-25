import { DEG, enuToWgs84, FT, KT } from '../geo/enu';
import { pointInRings, type Layout, type Stand } from '../geo/layoutData';
import { runwayCoords, runwayEnd, RUNWAY_ENDS, type RunwayEnd } from '../geo/runways';
import { Path, TaxiGraph, type Pt } from '../geo/taxiGraph';
import { lookupType, MODELS } from '../assets/aircraftRegistry';
import type { AircraftState } from './types';

/** Runway pairs Logan really uses, chosen by wind: [arrival, departure]. */
const CONFIGS: { arr: string; dep: string }[] = [
  { arr: '4R', dep: '9' }, { arr: '22L', dep: '22R' }, { arr: '33L', dep: '27' }, { arr: '15R', dep: '9' }, { arr: '27', dep: '33L' },
];
export function chooseConfig(windDir: number, windKt: number): { arr: string; dep: string } {
  if (windKt < 4) return CONFIGS[0];
  const head = (id: string) => Math.cos((windDir - runwayEnd(id).headingTrue) * DEG);
  // Slight bias keeps 4R (over the harbour) and 22L favoured in marginal winds, as in practice.
  const bias = [0.12, 0.1, 0.03, -0.1, 0];
  let best = CONFIGS[0], score = -Infinity;
  CONFIGS.forEach((c, i) => { const s = 1.4 * head(c.arr) + head(c.dep) + bias[i] * 4; if (s > score) { score = s; best = c; } });
  return best;
}

type Phase = 'parked' | 'pushback' | 'taxi-out' | 'hold-short' | 'line-up' | 'takeoff' | 'climb' | 'arrival' | 'rollout' | 'taxi-in';
interface Flight {
  id: string; callsign: string; type: string; reg: string; squawk: string; phase: Phase; timer: number;
  x: number; y: number; z: number; hdg: number; gs: number; vs: number;
  stand: Stand | null; rw: RunwayEnd | null; path: Path | null; s: number; limit: number;
  holds: { s: number; rw: string; own: boolean }[]; cleared: Set<string>; stuck: number;
  wheelbase: number; span: number; exitS: number; cruiseTurn: number; vApp: number; accel: number;
  /** Taxi route to follow once the pushback is complete. */
  next: Path | null;
  cached: AircraftState | null;
}
const FLEET: Record<string, string[]> = {
  JBU: ['A320', 'A320', 'A321', 'BCS3', 'BCS3', 'A21N'], DAL: ['BCS3', 'BCS1', 'A321', 'B738', 'B739', 'B752', 'A21N'], AAL: ['A321', 'B738', 'A319', 'B38M'], UAL: ['B738', 'B39M', 'A320', 'A21N'],
  SWA: ['B737', 'B738', 'B38M'], ASA: ['B739', 'B39M'], RPA: ['E75L'], EDV: ['CRJ9'], ACA: ['BCS3', 'A320'], POE: ['E295'], BAW: ['A35K', 'B77W', 'B789'], DLH: ['A333', 'B789', 'A359'], AFR: ['A333', 'A359'], EIN: ['A333', 'A21N'], VIR: ['A339', 'A35K'], UAE: ['B77W'], ICE: ['B38M', 'B752'], SWR: ['A333'], QTR: ['B77W'], FDX: ['B763'], UPS: ['B763'], EJA: ['C68A', 'GLF5'],
};
const BY_PIER: Record<string, string[]> = {
  A: ['DAL', 'DAL', 'DAL', 'EDV'], B: ['AAL', 'AAL', 'UAL', 'RPA', 'SWA', 'UAL', 'ACA'], C: ['JBU', 'JBU', 'JBU', 'JBU', 'EIN'], E: ['BAW', 'DLH', 'AFR', 'VIR', 'UAE', 'ICE', 'SWR', 'QTR', 'JBU'], S: ['FDX', 'UPS'], N: ['EJA'],
};
const NARROW_STANDS = /^(A|B|C)/;
/** Smooth 3 deg glidepath that rounds out into the touchdown point. */
const FLARE = 2.4;
export const glideHeight = (toAim: number, gsDeg = 3) => {
  const h = toAim * Math.tan(gsDeg * DEG);
  return h > 60 ? h : FLARE * Math.log1p(Math.exp(h / FLARE)) - FLARE * Math.log1p(Math.exp(-6));
};

export class DemoTraffic {
  private flights: Flight[] = []; private graph: TaxiGraph; private rng: () => number;
  private nextArrival = 5; private seq = 0; private time = 0; private last = 0; private used = new Set<string>();
  config = CONFIGS[0];

  constructor(private layout: Layout, seed = 4) {
    this.graph = new TaxiGraph(layout);
    let s = seed; this.rng = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  setWind(dir: number, kt: number): void { this.config = chooseConfig(dir, kt); }

  /** Clears the field, fills the gates and runs forward so the scene opens mid-operation. */
  reset(warmSeconds = 420): void {
    this.flights = []; this.used.clear(); this.nextArrival = 5; this.time = 0;
    const gates = this.layout.stands.filter((s) => s.gate || /^S/.test(s.ref));
    for (let i = gates.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [gates[i], gates[j]] = [gates[j], gates[i]]; }
    for (const g of gates) { if (this.flights.length >= 44) break; this.park(g); }
    let k = 0;
    for (const f of this.flights) f.timer = k < 9 && f.stand!.gate ? 15 + k++ * 75 : 1200 + this.rng() * 2400;
    for (let t = 0; t < warmSeconds; t += 0.25) this.step(0.25);
    this.last = 0;
  }

  /** Advances to `now` (ms) and returns the exact state of every aircraft. */
  sample(now: number): AircraftState[] {
    let dt = this.last ? Math.min(2, (now - this.last) / 1000) : 0;
    this.last = now;
    while (dt > 0) { const h = Math.min(0.1, dt); this.step(h); dt -= h; }
    return this.flights.map((f) => this.state(f, now));
  }

  private state(f: Flight, now: number): AircraftState {
    if (f.phase === 'parked' && f.cached) { f.cached.t = now; return f.cached; }
    const g = enuToWgs84(f.x, f.y, f.z), onGround = f.z < 0.15;
    const s: AircraftState = {
      id: f.id, callsign: f.callsign, reg: f.reg, type: f.type, category: '', lat: g.lat, lon: g.lon, altFt: onGround ? 0 : g.altFt, onGround,
      gsKt: Math.abs(f.gs) / KT, track: f.hdg, heading: f.hdg, vsFpm: onGround ? 0 : (f.vs / FT) * 60, squawk: f.squawk, t: now, source: 'demo', exact: true, phase: f.phase,
    };
    if (f.phase === 'parked') f.cached = s;
    return s;
  }

  // ---- fleet ---------------------------------------------------------------------------
  private pick<T>(a: T[]): T { return a[Math.floor(this.rng() * a.length)]; }
  /** Plausible registration in the operator's national format. */
  private registration(callsign: string): string {
    const L = (n: number) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNOPQRSTUVWXYZ'[Math.floor(this.rng() * 25)]).join('');
    const op = callsign.slice(0, 3), pre = ({ BAW: 'G-', VIR: 'G-V', DLH: 'D-A', AFR: 'F-', EIN: 'EI-', UAE: 'A6-E', QTR: 'A7-B', ICE: 'TF-', SWR: 'HB-J', ACA: 'C-F' } as Record<string, string>)[op];
    if (pre) { const total = { 'EI-': 3, 'TF-': 3, 'HB-J': 2, 'A6-E': 2, 'A7-B': 2 }[pre] ?? 4 - (pre.length - 2); return pre + L(total); }
    const tail = ({ JBU: 'JB', DAL: 'DN', EDV: 'PQ', AAL: 'AA', UAL: 'UA', RPA: 'YX', SWA: 'WN', ASA: 'AK', FDX: 'FE', UPS: 'UP', EJA: 'QS' } as Record<string, string>)[op];
    return `N${100 + Math.floor(this.rng() * 899)}${tail ?? L(2)}`;
  }
  private make(airline: string, type: string): Flight {
    const info = lookupType(type), m = MODELS[info.model]; this.seq++;
    let callsign = '';
    do callsign = airline + (airline === 'EJA' ? 300 + Math.floor(this.rng() * 600) : 10 + Math.floor(this.rng() * 2700)); while (this.used.has(callsign));
    this.used.add(callsign);
    const heavy = m.span > 50;
    return {
      id: `demo${this.seq}`, callsign, type, reg: this.registration(callsign), squawk: String(1000 + Math.floor(this.rng() * 6777)).replace(/[89]/g, '3'), phase: 'parked', timer: 0,
      x: 0, y: 0, z: 0, hdg: 0, gs: 0, vs: 0, stand: null, rw: null, path: null, s: 0, limit: 0, holds: [], cleared: new Set(), stuck: 0,
      wheelbase: m.wheelbase * info.scale, span: m.span * info.scale, exitS: 0, cruiseTurn: this.pick([-1, 1]) * (15 + this.rng() * 50), vApp: heavy ? 74 : 69 + this.rng() * 4, accel: heavy ? 1.75 : 2.15, next: null, cached: null,
    };
  }
  private fits(g: Stand, span: number): boolean {
    return this.flights.every((o) => !o.stand || (o.stand !== g && Math.hypot(o.stand.x - g.x, o.stand.y - g.y) > (o.span + span) / 2 + 3));
  }
  private typeFor(g: Stand): [string, string] {
    const airline = this.pick(BY_PIER[g.ref[0]] ?? ['EJA']);
    let types = FLEET[airline];
    if (NARROW_STANDS.test(g.ref)) types = types.filter((t) => MODELS[lookupType(t).model].span < 45);
    return [airline, this.pick(types.length ? types : ['A320'])];
  }
  private park(g: Stand): void {
    const [a, t] = this.typeFor(g), f = this.make(a, t);
    if (!this.fits(g, f.span)) return;
    f.stand = g; this.setParked(f); this.flights.push(f);
  }
  /** Stand coordinates mark the nose wheel; the model origin is the main gear. */
  private setParked(f: Flight): void {
    const g = f.stand!, h = g.hdg * DEG;
    f.phase = 'parked'; f.hdg = g.hdg; f.x = g.x - Math.sin(h) * f.wheelbase; f.y = g.y - Math.cos(h) * f.wheelbase; f.z = f.gs = f.vs = 0; f.cached = null; f.path = null;
  }

  // ---- routing -------------------------------------------------------------------------
  private setPath(f: Flight, p: Path, own: string | null): void {
    f.path = p; f.s = 0; f.cleared.clear(); f.holds = []; f.stuck = 0;
    for (const e of RUNWAY_ENDS.filter((_, i) => i % 2 === 0)) {
      let inside = true;
      for (let s = 0; s < p.length; s += 8) {
        const q = p.at(s), c = runwayCoords(e, q.x, q.y);
        const now = Math.abs(c.right) < e.width / 2 + 52 && c.along > -60 && c.along < e.length + 60;
        if (now && !inside) f.holds.push({ s: Math.max(0, s - 6), rw: e.runway.name, own: e.runway.name === own });
        inside = now;
      }
    }
    f.holds.sort((a, b) => a.s - b.s);
  }

  private startPush(f: Flight): boolean {
    const rw = runwayEnd(this.config.dep), g = f.stand!, h = g.hdg * DEG;
    const line: Pt[] = []; for (let i = 0; i < g.line.length; i += 2) line.push([g.line[i], g.line[i + 1]]);
    const start = this.graph.nodeAt(line[0][0], line[0][1]);
    const list = this.graph.onRunway.get(rw.runway.name)!.map((n) => ({ ...n, d: runwayCoords(rw, ...this.graph.nodes[n.node]).along })).filter((n) => n.d < 750 && n.d > -5).sort((a, b) => a.d - b.d);
    for (const n of list.slice(0, 4)) {
      const r = this.graph.route(start, n.node);
      if (!r || r.length < 3) continue;
      const probe = new Path(r, 0).at(18), dx = probe.x - r[0][0], dy = probe.y - r[0][1], l = Math.hypot(dx, dy) || 1;
      const out: Pt = [r[0][0] - (dx / l) * (45 + f.wheelbase), r[0][1] - (dy / l) * (45 + f.wheelbase)];
      if (this.layout.buildings.some((b) => b.poly.some((p) => pointInRings(out[0], out[1], p)))) continue;
      const push = [[g.x - Math.sin(h) * f.wheelbase, g.y - Math.cos(h) * f.wheelbase] as Pt, ...line.slice(1, -1).reverse().filter((q) => Math.hypot(q[0] - g.x, q[1] - g.y) > f.wheelbase + 4), r[0], out];
      const tx = this.graph.nodes[n.node], end: Pt = [tx[0] + rw.ux * 90, tx[1] + rw.uy * 90];
      f.rw = rw; f.exitS = 0;
      this.setPath(f, new Path(push, 4), null); f.holds = [];
      f.next = new Path([out, ...r, end], 3);
      return true;
    }
    return false;
  }

  private spawnArrival(): void {
    const free = this.layout.stands.filter((g) => g.gate);
    for (let i = 0; i < 40; i++) {
      const g = this.pick(free), [a, t] = this.typeFor(g), f = this.make(a, t);
      if (!this.fits(g, f.span)) continue;
      const rw = runwayEnd(this.config.arr); f.stand = g; f.rw = rw; f.phase = 'arrival'; f.timer = 0;
      const aim = rw.displaced + 330, side = this.pick([-1, 1]), at = (d: number, r: number): Pt => [rw.x + rw.ux * d + rw.rx * r, rw.y + rw.uy * d + rw.ry * r];
      // 9 nm final joined from a base leg on either side
      f.path = new Path([at(aim - 19500, side * 9000), at(aim - 19500, side * 4500), at(aim - 19000, side * 1800), at(aim - 17200, side * 330), at(aim - 15000, 0), at(aim - 9000, 0), at(aim, 0), at(aim + 900, 0)], 0);
      f.path = new Path(spline(f.path.pts), 0);
      f.s = 0; f.limit = f.path.length - 900; f.gs = 108; f.holds = []; this.place(f, 0); f.z = this.arrivalHeight(f);
      this.flights.push(f); return;
    }
  }
  private arrivalHeight(f: Flight): number { const d = f.limit - f.s, h = glideHeight(d, f.rw!.def.papiDeg), cap = 1050; return h > cap - 150 ? cap - 150 * Math.exp(-(h - cap + 150) / 150) : h; }
  private toThreshold(f: Flight): number { return f.phase === 'arrival' ? (f.limit - f.s) / Math.max(40, f.gs) : Infinity; }

  private planExit(f: Flight): void {
    const rw = f.rw!, here = runwayCoords(rw, f.x, f.y).along;
    const nodes = this.graph.onRunway.get(rw.runway.name)!.map((n) => ({ node: n.node, d: runwayCoords(rw, ...this.graph.nodes[n.node]).along })).sort((a, b) => a.d - b.d);
    const need = here + (f.gs ** 2 - 15 ** 2) / (2 * 1.75);
    const target = this.graph.standNode(f.stand!);
    for (const n of [...nodes.filter((q) => q.d > need), ...nodes.filter((q) => q.d > here + 500).reverse()]) {
      const r = this.graph.route(n.node, target, [rw.ux, rw.uy]);
      if (!r || r.length < 3) continue;
      const q = new Path(r, 0).at(60), c = runwayCoords(rw, q.x, q.y);
      if (Math.abs(c.right) < 12) continue;                       // stays on the runway: not an exit
      const raw: Pt[] = [[f.x, f.y], [rw.x + rw.ux * (n.d - 25), rw.y + rw.uy * (n.d - 25)], ...r];
      const w = f.wheelbase, h = f.stand!.hdg * DEG; raw[raw.length - 1] = [f.stand!.x - Math.sin(h) * w, f.stand!.y - Math.cos(h) * w];
      const p = new Path(raw.filter((k, i) => i < 2 || i === raw.length - 1 || Math.hypot(k[0] - f.stand!.x, k[1] - f.stand!.y) > w + 3), 3);
      this.setPath(f, p, rw.runway.name); f.exitS = n.d - here;
      return;
    }
    f.path = null;
  }

  // ---- traffic rules -------------------------------------------------------------------
  private runwayBusy(name: string, self: Flight): boolean {
    return this.flights.some((f) => f !== self && f.rw?.runway.name === name && ((f.phase === 'arrival' && this.toThreshold(f) < 38) || f.phase === 'line-up' || f.phase === 'rollout' || (f.phase === 'takeoff' && f.z < 30)));
  }
  private mayDepart(f: Flight): boolean {
    const name = f.rw!.runway.name;
    if (this.flights.some((o) => o !== f && ((o.phase === 'arrival' && this.toThreshold(o) < 62) || o.phase === 'rollout' || o.phase === 'line-up' || (o.phase === 'takeoff' && o.z < 120)))) return false;
    // anyone still crossing our runway?
    return !this.flights.some((o) => { if (o === f || !(o.phase === 'taxi-in' || o.phase === 'taxi-out')) return false; const e = runwayEnd(name.split('/')[0]), c = runwayCoords(e, o.x, o.y); return Math.abs(c.right) < 60 && c.along > 0 && c.along < e.length; });
  }
  private blocked(f: Flight): boolean {
    const h = f.hdg * DEG, ux = Math.sin(h), uy = Math.cos(h);
    for (const o of this.flights) {
      if (o === f || o.z > 1 || o.phase === 'parked' || o.phase === 'arrival') continue;
      const dx = o.x - f.x, dy = o.y - f.y, a = dx * ux + dy * uy, r = Math.abs(dx * uy - dy * ux);
      if (a > 4 && a < 95 && r < 24 + a * 0.12 && (o.gs < 0.5 ? f.id > o.id || Math.cos((o.hdg - f.hdg) * DEG) > 0.3 : true)) return true;
    }
    return false;
  }

  // ---- integration ---------------------------------------------------------------------
  private place(f: Flight, back = 0): void { const q = f.path!.at(f.s); f.x = q.x; f.y = q.y; f.hdg = (q.hdg + back) % 360; }

  private taxi(f: Flight, dt: number, own: string | null): boolean {
    const p = f.path!, remain = p.length - f.s;
    // slow for curvature over the next 45 m
    const h0 = p.at(f.s).hdg, h1 = p.at(f.s + 45).hdg, bend = Math.abs(((h1 - h0 + 540) % 360) - 180);
    let v = Math.min(9.5, Math.max(3.2, 10 - bend * 0.12), Math.sqrt(2 * 0.45 * remain) + 0.25);
    for (const h of f.holds) {
      const key = `${h.rw}@${h.s | 0}`; if (h.s < f.s - 1 || f.cleared.has(key)) continue;
      const d = h.s - f.s;
      if (h.own && own === h.rw) { v = Math.min(v, Math.sqrt(Math.max(0, 2 * 0.6 * (d - 2)))); if (d < 4) return true; break; }
      if (d < 60) { if (d < 45 && !this.runwayBusy(h.rw, f)) f.cleared.add(key); else v = Math.min(v, Math.sqrt(Math.max(0, 2 * 0.6 * (d - 2)))); }
      break;
    }
    if (this.blocked(f)) { f.stuck += dt; if (f.stuck < 45) v = 0; else if (f.stuck > 60) f.stuck = 0; } else f.stuck = Math.max(0, f.stuck - dt);
    f.gs += Math.max(-1.3 * dt, Math.min(0.7 * dt, v - f.gs)); f.s += f.gs * dt; this.place(f);
    return false;
  }

  private step(dt: number): void {
    this.time += dt; this.nextArrival -= dt;
    if (this.nextArrival <= 0) { if (this.flights.filter((f) => f.phase === 'arrival').length < 4) this.spawnArrival(); this.nextArrival = 105 + this.rng() * 45; }
    for (const f of this.flights) {
      switch (f.phase) {
        case 'parked':
          f.timer -= dt;
          if (f.timer <= 0) { const out = this.flights.filter((o) => o.phase === 'pushback' || o.phase === 'taxi-out' || o.phase === 'hold-short').length; if (out < 6 && this.startPush(f)) { f.phase = 'pushback'; f.cached = null; } else f.timer = 30; }
          break;
        case 'pushback': {
          const p = f.path!, v = Math.min(1.7, Math.sqrt(0.5 * Math.max(0, p.length - f.s)) + 0.08);
          f.gs += Math.max(-0.4 * dt, Math.min(0.25 * dt, v - f.gs)); f.s += f.gs * dt; this.place(f, 180);
          if (p.length - f.s < 0.3) { f.timer += dt; f.gs = 0; if (f.timer > 14) { this.setPath(f, f.next!, f.rw!.runway.name); f.phase = 'taxi-out'; f.stand = null; f.timer = 0; } } else f.timer = 0;
          break;
        }
        case 'taxi-out':
          if (this.taxi(f, dt, f.rw!.runway.name)) { f.phase = 'hold-short'; f.timer = 6; }
          else if (f.path!.length - f.s < 2) { f.phase = 'line-up'; f.timer = 3; }
          break;
        case 'hold-short':
          f.gs = Math.max(0, f.gs - 1.3 * dt); f.timer -= dt;
          if (f.timer < 0 && this.mayDepart(f)) { f.phase = 'line-up'; f.timer = 4; }
          break;
        case 'line-up': {
          const p = f.path!, left = p.length - f.s, v = Math.min(8, Math.sqrt(1.0 * Math.max(0, left)));
          f.gs += Math.max(-1.2 * dt, Math.min(0.8 * dt, v - f.gs)); f.s += f.gs * dt; this.place(f);
          if (left < 1.5) { f.gs = 0; f.hdg = f.rw!.headingTrue; f.timer -= dt; if (f.timer < 0) { f.phase = 'takeoff'; f.path = null; } }
          break;
        }
        case 'takeoff': case 'climb': {
          const h = f.hdg * DEG, vr = f.accel > 2 ? 75 : 82, a = f.z > 0 ? (f.gs < 88 ? 0.8 : f.z > 900 && f.gs < 128 ? 0.7 : 0) : f.accel;
          f.gs += a * dt; f.x += Math.sin(h) * f.gs * dt; f.y += Math.cos(h) * f.gs * dt;
          const target = f.gs > vr ? 12.5 : 0; f.vs += (target - f.vs) * Math.min(1, dt / 3.2); f.z += f.vs * dt;
          if (f.z > 240) { f.phase = 'climb'; if (f.timer < 1) f.timer = 1; const turned = f.timer - 1; if (turned < Math.abs(f.cruiseTurn)) { const d = Math.min(2.1 * dt, Math.abs(f.cruiseTurn) - turned); f.timer += d; f.hdg = (f.hdg + Math.sign(f.cruiseTurn) * d + 360) % 360; } } else f.timer = 0;
          break;
        }
        case 'arrival': {
          const d = f.limit - f.s, v = d > 15000 ? 100 : d > 8500 ? 88 : d > 6500 ? 78 : f.vApp;
          f.gs += Math.max(-0.75 * dt, Math.min(0.5 * dt, v - f.gs)); if (f.z < 9) f.gs -= 0.9 * dt;
          f.s += f.gs * dt; this.place(f); const z = Math.max(0, this.arrivalHeight(f)); f.vs = (z - f.z) / dt; f.z = z;
          if (f.z <= 0.02) { f.z = 0; f.vs = 0; f.phase = 'rollout'; f.hdg = f.rw!.headingTrue; this.planExit(f); }
          break;
        }
        case 'rollout': {
          if (!f.path) { f.timer = -1; break; }
          const left = f.exitS - f.s, v = Math.sqrt(12 ** 2 + 2 * 1.75 * Math.max(0, left - 20));
          f.gs = Math.max(9, Math.min(f.gs - 0.3 * dt, v)); f.s += f.gs * dt; this.place(f);
          const c = runwayCoords(f.rw!, f.x, f.y);
          if (Math.abs(c.right) > 55 || f.s > f.exitS + 160) f.phase = 'taxi-in';
          break;
        }
        case 'taxi-in':
          this.taxi(f, dt, null);
          if (f.path!.length - f.s < 0.4) { this.setParked(f); f.timer = 420 + this.rng() * 900; }
          break;
      }
    }
    this.flights = this.flights.filter((f) => {
      const gone = (f.phase === 'climb' && Math.hypot(f.x, f.y) > 26000) || (f.phase === 'rollout' && !f.path);
      if (gone) this.used.delete(f.callsign);
      return !gone;
    });
  }
}

/** Dense Catmull-Rom resampling so the base-to-final turn is flown, not cornered. */
function spline(p: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let k = 0; k < 24; k++) {
      const t = k / 24, f = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(p[p.length - 1]);
  return out;
}
