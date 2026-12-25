import { describe, expect, it } from 'vitest';
import { applyOverride, parseMetar } from '../src/data/metar';
import { correctAltitude, parseAircraft } from '../src/data/adsb';
import { lookupAirline, lookupType, MODELS } from '../src/assets/aircraftRegistry';

describe('metar', () => {
  it('parses rain, mist and an overcast layer', () => {
    const w = parseMetar('METAR KBOS 250854Z 22012KT 5SM RA BR FEW022 OVC060 16/14 A2947 RMK AO2 SLP978 P0016');
    expect(w).toMatchObject({ windDir: 220, windKt: 12, precip: 'rain', ceilingFt: 6000, tempC: 16, dewC: 14 });
    expect(w.visM).toBeCloseTo(8046.7, 0); expect(w.altimHpa).toBeCloseTo(998, 0); expect(w.layers).toHaveLength(2);
  });
  it('parses fractions, gusts, vertical visibility and negative temperatures', () => {
    const w = parseMetar('KBOS 121254Z 03018G29KT 1 1/2SM -SN BLSN VV008 M02/M04 A2980');
    expect(w).toMatchObject({ gustKt: 29, precip: 'snow', ceilingFt: 800, tempC: -2, dewC: -4 });
    expect(w.visM).toBeCloseTo(2414, 0); expect(w.intensity).toBeCloseTo(0.3);
    expect(parseMetar('KBOS 121254Z VRB03KT M1/4SM FG VV001 09/09 A3010').visM).toBeCloseTo(402, 0);
  });
  it('does not read clouds or weather out of remarks, or vicinity showers as rain', () => {
    const w = parseMetar('KBOS 121254Z 00000KT 10SM VCSH CLR 20/10 A3010 RMK RAE05 OVC010');
    expect(w.precip).toBe('none'); expect(w.layers).toHaveLength(0);
  });
  it('applies manual overrides on top of a preset', () => {
    const w = applyOverride(parseMetar('KBOS 121254Z 00000KT 10SM CLR 20/10 A3010'), { preset: 'rain', visM: 900, ceilingFt: null });
    expect(w).toMatchObject({ source: 'override', precip: 'rain', visM: 900, ceilingFt: null });
  });
});

describe('adsb', () => {
  const raw = { hex: 'a1', flight: 'JBU487  ', t: 'A321', lat: 42.37, lon: -71.02, alt_baro: 1200, gs: 140, track: 20, seen_pos: 2 };
  it('normalises readsb records', () => {
    const a = parseAircraft(raw, 100_000, 998)!;
    expect(a).toMatchObject({ callsign: 'JBU487', onGround: false, t: 98_000 });
    expect(a.altFt).toBeCloseTo(correctAltitude(1200, 998)); expect(a.altFt).toBeLessThan(800);
    expect(parseAircraft({ ...raw, alt_baro: 'ground' }, 0, 1013)).toMatchObject({ onGround: true, altFt: 0 });
    expect(parseAircraft({ ...raw, category: 'C2' }, 0, 1013)).toBeNull();
  });
});

describe('registry', () => {
  it('maps every requested type and operator', () => {
    for (const t of ['A320', 'A21N', 'A220', 'BCS3', 'B738', 'B77W', 'E75L', 'C172']) { const i = lookupType(t); expect(i.known).toBe(true); expect(MODELS[i.model]).toBeDefined(); }
    for (const c of ['JBU', 'DAL', 'AAL', 'UAL', 'SWA', 'BAW', 'DLH', 'RPA']) expect(lookupAirline(`${c}123`).livery.key).not.toBe('generic');
    expect(lookupAirline('N172SP').name).toBe('Private'); expect(lookupType('ZZZZ', 'A5').model).toBe('b77w');
  });
});
