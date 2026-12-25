import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { angleDiff, enuToWgs84, FT, wgs84ToEnu } from '../src/geo/enu';
import { runwayCoords, runwayEnd, RUNWAY_ENDS, RUNWAYS, TOWER } from '../src/geo/runways';
import type { Layout } from '../src/geo/layoutData';
import { pointInRings } from '../src/geo/layoutData';

const layout = JSON.parse(readFileSync('public/data/kbos.json', 'utf8')) as Layout;

describe('enu', () => {
  it('puts the reference point at the origin and round-trips', () => {
    const o = wgs84ToEnu(42.3656, -71.0096);
    expect(Math.hypot(o.x, o.y, o.z)).toBeLessThan(1e-6);
    for (const [x, y, z] of [[1500, -1200, 30], [-24000, 9000, 900], [27000, 27000, 3000]]) {
      const g = enuToWgs84(x, y, z), e = wgs84ToEnu(g.lat, g.lon, g.altFt);
      expect(Math.hypot(e.x - x, e.y - y, e.z - z)).toBeLessThan(0.01);
    }
  });
  it('wraps angle differences', () => { expect(angleDiff(5, 355)).toBe(10); expect(angleDiff(355, 5)).toBe(-10); });
});

describe('runways', () => {
  it('match FAA published length and true heading', () => {
    const faa: Record<string, number> = { '4R': 20, '22L': 200, '4L': 20, '22R': 200, '9': 77, '27': 257, '15R': 135, '33L': 315, '14': 125, '32': 305, '15L': 135, '33R': 315 };
    for (const e of RUNWAY_ENDS) {
      expect(Math.abs(e.length / FT - e.runway.lengthFt)).toBeLessThan(2);
      expect(Math.abs(angleDiff(e.headingTrue, faa[e.def.id]))).toBeLessThan(0.75);
    }
    expect(RUNWAYS).toHaveLength(6);
  });
  it('agree with the independently mapped OSM taxiway network and stay on land', () => {
    for (const e of RUNWAY_ENDS) expect(layout.land.some((r) => pointInRings(e.x + e.ux * 60, e.y + e.uy * 60, r))).toBe(true);
    const r = runwayEnd('4R');
    const on = layout.taxi.flatMap((t) => { const o: number[] = []; for (let i = 0; i < t.pts.length; i += 2) { const c = runwayCoords(r, t.pts[i], t.pts[i + 1]); if (Math.abs(c.right) < 2.5 && c.along > 0 && c.along < r.length) o.push(c.right); } return o; });
    expect(on.length).toBeGreaterThan(8);
    expect(layout.land.some((g) => pointInRings(TOWER.x, TOWER.y, g))).toBe(true);
  });
});
