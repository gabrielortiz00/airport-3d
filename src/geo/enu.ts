/**
 * WGS84 <-> local East-North-Up metres, centred on the KBOS reference point.
 *
 * Horizontal position goes through ECEF, so it is exact. The vertical axis is height above
 * the (flat) airfield rather than the true tangent-plane z: the tangent plane departs from
 * the ground by ~60 m at 15 nm, which would sink distant aircraft and tilt glidepaths.
 */
export const KBOS_ORIGIN = { lat: 42.3656, lon: -71.0096 } as const;
/** Mean of the FAA runway-end elevations; the model's airfield plane (scene y = 0). */
export const FIELD_ELEV_FT = 16.2;
/** Harbour surface relative to the airfield plane. */
export const WATER_LEVEL = -4.6;
export const FT = 0.3048;
export const KT = 0.514444;
export const NM = 1852;
export const DEG = Math.PI / 180;

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);

type V3 = [number, number, number];

function ecef(latDeg: number, lonDeg: number): V3 {
  const la = latDeg * DEG, lo = lonDeg * DEG;
  const n = A / Math.sqrt(1 - E2 * Math.sin(la) ** 2);
  return [n * Math.cos(la) * Math.cos(lo), n * Math.cos(la) * Math.sin(lo), n * (1 - E2) * Math.sin(la)];
}

const O = ecef(KBOS_ORIGIN.lat, KBOS_ORIGIN.lon);
const SL = Math.sin(KBOS_ORIGIN.lat * DEG), CL = Math.cos(KBOS_ORIGIN.lat * DEG);
const SO = Math.sin(KBOS_ORIGIN.lon * DEG), CO = Math.cos(KBOS_ORIGIN.lon * DEG);

export interface Enu { x: number; y: number; z: number }

/** x = east, y = north, z = height above the airfield, all in metres. altFt is MSL. */
export function wgs84ToEnu(lat: number, lon: number, altFt: number = FIELD_ELEV_FT): Enu {
  const p = ecef(lat, lon);
  const dx = p[0] - O[0], dy = p[1] - O[1], dz = p[2] - O[2];
  return {
    x: -SO * dx + CO * dy,
    y: -SL * CO * dx - SL * SO * dy + CL * dz,
    z: (altFt - FIELD_ELEV_FT) * FT,
  };
}

const N0 = A / Math.sqrt(1 - E2 * SL * SL);
const M0 = (A * (1 - E2)) / (1 - E2 * SL * SL) ** 1.5;

export function enuToWgs84(x: number, y: number, z = 0): { lat: number; lon: number; altFt: number } {
  // Newton iteration on the forward transform; two steps reach sub-millimetre at 30 km.
  let lat = KBOS_ORIGIN.lat + y / M0 / DEG;
  let lon = KBOS_ORIGIN.lon + x / (N0 * CL) / DEG;
  for (let i = 0; i < 3; i++) {
    const e = wgs84ToEnu(lat, lon);
    lat += (y - e.y) / M0 / DEG;
    lon += (x - e.x) / (N0 * Math.cos(lat * DEG)) / DEG;
  }
  return { lat, lon, altFt: z / FT + FIELD_ELEV_FT };
}

/** ENU -> Three.js scene axes (x east, y up, z south). */
export const enuToScene = (x: number, y: number, z = 0): V3 => [x, z, -y];

/** Compass heading (deg true) -> Three.js rotation.y for a model whose nose is -Z. */
export const headingToYaw = (deg: number): number => -deg * DEG;

/** Signed smallest difference a - b in degrees, in (-180, 180]. */
export function angleDiff(a: number, b: number): number {
  const d = (((a - b) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}
