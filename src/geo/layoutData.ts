/** Shapes baked by tools/build_airport_data.py. Flat number arrays are [x0, y0, x1, y1, ...] ENU metres. */
export type Rings = number[][];
export interface Stand { ref: string; x: number; y: number; hdg: number; gate: boolean; len: number; line: number[] }
export interface Layout {
  attribution: string;
  land: Rings[]; asphalt: Rings[]; apron: Rings[];
  taxi: { ref: string; kind: 'taxiway' | 'taxilane'; pts: number[] }[];
  taxiEdge: number[][]; taxiLights: number[];
  holds: { x: number; y: number; hdg: number; ils: boolean }[];
  stands: Stand[]; bridges: { ref: string; pts: number[] }[];
  windsocks: number[]; papi: number[];
  buildings: { id: number; name: string; kind: string; h: number; poly: Rings[] }[];
  zone: number[];
}
export interface CityData { boxes: number[]; skyline: { h: number; p: number[] }[] }

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}
export const loadLayout = () => json<Layout>('/data/kbos.json');
export const loadCity = () => json<CityData>('/data/city.json');

export function pointInRings(x: number, y: number, rings: Rings): boolean {
  let c = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const yi = r[i + 1], yj = r[j + 1];
      if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) c = !c;
    }
  }
  return c;
}
