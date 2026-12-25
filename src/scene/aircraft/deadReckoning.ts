import { angleDiff, DEG, FT, KT, wgs84ToEnu } from '../../geo/enu';
import type { AircraftState } from '../../data/types';

export interface Pose { x: number; y: number; z: number; track: number; gsKt: number; vsFpm: number; turnRate: number }

/**
 * Turns 3-5 s ADS-B reports into continuous motion.
 *
 * Between reports the aircraft flies a constant-turn-rate, constant-speed arc from the last
 * report. When a new report disagrees with where we drew it, the difference becomes an
 * offset that decays smoothly, so corrections never appear as jumps.
 */
export class DeadReckoner {
  private x = 0; private y = 0; private z = 0; private t = 0;
  private gs = 0; private track = 0; private turn = 0; private vs = 0;
  private ex = 0; private ey = 0; private ez = 0; private et = 0; private eAt = 0;
  private has = false;
  onGround = false;
  /** Blend time constant for corrections, s. */
  static readonly TAU = 1.3;
  /** Beyond this age a report no longer justifies extrapolating at full speed. */
  static readonly MAX_AGE = 14;

  push(s: AircraftState, now: number): void {
    const e = wgs84ToEnu(s.lat, s.lon, s.altFt);
    if (s.onGround) e.z = 0;
    if (this.has && s.t <= this.t + 50) { this.onGround = s.onGround; return; }  // same position re-served
    const shown = this.has ? this.sample(now) : null;
    const dt = (s.t - this.t) / 1000;
    let track = s.track;
    if (track === null) {
      const d = this.has ? Math.hypot(e.x - this.x, e.y - this.y) : 0;
      track = d > 4 ? (Math.atan2(e.x - this.x, e.y - this.y) / DEG + 360) % 360 : this.has ? this.track : s.heading ?? 0;
    }
    if (this.has && dt > 0.5 && dt < 15 && s.gsKt > 5) {
      const lim = s.onGround ? 12 : 4;
      const raw = Math.max(-lim, Math.min(lim, angleDiff(track, this.track) / dt));
      this.turn += (raw - this.turn) * 0.65;
    } else this.turn = 0;
    this.x = e.x; this.y = e.y; this.z = Math.max(0, e.z); this.t = s.t;
    this.gs = s.onGround && s.gsKt < 1.5 ? 0 : s.gsKt; this.track = track; this.vs = s.onGround ? 0 : s.vsFpm; this.onGround = s.onGround;
    this.ex = this.ey = this.ez = this.et = 0; this.eAt = now;
    if (shown) {
      const p = this.sample(now);
      const dx = shown.x - p.x, dy = shown.y - p.y;
      if (Math.hypot(dx, dy) < 900) { this.ex = dx; this.ey = dy; this.ez = shown.z - p.z; this.et = angleDiff(shown.track, p.track); }
    }
    this.has = true;
  }

  sample(now: number): Pose {
    const age = Math.max(0, (now - this.t) / 1000), M = DeadReckoner.MAX_AGE;
    const T = age < M ? age : M + 3 * (1 - Math.exp(-(age - M) / 3));     // coast to a stop when the feed goes quiet
    const v = this.gs * KT, w = this.turn * DEG;
    const Tw = Math.min(T, 8);                                          // do not keep circling on a stale turn
    const h0 = this.track * DEG, h1 = h0 + w * Tw;
    let dx: number, dy: number;
    if (Math.abs(w) < 1e-4) { dx = Math.sin(h0) * v * Tw; dy = Math.cos(h0) * v * Tw; }
    else { dx = (v / w) * (Math.cos(h0) - Math.cos(h1)); dy = (v / w) * (Math.sin(h1) - Math.sin(h0)); }
    dx += Math.sin(h1) * v * (T - Tw); dy += Math.cos(h1) * v * (T - Tw);
    const k = Math.exp(-Math.max(0, now - this.eAt) / 1000 / DeadReckoner.TAU);
    return {
      x: this.x + dx + this.ex * k, y: this.y + dy + this.ey * k,
      z: Math.max(0, this.z + (this.vs * FT / 60) * Math.min(T, 8) + this.ez * k),
      track: (h1 / DEG + this.et * k + 720) % 360, gsKt: this.gs, vsFpm: this.vs, turnRate: T > 8 ? 0 : this.turn,
    };
  }
}
