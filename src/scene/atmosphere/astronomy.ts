import { DEG, KBOS_ORIGIN } from '../../geo/enu';

/** Low-precision solar and lunar positions (Meeus / Astronomical Almanac): ~0.01 deg sun, ~0.3 deg moon. */
export interface BodyPosition { azimuth: number; elevation: number }
const norm = (d: number) => ((d % 360) + 360) % 360;
const days = (ms: number) => ms / 86400000 + 2440587.5 - 2451545.0;

function horizontal(ra: number, dec: number, d: number, lat: number, lon: number): BodyPosition {
  const lst = norm(280.46061837 + 360.98564736629 * d + lon) * DEG;
  const h = lst - ra, la = lat * DEG;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h) * Math.cos(dec), Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.cos(h) * Math.sin(la));
  return { azimuth: norm(az / DEG), elevation: alt / DEG };
}
/** Atmospheric refraction, degrees, for an apparent-altitude correction near the horizon. */
const refraction = (e: number) => (e < -1 ? 0 : 1.02 / Math.tan((e + 10.3 / (e + 5.11)) * DEG) / 60);

export function sunPosition(ms: number, lat: number = KBOS_ORIGIN.lat, lon: number = KBOS_ORIGIN.lon): BodyPosition {
  const d = days(ms), g = norm(357.529 + 0.98560028 * d) * DEG, q = norm(280.459 + 0.98564736 * d);
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG, e = (23.439 - 3.6e-7 * d) * DEG;
  const p = horizontal(Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), Math.asin(Math.sin(e) * Math.sin(l)), d, lat, lon);
  return { azimuth: p.azimuth, elevation: p.elevation + refraction(p.elevation) };
}

export function moonPosition(ms: number, lat: number = KBOS_ORIGIN.lat, lon: number = KBOS_ORIGIN.lon): BodyPosition & { illumination: number } {
  const d = days(ms), T = d / 36525;
  const s = (a: number, b: number) => Math.sin(norm(a + b * T) * DEG), c = (a: number, b: number) => Math.cos(norm(a + b * T) * DEG);
  const lam = 218.32 + 481267.881 * T + 6.29 * s(135, 477198.87) - 1.27 * s(259.3, -413335.36) + 0.66 * s(235.7, 890534.22) + 0.21 * s(269.9, 954397.74) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.5, 966404.03);
  const beta = (5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89) - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21)) * DEG;
  const par = (0.9508 + 0.0518 * c(135, 477198.87) + 0.0095 * c(259.3, -413335.36) + 0.0078 * c(235.7, 890534.22) + 0.0028 * c(269.9, 954397.74));
  const l = lam * DEG, e = 23.439 * DEG;
  const x = Math.cos(beta) * Math.cos(l), y = Math.cos(e) * Math.cos(beta) * Math.sin(l) - Math.sin(e) * Math.sin(beta), z = Math.sin(e) * Math.cos(beta) * Math.sin(l) + Math.cos(e) * Math.sin(beta);
  const p = horizontal(Math.atan2(y, x), Math.asin(z), d, lat, lon);
  const g = norm(357.529 + 0.98560028 * d) * DEG, sunLon = norm(280.459 + 0.98564736 * d) + 1.915 * Math.sin(g);
  const elong = Math.acos(Math.cos(beta) * Math.cos((lam - sunLon) * DEG));
  return { azimuth: p.azimuth, elevation: p.elevation - par * Math.cos(p.elevation * DEG), illumination: (1 - Math.cos(elong)) / 2 };
}

/** Horizontal coordinates -> scene direction (x east, y up, z south). */
export const bodyDirection = (b: BodyPosition): [number, number, number] => {
  const e = b.elevation * DEG, a = b.azimuth * DEG;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)];
};
