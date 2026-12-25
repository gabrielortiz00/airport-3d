import { DEG, FT, wgs84ToEnu } from './enu';

/**
 * FAA NASR runway data for KBOS. Endpoints are the physical pavement ends; the landing
 * threshold is displaced from them where `displacedFt` is non-zero.
 */
export type ApproachLights = 'ALSF2' | 'MALSR' | 'MALSF' | null;
export interface RunwayEndDef {
  id: string; lat: number; lon: number; elevFt: number; displacedFt: number;
  als: ApproachLights; papi: 'L' | 'R' | null; papiDeg: number;
  reil: boolean; tdzLights: boolean; marking: 'precision' | 'basic';
  landing: boolean; takeoff: boolean;
}
export interface RunwayDef { name: string; lengthFt: number; widthFt: number; centerlineLights: boolean; ends: [RunwayEndDef, RunwayEndDef] }

const end = (id: string, lat: number, lon: number, elevFt: number, o: Partial<RunwayEndDef> = {}): RunwayEndDef => ({
  id, lat, lon, elevFt, displacedFt: 0, als: null, papi: 'L', papiDeg: 3, reil: false, tdzLights: false,
  marking: 'precision', landing: true, takeoff: true, ...o,
});

export const RUNWAYS: RunwayDef[] = [
  { name: '4R/22L', lengthFt: 10006, widthFt: 150, centerlineLights: true, ends: [
    end('4R', 42.35105817, -71.01179388, 18.8, { displacedFt: 1155, als: 'ALSF2', tdzLights: true }),
    end('22L', 42.37689997, -70.99929092, 14.5, { displacedFt: 1199, als: 'MALSF', papi: 'R' })] },
  { name: '4L/22R', lengthFt: 7864, widthFt: 150, centerlineLights: true, ends: [
    end('4L', 42.35798825, -71.01433853, 13.9, { papiDeg: 3.1, reil: true }),
    end('22R', 42.37829887, -71.00451387, 14.9, { displacedFt: 819 })] },
  { name: '9/27', lengthFt: 7001, widthFt: 150, centerlineLights: true, ends: [
    end('9', 42.35575417, -71.01289408, 16.7, { marking: 'basic', papi: null }),
    end('27', 42.36021575, -70.98770212, 14.8, { reil: true })] },
  { name: '15R/33L', lengthFt: 10083, widthFt: 150, centerlineLights: true, ends: [
    end('15R', 42.37427080, -71.01789213, 18.9, { displacedFt: 882, als: 'MALSR', tdzLights: true }),
    end('33L', 42.35465078, -70.99158605, 15.7, { als: 'ALSF2', papi: 'R', tdzLights: true })] },
  { name: '14/32', lengthFt: 5000, widthFt: 100, centerlineLights: false, ends: [
    end('14', 42.35659780, -71.02327462, 16.0, { marking: 'basic', papi: null, landing: false }),
    end('32', 42.34859903, -71.00824558, 19.1, { reil: true, takeoff: false })] },
  { name: '15L/33R', lengthFt: 2557, widthFt: 100, centerlineLights: false, ends: [
    end('15L', 42.37319467, -71.00861242, 14.8, { marking: 'basic', papi: null }),
    end('33R', 42.36821642, -71.00194467, 14.0, { marking: 'basic', papi: 'R' })] },
];

/** A runway direction resolved into ENU metres. */
export interface RunwayEnd {
  def: RunwayEndDef; runway: RunwayDef;
  /** Pavement end this direction starts from. */
  x: number; y: number;
  /** Unit vector along the direction of travel, and its right-hand normal. */
  ux: number; uy: number; rx: number; ry: number;
  headingTrue: number; length: number; width: number; displaced: number;
}

export function resolveEnd(runway: RunwayDef, i: 0 | 1): RunwayEnd {
  const a = runway.ends[i], b = runway.ends[1 - i];
  const p = wgs84ToEnu(a.lat, a.lon), q = wgs84ToEnu(b.lat, b.lon);
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  const ux = (q.x - p.x) / length, uy = (q.y - p.y) / length;
  return {
    def: a, runway, x: p.x, y: p.y, ux, uy, rx: uy, ry: -ux, length,
    headingTrue: (Math.atan2(ux, uy) / DEG + 360) % 360,
    width: runway.widthFt * FT, displaced: a.displacedFt * FT,
  };
}

export const RUNWAY_ENDS: RunwayEnd[] = RUNWAYS.flatMap((r) => [resolveEnd(r, 0), resolveEnd(r, 1)]);
export const runwayEnd = (id: string): RunwayEnd => {
  const e = RUNWAY_ENDS.find((r) => r.def.id === id);
  if (!e) throw new Error(`Unknown runway ${id}`);
  return e;
};
/** ENU point `along` metres from the pavement end and `right` metres right of centreline. */
export const runwayPoint = (r: RunwayEnd, along: number, right = 0): [number, number] =>
  [r.x + r.ux * along + r.rx * right, r.y + r.uy * along + r.ry * right];

/** Runway-relative coordinates of an ENU point. */
export function runwayCoords(r: RunwayEnd, x: number, y: number): { along: number; right: number } {
  const dx = x - r.x, dy = y - r.y;
  return { along: dx * r.ux + dy * r.uy, right: dx * r.rx + dy * r.ry };
}

/** Control tower: centroid of the OSM footprint; long axis 030.9 true, 86.87 m tall. */
export const TOWER = { x: -727.2, y: 17.0, height: 86.87 } as const;
