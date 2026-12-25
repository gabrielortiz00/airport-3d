import { KBOS_ORIGIN } from '../geo/enu';
import type { AircraftState, FeedStatus } from './types';

/** readsb/tar1090 JSON as served by adsb.lol and adsb.fi. */
interface Raw {
  hex: string; flight?: string; r?: string; t?: string; category?: string;
  lat?: number; lon?: number; alt_baro?: number | 'ground'; alt_geom?: number;
  gs?: number; track?: number; true_heading?: number; baro_rate?: number; geom_rate?: number;
  squawk?: string; seen_pos?: number;
}
export const RADIUS_NM = 15;
const { lat, lon } = KBOS_ORIGIN;
// airplanes.live now requires an API key, so the two open feeds are used instead.
const PROVIDERS = [
  { name: 'adsb.lol', url: `/api/adsblol/v2/point/${lat}/${lon}/${RADIUS_NM}` },
  { name: 'adsb.fi', url: `/api/adsbfi/api/v3/lat/${lat}/lon/${lon}/dist/${RADIUS_NM}` },
];
const POLL_MS = 4000;

/** Pressure altitude (1013.25 hPa) -> MSL with the local altimeter setting, ~27.3 ft per hPa. */
export const correctAltitude = (pressureAltFt: number, altimHpa: number) => pressureAltFt + (altimHpa - 1013.25) * 27.3;

export function parseAircraft(raw: Raw, receivedAt: number, altimHpa: number): AircraftState | null {
  if (raw.lat === undefined || raw.lon === undefined) return null;
  if (raw.category?.startsWith('C')) return null;                 // surface vehicles and obstacles
  const onGround = raw.alt_baro === 'ground';
  const alt = typeof raw.alt_baro === 'number' ? correctAltitude(raw.alt_baro, altimHpa)
    : raw.alt_geom !== undefined ? raw.alt_geom + 92 : 0;          // geoid is ~28 m below the ellipsoid here
  return {
    id: raw.hex, callsign: raw.flight?.trim() ?? '', reg: raw.r ?? '', type: raw.t ?? '', category: raw.category ?? '',
    lat: raw.lat, lon: raw.lon, altFt: onGround ? 0 : alt, onGround, gsKt: raw.gs ?? 0,
    track: raw.track ?? null, heading: raw.true_heading ?? raw.track ?? null,
    vsFpm: onGround ? 0 : raw.baro_rate ?? raw.geom_rate ?? 0, squawk: raw.squawk ?? '',
    t: receivedAt - (raw.seen_pos ?? 0) * 1000, source: 'live', exact: false,
  };
}

export class AdsbFeed {
  altimHpa = 1013.25;
  private running = false; private timer = 0; private provider = 0; private failures = 0;
  constructor(private onData: (a: AircraftState[]) => void, private onStatus: (s: FeedStatus) => void) {}

  start(): void { if (!this.running) { this.running = true; this.failures = 0; void this.poll(); } }
  stop(): void { this.running = false; clearTimeout(this.timer); }

  private async poll(): Promise<void> {
    const p = PROVIDERS[this.provider];
    try {
      const r = await fetch(p.url, { signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as { ac?: Raw[]; aircraft?: Raw[] };
      const list = d.ac ?? d.aircraft;
      if (!list) throw new Error('unexpected response');
      if (!this.running) return;
      const now = Date.now();
      const states = list.map((a) => parseAircraft(a, now, this.altimHpa)).filter((a): a is AircraftState => a !== null);
      this.failures = 0;
      this.onData(states);
      this.onStatus({ ok: true, provider: p.name, message: '', count: states.length, at: now });
    } catch (e) {
      if (!this.running) return;
      this.failures++;
      this.onStatus({ ok: false, provider: p.name, message: e instanceof Error ? e.message : String(e), count: 0, at: Date.now() });
      this.provider = (this.provider + 1) % PROVIDERS.length;
    }
    if (!this.running) return;
    // Back off when failing, and slow right down in a hidden tab.
    const wait = document.hidden ? 20_000 : POLL_MS * Math.min(6, 1 + this.failures * 0.75);
    this.timer = window.setTimeout(() => void this.poll(), wait);
  }
}
