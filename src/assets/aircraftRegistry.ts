/** ICAO type designators -> GLB models, and callsign prefixes -> airlines and liveries. */
export type ModelId = 'a220' | 'a320' | 'a321' | 'b738' | 'b752' | 'e175' | 'crj9' | 'b789' | 'a333' | 'b77w' | 'bizjet' | 'c172';

export interface ModelSpec {
  id: ModelId; length: number; span: number; depth: number;
  /** Origin (main gear) to nose, and to nose wheel, metres. */
  nose: number; wheelbase: number;
  cabin: { from: number; to: number; pitch: number; doors: number[]; upperOnly?: boolean } | null;
}
// Keep in step with S in blender/aircraft.py.
export const MODELS: Record<ModelId, ModelSpec> = {
  a220: { id: 'a220', length: 38.7, span: 35.1, depth: 3.7, nose: 18.7, wheelbase: 14.5, cabin: { from: 5.2, to: 31.2, pitch: 0.81, doors: [4.3, 32.2] } },
  a320: { id: 'a320', length: 37.57, span: 35.8, depth: 4.14, nose: 18.15, wheelbase: 12.64, cabin: { from: 6.3, to: 29.6, pitch: 0.533, doors: [5.0, 30.8] } },
  a321: { id: 'a321', length: 44.51, span: 35.8, depth: 4.14, nose: 21.7, wheelbase: 16.9, cabin: { from: 6.3, to: 36.4, pitch: 0.533, doors: [5.0, 14.6, 25.4, 37.6] } },
  b738: { id: 'b738', length: 39.47, span: 35.79, depth: 4.01, nose: 18.8, wheelbase: 14.3, cabin: { from: 5.9, to: 31.6, pitch: 0.508, doors: [4.6, 32.8] } },
  b752: { id: 'b752', length: 47.32, span: 38.05, depth: 4.01, nose: 22.6, wheelbase: 18.1, cabin: { from: 6.2, to: 39.0, pitch: 0.508, doors: [4.9, 13.5, 40.0] } },
  e175: { id: 'e175', length: 31.68, span: 28.65, depth: 3.35, nose: 14.7, wheelbase: 10.9, cabin: { from: 5.3, to: 24.5, pitch: 0.79, doors: [4.2, 25.6] } },
  crj9: { id: 'crj9', length: 36.4, span: 24.85, depth: 2.69, nose: 20.4, wheelbase: 17.25, cabin: { from: 6.2, to: 27.2, pitch: 0.787, doors: [4.6] } },
  b789: { id: 'b789', length: 62.81, span: 60.12, depth: 5.94, nose: 30.5, wheelbase: 23.8, cabin: { from: 8.2, to: 51.2, pitch: 0.61, doors: [6.8, 18.2, 38.4, 52.6] } },
  a333: { id: 'a333', length: 63.67, span: 60.3, depth: 5.64, nose: 31.5, wheelbase: 25.2, cabin: { from: 8.0, to: 52.4, pitch: 0.533, doors: [6.6, 18.4, 39.8, 53.6] } },
  b77w: { id: 'b77w', length: 73.86, span: 64.8, depth: 6.2, nose: 36.9, wheelbase: 29.9, cabin: { from: 8.8, to: 61.5, pitch: 0.533, doors: [7.2, 18.0, 30.5, 46.0, 62.6] } },
  bizjet: { id: 'bizjet', length: 29.4, span: 28.5, depth: 2.4, nose: 16.7, wheelbase: 13.7, cabin: { from: 6.4, to: 15.8, pitch: 1.35, doors: [4.4] } },
  c172: { id: 'c172', length: 8.28, span: 11, depth: 1.5, nose: 2.95, wheelbase: 1.65, cabin: null },
};

export interface TypeInfo { model: ModelId; name: string; scale: number }
const T = (model: ModelId, name: string, length?: number): TypeInfo => ({ model, name, scale: length ? length / MODELS[model].length : 1 });

/** Types without their own GLB borrow the nearest one, uniformly scaled to true length. */
export const TYPES: Record<string, TypeInfo> = {
  BCS1: T('a220', 'Airbus A220-100', 35), BCS3: T('a220', 'Airbus A220-300'), A220: T('a220', 'Airbus A220'),
  A319: T('a320', 'Airbus A319', 33.84), A19N: T('a320', 'Airbus A319neo', 33.84), A320: T('a320', 'Airbus A320'), A20N: T('a320', 'Airbus A320neo'),
  A321: T('a321', 'Airbus A321'), A21N: T('a321', 'Airbus A321neo'),
  B737: T('b738', 'Boeing 737-700', 33.6), B738: T('b738', 'Boeing 737-800'), B739: T('b738', 'Boeing 737-900', 42.1), B38M: T('b738', 'Boeing 737 MAX 8'), B39M: T('b738', 'Boeing 737 MAX 9', 42.2), B37M: T('b738', 'Boeing 737 MAX 7', 35.6),
  B752: T('b752', 'Boeing 757-200'), B753: T('b752', 'Boeing 757-300', 54.4), B762: T('a333', 'Boeing 767-200', 48.5), B763: T('a333', 'Boeing 767-300', 54.9), B764: T('a333', 'Boeing 767-400', 61.4),
  E170: T('e175', 'Embraer 170', 29.9), E75L: T('e175', 'Embraer 175'), E75S: T('e175', 'Embraer 175'), E175: T('e175', 'Embraer 175'), E190: T('e175', 'Embraer 190', 36.24), E195: T('e175', 'Embraer 195', 38.67), E290: T('e175', 'Embraer E190-E2', 36.24), E295: T('e175', 'Embraer E195-E2', 41.5),
  CRJ2: T('crj9', 'Bombardier CRJ200', 26.8), CRJ7: T('crj9', 'Bombardier CRJ700', 32.5), CRJ9: T('crj9', 'Bombardier CRJ900'), CRJX: T('crj9', 'Bombardier CRJ1000', 39.1), E145: T('crj9', 'Embraer ERJ-145', 29.9),
  B788: T('b789', 'Boeing 787-8', 56.7), B789: T('b789', 'Boeing 787-9'), B78X: T('b789', 'Boeing 787-10', 68.3), A359: T('b789', 'Airbus A350-900', 66.8), A35K: T('b77w', 'Airbus A350-1000', 73.8),
  A332: T('a333', 'Airbus A330-200', 58.8), A333: T('a333', 'Airbus A330-300'), A338: T('a333', 'Airbus A330-800', 58.8), A339: T('a333', 'Airbus A330-900'),
  B772: T('b77w', 'Boeing 777-200', 63.7), B77L: T('b77w', 'Boeing 777-200LR', 63.7), B77W: T('b77w', 'Boeing 777-300ER'), B744: T('b77w', 'Boeing 747-400', 70.7), B748: T('b77w', 'Boeing 747-8', 76.3), A346: T('b77w', 'Airbus A340-600', 75.4), A388: T('b77w', 'Airbus A380-800', 72.7), MD11: T('a333', 'McDonnell Douglas MD-11', 61.2),
  C172: T('c172', 'Cessna 172'), C152: T('c172', 'Cessna 152', 7.3), C182: T('c172', 'Cessna 182', 8.84), C206: T('c172', 'Cessna 206', 8.6), C208: T('c172', 'Cessna Caravan', 12.7), P28A: T('c172', 'Piper Cherokee', 7.2), SR22: T('c172', 'Cirrus SR22', 7.92), SR20: T('c172', 'Cirrus SR20', 7.92), PC12: T('c172', 'Pilatus PC-12', 14.4), C402: T('c172', 'Cessna 402', 11.1), P212: T('c172', 'Tecnam P2012', 11.8), DA40: T('c172', 'Diamond DA40', 8.1),
  GLF4: T('bizjet', 'Gulfstream IV', 26.9), GLF5: T('bizjet', 'Gulfstream V'), GLF6: T('bizjet', 'Gulfstream G650', 30.4), GLEX: T('bizjet', 'Bombardier Global Express', 30.3), GL5T: T('bizjet', 'Bombardier Global 5000', 29.5), CL30: T('bizjet', 'Challenger 300', 20.9), CL35: T('bizjet', 'Challenger 350', 20.9), CL60: T('bizjet', 'Challenger 600', 20.9),
  C25A: T('bizjet', 'Citation CJ2', 14.5), C25B: T('bizjet', 'Citation CJ3', 15.6), C56X: T('bizjet', 'Citation Excel', 16), C680: T('bizjet', 'Citation Sovereign', 19.4), C68A: T('bizjet', 'Citation Latitude', 19), C700: T('bizjet', 'Citation Longitude', 22.3), C750: T('bizjet', 'Citation X', 22), E55P: T('bizjet', 'Phenom 300', 15.6), E50P: T('bizjet', 'Phenom 100', 12.8), E545: T('bizjet', 'Praetor 500', 19.7), E550: T('bizjet', 'Praetor 600', 20.7), F2TH: T('bizjet', 'Falcon 2000', 20.2), F900: T('bizjet', 'Falcon 900', 20.2), H25B: T('bizjet', 'Hawker 800', 15.6), LJ45: T('bizjet', 'Learjet 45', 17.7), GALX: T('bizjet', 'Gulfstream G200', 19), G280: T('bizjet', 'Gulfstream G280', 20.3),
};

export function lookupType(icao: string, category = ''): TypeInfo & { known: boolean } {
  const t = TYPES[icao.toUpperCase()];
  if (t) return { ...t, known: true };
  // ADS-B emitter category: A1 light, A2 small, A3 large, A4/A5 heavy, A7 rotorcraft.
  const model: ModelId = category === 'A1' || category === 'A7' ? 'c172' : category === 'A2' ? 'bizjet' : category === 'A5' ? 'b77w' : category === 'A4' ? 'b752' : /^(C1|C2|P2|PA|BE|SR|DA)/.test(icao) ? 'c172' : 'a320';
  return { model, name: icao || 'Unknown type', scale: 1, known: false };
}

/** Colour scheme only; wordmarks are plain type and no airline logo artwork is reproduced. */
export interface Livery {
  key: string; body: string; belly?: string; title?: string; titleColor?: string; titleFont?: string; titleScale?: number;
  fin: { style: 'solid' | 'stripes' | 'split' | 'bands' | 'grid' | 'fade'; colors: string[] };
  /** Fraction of the fuselage, from the tail, painted in the fin colour. */
  tailWrap?: number;
  engine?: string; winglet?: string; cheat?: { color: string; y: number; h: number }[];
}
export interface Airline { name: string; livery: Livery }
const A = (name: string, key: string, l: Omit<Livery, 'key'>): Airline => ({ name, livery: { key, ...l } });

const DELTA = A('Delta Air Lines', 'delta', { body: '#f4f5f6', belly: '#0b2447', title: 'DELTA', titleColor: '#0b2447', titleScale: 1.15, fin: { style: 'split', colors: ['#0b2447', '#c01933', '#8e1228'] }, engine: '#0b2447', winglet: '#0b2447' });
const AMERICAN = A('American Airlines', 'american', { body: '#d3d8dc', title: 'American', titleColor: '#3f4b57', titleScale: 1.2, fin: { style: 'stripes', colors: ['#c3142d', '#eef1f3', '#14467c'] }, engine: '#c9cfd4', winglet: '#c9cfd4' });
const UNITED = A('United Airlines', 'united', { body: '#f5f6f7', belly: '#8b949c', title: 'UNITED', titleColor: '#0b2f7a', titleScale: 1.25, fin: { style: 'fade', colors: ['#0a2d78', '#1b64c0'] }, engine: '#0b3a94', winglet: '#0b3a94', cheat: [{ color: '#0b3a94', y: -0.2, h: 0.03 }] });
const JETBLUE = A('JetBlue', 'jetblue', { body: '#f6f7f8', belly: '#0a2f6b', title: 'jetBlue', titleColor: '#0a2f6b', titleScale: 1.35, fin: { style: 'grid', colors: ['#0a2f6b', '#1f63b5', '#5fa4df'] }, engine: '#0a2f6b', winglet: '#0a2f6b' });

export const AIRLINES: Record<string, Airline> = {
  JBU: JETBLUE, DAL: DELTA, AAL: AMERICAN, UAL: UNITED,
  SWA: A('Southwest Airlines', 'southwest', { body: '#2345a8', belly: '#c5252c', title: 'Southwest', titleColor: '#f5f6f7', titleScale: 1.2, fin: { style: 'bands', colors: ['#2345a8', '#f3b52a', '#c5252c'] }, engine: '#2345a8', winglet: '#f3b52a' }),
  ASA: A('Alaska Airlines', 'alaska', { body: '#f4f6f7', title: 'Alaska', titleColor: '#0c2d4e', titleScale: 1.35, fin: { style: 'fade', colors: ['#0c2d4e', '#2f8f8a'] }, engine: '#0c2d4e', winglet: '#7cbf42' }),
  NKS: A('Spirit Airlines', 'spirit', { body: '#f4dd1d', title: 'spirit', titleColor: '#161616', titleScale: 1.8, fin: { style: 'solid', colors: ['#f4dd1d'] }, engine: '#f4dd1d', winglet: '#161616' }),
  FFT: A('Frontier', 'frontier', { body: '#f3f5f4', title: 'FRONTIER', titleColor: '#0b6a3c', titleScale: 1.4, fin: { style: 'fade', colors: ['#0b6a3c', '#69a87f'] }, tailWrap: 0.2, engine: '#f3f5f4', winglet: '#0b6a3c' }),
  RPA: A('Republic Airways', 'republic', { body: '#d9dde1', title: 'Republic', titleColor: '#2c3e55', fin: { style: 'stripes', colors: ['#c3142d', '#eef1f3', '#14467c'] }, engine: '#d0d5da' }),
  EDV: { name: 'Endeavor Air (Delta Connection)', livery: DELTA.livery }, SKW: { name: 'SkyWest', livery: UNITED.livery },
  JIA: { name: 'PSA (American Eagle)', livery: AMERICAN.livery }, ENY: { name: 'Envoy (American Eagle)', livery: AMERICAN.livery }, PDT: { name: 'Piedmont (American Eagle)', livery: AMERICAN.livery },
  ACA: A('Air Canada', 'aircanada', { body: '#f5f5f5', belly: '#17181a', title: 'AIR CANADA', titleColor: '#17181a', fin: { style: 'solid', colors: ['#17181a', '#d02a30'] }, engine: '#17181a', winglet: '#17181a' }),
  JZA: A('Jazz (Air Canada Express)', 'aircanada', { body: '#f5f5f5', belly: '#17181a', title: 'AIR CANADA', titleColor: '#17181a', fin: { style: 'solid', colors: ['#17181a', '#d02a30'] }, engine: '#17181a' }),
  POE: A('Porter Airlines', 'porter', { body: '#f3f4f5', title: 'porter', titleColor: '#0e2a4d', titleScale: 1.3, fin: { style: 'solid', colors: ['#0e2a4d'] }, engine: '#0e2a4d' }),
  WJA: A('WestJet', 'westjet', { body: '#f5f6f6', title: 'WESTJET', titleColor: '#0f4b66', fin: { style: 'fade', colors: ['#0f4b66', '#3aa79a'] } }),
  BAW: A('British Airways', 'british', { body: '#f4f5f6', belly: '#13264d', title: 'BRITISH AIRWAYS', titleColor: '#13264d', titleFont: 'Georgia, serif', titleScale: 0.8, fin: { style: 'bands', colors: ['#13264d', '#f2f3f4', '#c8283a'] }, engine: '#13264d', winglet: '#13264d' }),
  VIR: A('Virgin Atlantic', 'virgin', { body: '#dfe1e4', title: 'virgin atlantic', titleColor: '#54307a', titleScale: 1.1, fin: { style: 'solid', colors: ['#c8102e'] }, engine: '#c8102e', winglet: '#c8102e' }),
  DLH: A('Lufthansa', 'lufthansa', { body: '#f5f6f7', title: 'Lufthansa', titleColor: '#0a1d3d', titleScale: 0.95, fin: { style: 'solid', colors: ['#0a1d3d'] }, tailWrap: 0.13, engine: '#f0f1f2', winglet: '#f0f1f2' }),
  AFR: A('Air France', 'airfrance', { body: '#f6f7f8', title: 'AIRFRANCE', titleColor: '#14265c', titleScale: 1.15, fin: { style: 'stripes', colors: ['#14265c', '#f6f7f8', '#d3202f'] }, winglet: '#f6f7f8' }),
  KLM: A('KLM', 'klm', { body: '#58b4e5', belly: '#d7dce0', title: 'KLM', titleColor: '#f6f7f8', titleScale: 1.3, fin: { style: 'solid', colors: ['#f4f6f7', '#58b4e5'] }, engine: '#58b4e5', cheat: [{ color: '#0c3a78', y: -0.16, h: 0.05 }] }),
  EIN: A('Aer Lingus', 'aerlingus', { body: '#f4f6f5', title: 'Aer Lingus', titleColor: '#0b5e5a', titleScale: 1.1, fin: { style: 'solid', colors: ['#0b6f6a', '#7fc241'] }, tailWrap: 0.1, engine: '#f4f6f5', winglet: '#0b6f6a' }),
  ICE: A('Icelandair', 'icelandair', { body: '#f5f6f7', title: 'ICELANDAIR', titleColor: '#0d2350', fin: { style: 'solid', colors: ['#0d2350', '#f0b323'] }, tailWrap: 0.1, engine: '#0d2350' }),
  UAE: A('Emirates', 'emirates', { body: '#f6f6f4', title: 'Emirates', titleColor: '#b18a3c', titleFont: 'Georgia, serif', titleScale: 1.7, fin: { style: 'stripes', colors: ['#c0202c', '#1d7a46', '#17181a'] }, engine: '#f6f6f4' }),
  QTR: A('Qatar Airways', 'qatar', { body: '#e0e2e4', title: 'QATAR', titleColor: '#5c0f34', titleScale: 1.7, fin: { style: 'solid', colors: ['#5c0f34'] }, tailWrap: 0.1, engine: '#e0e2e4' }),
  THY: A('Turkish Airlines', 'turkish', { body: '#f5f5f5', title: 'TURKISH AIRLINES', titleColor: '#1b2a4a', fin: { style: 'solid', colors: ['#c4161c'] }, tailWrap: 0.08, engine: '#f5f5f5' }),
  SWR: A('SWISS', 'swiss', { body: '#f6f6f6', title: 'SWISS', titleColor: '#1c1c1c', titleScale: 1.4, fin: { style: 'solid', colors: ['#d8232a'] }, tailWrap: 0.05, engine: '#f6f6f6' }),
  IBE: A('Iberia', 'iberia', { body: '#f4f4f4', title: 'IBERIA', titleColor: '#b5121b', titleScale: 1.3, fin: { style: 'split', colors: ['#c8161d', '#f0b323', '#9c1016'] }, engine: '#f4f4f4' }),
  TAP: A('TAP Air Portugal', 'tap', { body: '#f5f5f5', title: 'TAP AIR PORTUGAL', titleColor: '#1e6a3f', fin: { style: 'split', colors: ['#1e6a3f', '#cc2229', '#e23b2e'] }, engine: '#f5f5f5' }),
  SAS: A('SAS', 'sas', { body: '#ececea', title: 'SAS', titleColor: '#1c2b6b', titleScale: 1.6, fin: { style: 'solid', colors: ['#1c2b6b'] }, tailWrap: 0.08, engine: '#1c2b6b' }),
  JAL: A('Japan Airlines', 'jal', { body: '#f7f7f7', title: 'JAPAN AIRLINES', titleColor: '#1a1a1a', fin: { style: 'solid', colors: ['#f7f7f7', '#c4161c'] }, engine: '#f7f7f7' }),
  CPA: A('Cathay Pacific', 'cathay', { body: '#eef0ef', title: 'CATHAY PACIFIC', titleColor: '#0d5c56', fin: { style: 'solid', colors: ['#0d5c56'] }, engine: '#eef0ef' }),
  KAL: A('Korean Air', 'korean', { body: '#8cc4de', belly: '#d6dadd', title: 'KOREAN', titleColor: '#12305e', titleScale: 1.5, fin: { style: 'solid', colors: ['#8cc4de', '#12305e'] }, engine: '#d6dadd' }),
  FDX: A('FedEx Express', 'fedex', { body: '#f4f4f5', title: 'FedEx', titleColor: '#4b2683', titleScale: 1.9, fin: { style: 'solid', colors: ['#4b2683'] }, tailWrap: 0.14, engine: '#f4f4f5' }),
  UPS: A('UPS Airlines', 'ups', { body: '#f4f3f0', belly: '#3d2617', title: 'UPS', titleColor: '#3d2617', titleScale: 1.8, fin: { style: 'solid', colors: ['#3d2617', '#f0b323'] }, tailWrap: 0.14, engine: '#f4f3f0' }),
  KAP: A('Cape Air', 'capeair', { body: '#f5f6f7', title: 'CAPE AIR', titleColor: '#17468c', fin: { style: 'split', colors: ['#17468c', '#e8b51f', '#17468c'] }, cheat: [{ color: '#17468c', y: -0.1, h: 0.06 }] }),
  EJA: A('NetJets', 'netjets', { body: '#f2f3f4', belly: '#aeb4ba', fin: { style: 'solid', colors: ['#f2f3f4'] }, cheat: [{ color: '#7b2331', y: -0.14, h: 0.02 }] }),
};

const PRIVATE: Livery[] = [
  { key: 'private-blue', body: '#f3f4f5', belly: '#b9bfc5', fin: { style: 'solid', colors: ['#f3f4f5', '#1c3763'] }, cheat: [{ color: '#1c3763', y: -0.12, h: 0.05 }, { color: '#9aa4ae', y: -0.2, h: 0.02 }] },
  { key: 'private-red', body: '#f4f3f1', belly: '#c4c1bb', fin: { style: 'split', colors: ['#8e1f2a', '#f4f3f1', '#8e1f2a'] }, cheat: [{ color: '#8e1f2a', y: -0.12, h: 0.06 }] },
  { key: 'private-grey', body: '#eceeef', belly: '#59626b', fin: { style: 'solid', colors: ['#eceeef'] }, cheat: [{ color: '#59626b', y: -0.16, h: 0.03 }] },
];
const GENERIC: Livery = { key: 'generic', body: '#eff1f3', belly: '#aab2ba', fin: { style: 'solid', colors: ['#5d6f83'] }, engine: '#dfe3e6' };

/** Three-letter operator prefix followed by a digit, e.g. JBU487; anything else is treated as a registration. */
export function lookupAirline(callsign: string, id = ''): { name: string; code: string; livery: Livery } {
  const code = /^[A-Z]{3}\d/.test(callsign) ? callsign.slice(0, 3) : '';
  const a = AIRLINES[code];
  if (a) return { ...a, code };
  if (code) return { name: code, code, livery: GENERIC };
  if (/^(N\d|C-?[FG]|G-?[A-Z]{4}|D-?[A-Z]{4})/.test(callsign)) {
    let h = 0; for (const c of callsign + id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return { name: 'Private', code: '', livery: PRIVATE[h % PRIVATE.length] };
  }
  return { name: callsign ? 'Unknown operator' : 'No callsign', code: '', livery: GENERIC };
}
