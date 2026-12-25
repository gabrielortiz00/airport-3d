import type { Layout, Stand } from './layoutData';
import { RUNWAYS, resolveEnd, runwayCoords } from './runways';

export type Pt = [number, number];
interface Edge { to: number; len: number; cost: number }

/**
 * Routable graph of taxiway/taxilane centrelines, stand lead-ins and runway centrelines.
 * OSM ways share exact node coordinates at junctions, so equal coordinates = same node.
 */
export class TaxiGraph {
  readonly nodes: Pt[] = [];
  private adj: Edge[][] = [];
  private index = new Map<string, number>();
  /** Nodes on each runway's centreline (by runway name), with distance along ends[0]. */
  readonly onRunway = new Map<string, { node: number; along: number }[]>();

  constructor(layout: Layout) {
    for (const t of layout.taxi) this.addLine(t.pts, t.kind === 'taxiway' ? 1 : 1.25);
    for (const s of layout.stands) this.addLine(s.line, 3);
    for (const rw of RUNWAYS) {
      const e = resolveEnd(rw, 0);
      const list: { node: number; along: number }[] = [];
      this.nodes.forEach((p, node) => {
        const c = runwayCoords(e, p[0], p[1]);
        if (Math.abs(c.right) < 2.5 && c.along > -5 && c.along < e.length + 5) list.push({ node, along: c.along });
      });
      list.sort((a, b) => a.along - b.along);
      for (let i = 1; i < list.length; i++) this.link(list[i - 1].node, list[i].node, 8);
      this.onRunway.set(rw.name, list);
    }
  }

  private node(x: number, y: number): number {
    const k = `${x.toFixed(1)},${y.toFixed(1)}`;
    let i = this.index.get(k);
    if (i === undefined) { i = this.nodes.push([x, y]) - 1; this.adj.push([]); this.index.set(k, i); }
    return i;
  }
  private link(a: number, b: number, weight: number): void {
    if (a === b) return;
    const len = Math.hypot(this.nodes[a][0] - this.nodes[b][0], this.nodes[a][1] - this.nodes[b][1]);
    if (this.adj[a].some((e) => e.to === b)) return;
    this.adj[a].push({ to: b, len, cost: len * weight });
    this.adj[b].push({ to: a, len, cost: len * weight });
  }
  private addLine(p: number[], weight: number): void {
    for (let i = 2; i < p.length; i += 2) this.link(this.node(p[i - 2], p[i - 1]), this.node(p[i], p[i + 1]), weight);
  }
  nodeAt(x: number, y: number): number {
    let best = 0, bd = Infinity;
    this.nodes.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; best = i; } });
    return best;
  }
  standNode(s: Stand): number { return this.nodeAt(s.x, s.y); }

  /**
   * Shortest path that never turns more than ~100 deg at a node (aircraft cannot reverse).
   * Dijkstra over directed edges; `heading` (unit vector) constrains the first leg.
   */
  route(from: number, to: number, heading?: Pt): Pt[] | null {
    type S = { node: number; prev: S | null; cost: number; dx: number; dy: number };
    const heap: S[] = [];
    const push = (s: S) => {
      let i = heap.push(s) - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p].cost <= heap[i].cost) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = (): S => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let m = i; const l = 2 * i + 1, r = l + 1;
          if (l < heap.length && heap[l].cost < heap[m].cost) m = l;
          if (r < heap.length && heap[r].cost < heap[m].cost) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    const done = new Set<number>();
    push({ node: from, prev: null, cost: 0, dx: heading?.[0] ?? 0, dy: heading?.[1] ?? 0 });
    while (heap.length) {
      const s = pop();
      const key = s.node * 65536 + (s.prev ? s.prev.node : 65535);
      if (done.has(key)) continue;
      done.add(key);
      if (s.node === to) {
        const out: Pt[] = [];
        for (let k: S | null = s; k; k = k.prev) out.push(this.nodes[k.node]);
        return out.reverse();
      }
      const p = this.nodes[s.node];
      for (const e of this.adj[s.node]) {
        const q = this.nodes[e.to];
        const dx = (q[0] - p[0]) / e.len, dy = (q[1] - p[1]) / e.len;
        const dot = s.dx * dx + s.dy * dy;
        if ((s.dx || s.dy) && dot < -0.2) continue;
        push({ node: e.to, prev: s, cost: s.cost + e.cost + (s.prev ? (1 - dot) * 25 : 0), dx, dy });
      }
    }
    return null;
  }
}

/** Arc-length parameterised polyline with rounded corners. */
export class Path {
  readonly pts: Pt[]; readonly s: number[] = [0]; readonly length: number;
  constructor(raw: Pt[], smooth = 2) {
    let p = raw.filter((q, i) => i === 0 || Math.hypot(q[0] - raw[i - 1][0], q[1] - raw[i - 1][1]) > 0.05);
    for (let k = 0; k < smooth; k++) p = chaikin(p);
    this.pts = p;
    for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    this.length = this.s[this.s.length - 1];
  }
  at(d: number): { x: number; y: number; hdg: number } {
    const { s, pts } = this;
    const c = Math.max(0, Math.min(this.length, d));
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= c) lo = m; else hi = m; }
    const t = (c - s[lo]) / Math.max(1e-6, s[hi] - s[lo]);
    const a = pts[lo], b = pts[hi];
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, hdg: (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360 };
  }
}

function chaikin(p: Pt[]): Pt[] {
  if (p.length < 3) return p;
  const out: Pt[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const cut = (q: Pt): Pt => {                       // cut at most 14 m so straights stay straight
      const l = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), t = Math.min(0.25, 14 / Math.max(l, 1e-6));
      return [p[i][0] + (q[0] - p[i][0]) * t, p[i][1] + (q[1] - p[i][1]) * t];
    };
    out.push(cut(p[i - 1]), cut(p[i + 1]));
  }
  out.push(p[p.length - 1]);
  return out;
}
