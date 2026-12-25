/** Live KBOS METAR via AviationWeather.gov, plus manual weather and time overrides. */
export type PrecipType = 'none' | 'rain' | 'snow' | 'ice';
export interface CloudLayer { cover: number; baseFt: number }
export interface Weather {
  source: 'live' | 'override' | 'default';
  raw: string; observed: number | null;
  windDir: number; windKt: number; gustKt: number;
  /** Prevailing visibility, metres. METAR tops out at "10SM or more". */
  visM: number;
  /** Lowest broken/overcast (or vertical visibility) base, ft AGL. */
  ceilingFt: number | null;
  layers: CloudLayer[];
  precip: PrecipType; intensity: number; thunder: boolean;
  tempC: number; dewC: number; altimHpa: number;
}
export interface WeatherOverride {
  preset: WeatherPreset; visM?: number; ceilingFt?: number | null; windDir?: number; windKt?: number;
}
export type WeatherPreset = 'live' | 'clear' | 'scattered' | 'overcast' | 'fog' | 'rain' | 'snow';

const SM = 1609.344;
const COVER: Record<string, number> = { FEW: 0.2, SCT: 0.42, BKN: 0.72, OVC: 1, VV: 1 };

export const DEFAULT_WEATHER: Weather = {
  source: 'default', raw: '', observed: null, windDir: 220, windKt: 8, gustKt: 0, visM: 16093, ceilingFt: null,
  layers: [{ cover: 0.2, baseFt: 4500 }], precip: 'none', intensity: 0, thunder: false, tempC: 15, dewC: 7, altimHpa: 1013.25,
};

const fraction = (s: string) => { const [a, b] = s.split('/').map(Number); return b ? a / b : a; };

export function parseMetar(raw: string): Weather {
  const body = raw.split(/\sRMK\b/)[0];
  const w: Weather = { ...DEFAULT_WEATHER, source: 'live', raw, layers: [], windDir: 0, windKt: 0 };
  const wind = body.match(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/);
  if (wind) { w.windDir = wind[1] === 'VRB' ? 0 : +wind[1]; w.windKt = +wind[2]; w.gustKt = wind[3] ? +wind[3] : 0; }
  const vis = body.match(/(?:^|\s)([MP]?)(?:(\d+)\s)?(\d+\/\d+|\d+)SM\b/);
  if (vis) w.visM = ((vis[2] ? +vis[2] : 0) + fraction(vis[3])) * SM;
  for (const m of body.matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3})(?:CB|TCU)?\b/g)) {
    const baseFt = Math.max(+m[2] * 100, 50);
    w.layers.push({ cover: COVER[m[1]], baseFt });
    if (COVER[m[1]] > 0.6 && (w.ceilingFt === null || baseFt < w.ceilingFt)) w.ceilingFt = baseFt;
  }
  // Present-weather groups sit between visibility and sky condition.
  const wx = body.match(/(?:^|\s)([-+]|VC)?((?:MI|PR|BC|DR|BL|SH|TS|FZ)?(?:DZ|RA|SN|SG|IC|PL|GR|GS|UP)+|TS)(?=\s|$)/);
  if (wx && wx[1] !== 'VC') {
    const c = wx[2];
    w.precip = /SN|SG|IC/.test(c) ? 'snow' : /PL|GR|GS/.test(c) ? 'ice' : /RA|DZ|UP/.test(c) ? 'rain' : 'none';
    w.intensity = (wx[1] === '-' ? 0.3 : wx[1] === '+' ? 1 : 0.6) * (/^DZ/.test(c) ? 0.6 : 1);
    if (w.precip === 'none') w.intensity = 0;
  }
  w.thunder = /(?:^|\s)[-+]?TS/.test(body);
  const t = body.match(/\s(M?\d{2})\/(M?\d{2})?(?=\s|$)/);
  if (t) { const n = (s: string) => (s[0] === 'M' ? -+s.slice(1) : +s); w.tempC = n(t[1]); w.dewC = t[2] ? n(t[2]) : w.tempC - 5; }
  const a = body.match(/\bA(\d{4})\b/), q = body.match(/\bQ(\d{4})\b/);
  if (a) w.altimHpa = (+a[1] / 100) * 33.8639; else if (q) w.altimHpa = +q[1];
  return w;
}

const PRESETS: Record<Exclude<WeatherPreset, 'live'>, Partial<Weather>> = {
  clear: { visM: 16093, layers: [], ceilingFt: null, precip: 'none', intensity: 0, windDir: 320, windKt: 8, tempC: 18, dewC: 6 },
  scattered: { visM: 16093, layers: [{ cover: 0.42, baseFt: 4500 }], ceilingFt: null, precip: 'none', intensity: 0, windDir: 220, windKt: 10, tempC: 20, dewC: 11 },
  overcast: { visM: 11000, layers: [{ cover: 1, baseFt: 2200 }], ceilingFt: 2200, precip: 'none', intensity: 0, windDir: 50, windKt: 12, tempC: 10, dewC: 7 },
  fog: { visM: 700, layers: [{ cover: 1, baseFt: 300 }], ceilingFt: 300, precip: 'none', intensity: 0, windDir: 40, windKt: 4, tempC: 9, dewC: 9 },
  rain: { visM: 5000, layers: [{ cover: 0.7, baseFt: 900 }, { cover: 1, baseFt: 1800 }], ceilingFt: 900, precip: 'rain', intensity: 0.75, windDir: 60, windKt: 16, gustKt: 24, tempC: 11, dewC: 10 },
  snow: { visM: 2000, layers: [{ cover: 1, baseFt: 1100 }], ceilingFt: 1100, precip: 'snow', intensity: 0.7, windDir: 30, windKt: 14, gustKt: 22, tempC: -2, dewC: -3 },
};

export function applyOverride(live: Weather, o: WeatherOverride): Weather {
  const base: Weather = o.preset === 'live' ? { ...live } : { ...live, gustKt: 0, thunder: false, ...PRESETS[o.preset], source: 'override' };
  base.layers = base.layers.map((l) => ({ ...l }));
  if (o.visM !== undefined) { base.visM = o.visM; base.source = 'override'; }
  if (o.windDir !== undefined) { base.windDir = o.windDir; base.source = 'override'; }
  if (o.windKt !== undefined) { base.windKt = o.windKt; base.gustKt = 0; base.source = 'override'; }
  if (o.ceilingFt !== undefined) {
    base.source = 'override';
    base.layers = base.layers.filter((l) => l.cover < 0.6 && (o.ceilingFt === null || l.baseFt < o.ceilingFt!));
    if (o.ceilingFt !== null) base.layers.push({ cover: 1, baseFt: o.ceilingFt });
    base.ceilingFt = o.ceilingFt;
  }
  return base;
}

/** Polls every 5 minutes; keeps the last good observation when the service is unreachable. */
export class MetarService {
  current: Weather = DEFAULT_WEATHER;
  error: string | null = null;
  private timer = 0;
  constructor(private onChange: (w: Weather) => void) {}
  start(): void { void this.poll(); this.timer = window.setInterval(() => void this.poll(), 300_000); }
  stop(): void { clearInterval(this.timer); }
  async poll(): Promise<void> {
    try {
      const r = await fetch('/api/awc/metar?ids=KBOS&format=json');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const [ob] = (await r.json()) as { rawOb: string; obsTime: number; altim?: number; temp?: number; dewp?: number }[];
      if (!ob?.rawOb) throw new Error('no observation returned');
      const w = parseMetar(ob.rawOb);
      w.observed = ob.obsTime * 1000;
      if (typeof ob.altim === 'number') w.altimHpa = ob.altim;
      this.current = w; this.error = null;
      this.onChange(w);
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.onChange(this.current);
    }
  }
}
