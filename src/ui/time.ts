const ZONE = 'America/New_York';
const parts = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Hours since local midnight in Boston. */
export function bostonHours(ms: number): number {
  const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, +x.value])); return p.hour + p.minute / 60 + p.second / 3600;
}
export const formatHours = (h: number) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** Real time, or today's date at a chosen Boston time of day. */
export class SceneClock {
  override: number | null = null;
  now(): number { const t = Date.now(); return this.override === null ? t : t + (this.override - bostonHours(t)) * 3600_000; }
}
