import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { chooseConfig, DemoTraffic } from '../src/data/demoTraffic';
import type { AircraftState } from '../src/data/types';
import { wgs84ToEnu } from '../src/geo/enu';
import { pointInRings, type Layout } from '../src/geo/layoutData';
import { RUNWAYS } from '../src/geo/runways';
import { DeadReckoner } from '../src/scene/aircraft/deadReckoning';

const layout = JSON.parse(readFileSync('public/data/kbos.json', 'utf8')) as Layout;

describe('demo traffic', () => {
  const log = new Map<string, AircraftState[]>(); const phases = new Set<string>(); let maxStep = 0;
  beforeAll(() => {
    const d = new DemoTraffic(layout); d.reset(300);
    let t = 1_000_000;
    for (let i = 0; i < 2400; i++, t += 500) for (const s of d.sample(t)) {
      phases.add(s.phase!); const l = log.get(s.id) ?? []; log.set(s.id, l);
      const p = l[l.length - 1];
      if (p) { const a = wgs84ToEnu(p.lat, p.lon), b = wgs84ToEnu(s.lat, s.lon); maxStep = Math.max(maxStep, Math.hypot(a.x - b.x, a.y - b.y)); }
      l.push({ ...s });
    }
  });
  it('runs the whole arrival and departure cycle without teleporting', () => {
    for (const p of ['parked', 'pushback', 'taxi-out', 'hold-short', 'line-up', 'takeoff', 'climb', 'arrival', 'rollout', 'taxi-in']) expect(phases, p).toContain(p);
    expect(maxStep).toBeLessThan(75);                                    // 150 m/s at 0.5 s
  });
  it('keeps ground traffic on pavement', () => {
    const paved = [...layout.asphalt, ...layout.apron]; let off = 0, n = 0;
    for (const l of log.values()) for (let i = 0; i < l.length; i += 20) {
      const s = l[i]; if (!s.onGround || s.phase === 'parked') continue; n++;
      const e = wgs84ToEnu(s.lat, s.lon); if (!paved.some((r) => pointInRings(e.x, e.y, r))) off++;
    }
    expect(n).toBeGreaterThan(100); expect(off / n).toBeLessThan(0.02);
  });
  it('picks a sensible runway for the wind', () => {
    expect(chooseConfig(40, 15).arr).toBe('4R'); expect(chooseConfig(210, 15).arr).toBe('22L'); expect(chooseConfig(320, 20).arr).toBe('33L');
    expect(RUNWAYS.flatMap((r) => r.ends.map((e) => e.id))).toContain(chooseConfig(120, 15).arr);
  });
  it('dead reckoning tracks 4 s samples of that traffic smoothly', () => {
    const errs: number[] = []; let jump = 0;
    for (const l of log.values()) {
      const moving = l.filter((s) => s.phase !== 'parked'); if (moving.length < 200) continue;
      const dr = new DeadReckoner(); let prev: { x: number; y: number; t: number } | null = null;
      moving.forEach((s, i) => {
        if (i % 8 === 0) dr.push({ ...s, exact: false }, s.t + 600);     // 4 s polls, 0.6 s latency
        const now = s.t + 600; if (i < 24) return;
        const p = dr.sample(now), e = wgs84ToEnu(s.lat, s.lon), v = (s.gsKt * 0.514444);
        const h = (s.track ?? 0) * Math.PI / 180;
        if (s.phase !== 'pushback') errs.push(Math.hypot(p.x - e.x - Math.sin(h) * v * 0.6, p.y - e.y - Math.cos(h) * v * 0.6));
        if (prev && s.phase !== 'pushback') jump = Math.max(jump, Math.hypot(p.x - prev.x, p.y - prev.y) - v * 0.5);
        prev = { x: p.x, y: p.y, t: now };
      });
    }
    errs.sort((a, b) => a - b);
    expect(errs.length).toBeGreaterThan(1000);
    expect(errs[errs.length >> 1]).toBeLessThan(3); expect(errs[Math.floor(errs.length * 0.95)]).toBeLessThan(25);
    expect(jump).toBeLessThan(30);
  });
});
