export interface AircraftState {
  id: string; callsign: string; reg: string; type: string; category: string;
  lat: number; lon: number;
  /** MSL feet, already corrected for the local altimeter setting. */
  altFt: number;
  onGround: boolean;
  gsKt: number;
  /** Deg true. `heading` is null when neither heading nor track is reported. */
  track: number | null; heading: number | null;
  vsFpm: number; squawk: string;
  /** Epoch ms at which the position was valid. */
  t: number;
  source: 'live' | 'demo';
  /** Demo states are exact every frame; live ones are dead-reckoned between polls. */
  exact: boolean;
  phase?: string;
}
export interface FeedStatus { ok: boolean; provider: string; message: string; count: number; at: number }
