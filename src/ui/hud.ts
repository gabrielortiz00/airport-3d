import * as THREE from 'three';
import type { Weather, WeatherOverride, WeatherPreset } from '../data/metar';
import type { FeedStatus } from '../data/types';
import type { Tracked } from '../scene/aircraft/aircraftManager';
import type { ViewKind } from '../scene/atmosphere/atmosphere';
import { FIELD_ELEV_FT } from '../geo/enu';
import { formatHours } from './time';

export interface HudEvents {
  mode(m: ViewKind): void; traffic(t: 'live' | 'demo'): void; weather(o: WeatherOverride): void; time(h: number | null): void; follow(on: boolean): void; deselect(): void;
}
const html = (s: string): HTMLElement => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild as HTMLElement; };
const HINTS: Record<ViewKind, string> = {
  walk: 'Click to look around. WASD to walk, Shift to run, scroll to zoom, R for the other runway.',
  tower: 'Click to look around. WASD to move in the cab, scroll for binoculars.',
  orbit: 'Drag to orbit, right-drag to pan, scroll to zoom. Click an aircraft for details.',
};

export class Hud {
  readonly root: HTMLElement; private q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
  private o: WeatherOverride = { preset: 'live' }; private hover: HTMLElement; private tag: HTMLElement; private cardId = ''; private following = false; private hintTimer = 0;

  constructor(ev: HudEvents) {
    this.root = html(`<div class="ui">
      <section class="panel status" aria-label="Airport status"><h1>Boston Logan (KBOS)</h1><p class="num"><span data-time></span> <span data-wx></span></p><p><i class="dot"></i><span data-feed>Starting traffic feed</span></p></section>
      <details class="panel settings" open><summary>Traffic and weather</summary><div class="body">
        <div class="field"><span>Traffic</span><div class="seg" role="group" aria-label="Traffic source"><button data-traffic="live">Live</button><button data-traffic="demo">Demo</button></div></div>
        <label>Weather<select data-preset><option value="live">Live METAR</option><option value="clear">Clear</option><option value="scattered">Scattered cloud</option><option value="overcast">Overcast</option><option value="fog">Fog</option><option value="rain">Rain</option><option value="snow">Snow</option></select></label>
        <label><span>Visibility<output data-o="vis"></output></span><input type="range" data-vis min="0" max="100" step="1" aria-label="Visibility"></label>
        <label><span>Ceiling<output data-o="ceil"></output></span><input type="range" data-ceil min="0" max="100" step="1" aria-label="Ceiling"></label>
        <label><span>Wind from<output data-o="dir"></output></span><input type="range" data-dir min="0" max="350" step="10" aria-label="Wind direction"></label>
        <label><span>Wind speed<output data-o="kt"></output></span><input type="range" data-kt min="0" max="45" step="1" aria-label="Wind speed"></label>
        <label><span>Boston time<output data-o="time"></output></span><input type="range" data-hour min="0" max="23.95" step="0.05" aria-label="Time of day"></label>
        <button class="reset" data-reset>Return to live conditions</button></div></details>
      <section class="panel card" hidden aria-label="Selected aircraft"><header><h2></h2><button data-close aria-label="Close aircraft details">Close</button></header><p class="sub"></p>
        <dl><div><dt>Altitude</dt><dd data-f="alt"></dd></div><div><dt>Groundspeed</dt><dd data-f="gs"></dd></div><div><dt>Vertical rate</dt><dd data-f="vs"></dd></div><div><dt>Heading</dt><dd data-f="hdg"></dd></div><div><dt>Registration</dt><dd data-f="reg"></dd></div><div><dt>Squawk</dt><dd data-f="sq"></dd></div></dl><div class="row"><button data-follow aria-pressed="false">Follow</button></div></section>
      <nav class="panel modes" aria-label="Camera"><button data-mode="walk">Walk</button><button data-mode="tower">Tower cab</button><button data-mode="orbit">Aerial</button></nav>
      <p class="panel hint"></p><i class="reticle" hidden></i><div class="tag" data-hover hidden></div><div class="tag sel" data-sel hidden></div>
      <div class="credit">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>. Imagery USGS. Traffic adsb.lol / adsb.fi. Weather NOAA. Not for navigation.</div></div>`);
    document.body.append(this.root); this.hover = this.q('[data-hover]'); this.tag = this.q('[data-sel]');
    this.root.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => { b.blur(); ev.mode(b.dataset.mode as ViewKind); }));
    this.root.querySelectorAll<HTMLElement>('[data-traffic]').forEach((b) => b.addEventListener('click', () => { b.blur(); ev.traffic(b.dataset.traffic as 'live' | 'demo'); }));
    const num = (s: string) => +this.q<HTMLInputElement>(s).value, push = () => ev.weather({ ...this.o });
    this.q<HTMLSelectElement>('[data-preset]').addEventListener('change', (e) => { this.o = { preset: (e.target as HTMLSelectElement).value as WeatherPreset }; push(); });
    this.q('[data-vis]').addEventListener('input', () => { this.o.visM = Math.round(200 * (16093 / 200) ** (num('[data-vis]') / 100)); push(); });
    this.q('[data-ceil]').addEventListener('input', () => { const v = num('[data-ceil]'); this.o.ceilingFt = v >= 100 ? null : Math.round((100 * 120 ** (v / 100)) / 100) * 100; push(); });
    this.q('[data-dir]').addEventListener('input', () => { this.o.windDir = num('[data-dir]'); push(); }); this.q('[data-kt]').addEventListener('input', () => { this.o.windKt = num('[data-kt]'); push(); });
    this.q('[data-hour]').addEventListener('input', () => ev.time(num('[data-hour]')));
    this.q('[data-reset]').addEventListener('click', () => { this.o = { preset: 'live' }; this.q<HTMLSelectElement>('[data-preset]').value = 'live'; push(); ev.time(null); });
    this.q('[data-close]').addEventListener('click', () => ev.deselect()); this.q('[data-follow]').addEventListener('click', () => ev.follow(!this.following));
    if (innerWidth < 720) this.q<HTMLDetailsElement>('.settings').open = false;
  }
  setPreset(p: WeatherPreset): void { this.o = { preset: p }; this.q<HTMLSelectElement>('[data-preset]').value = p; }
  private press(attr: string, v: string): void { this.root.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === v))); }
  setMode(m: ViewKind, detail = ''): void { this.press('mode', m); const h = this.q('.hint'); h.textContent = (detail ? `${detail}. ` : '') + HINTS[m]; h.hidden = false; clearTimeout(this.hintTimer); this.hintTimer = window.setTimeout(() => { h.hidden = true; }, 7000); }
  setLocked(l: boolean): void { this.q('.reticle').hidden = !l; if (l) this.q('.hint').hidden = true; }
  setTraffic(t: 'live' | 'demo'): void { this.press('traffic', t); }
  setFeed(mode: 'live' | 'demo', s: FeedStatus | null, count: number, note = ''): void {
    const d = this.q('.dot'), t = this.q('[data-feed]'); d.className = `dot ${mode === 'demo' ? '' : s?.ok ? 'ok' : s ? 'bad' : ''}`;
    t.textContent = mode === 'demo' ? `Demo traffic (simulated), ${count} aircraft${note ? `. ${note}` : ''}` : !s ? 'Connecting to live traffic' : s.ok ? `Live from ${s.provider}, ${count} aircraft within 15 nm` : `Live feed not responding (${s.provider}: ${s.message}). Retrying`;
  }
  setWeather(w: Weather, error: string | null): void {
    const vis = w.visM / 1609.344, parts = [`${w.windKt ? `${String(w.windDir).padStart(3, '0')}° at ${w.windKt}${w.gustKt ? ` gusting ${w.gustKt}` : ''} kt` : 'wind calm'}`, `${vis >= 9.9 ? '10+' : vis.toFixed(vis < 3 ? 1 : 0)} mi`, w.ceilingFt ? `ceiling ${w.ceilingFt.toLocaleString()} ft` : 'no ceiling', ...(w.precip !== 'none' ? [w.precip] : []), `${Math.round(w.tempC)}°C`];
    this.q('[data-wx]').textContent = `${w.source === 'override' ? 'Manual weather: ' : w.source === 'default' ? `${error ? 'METAR unavailable, using default: ' : ''}` : ''}${parts.join(', ')}`; this.q('[data-wx]').title = w.raw;
    const set = (s: string, v: number) => { const i = this.q<HTMLInputElement>(s); if (document.activeElement !== i) i.value = String(v); };
    set('[data-vis]', (100 * Math.log(Math.min(w.visM, 16093) / 200)) / Math.log(16093 / 200)); set('[data-ceil]', w.ceilingFt === null ? 100 : (100 * Math.log(w.ceilingFt / 100)) / Math.log(120)); set('[data-dir]', w.windDir); set('[data-kt]', w.windKt);
    const out = (k: string, v: string) => { this.q(`[data-o="${k}"]`).textContent = v; }; out('vis', vis >= 9.9 ? '10+ mi' : `${vis.toFixed(1)} mi`); out('ceil', w.ceilingFt === null ? 'None' : `${w.ceilingFt.toLocaleString()} ft`); out('dir', `${String(w.windDir).padStart(3, '0')}°`); out('kt', `${w.windKt} kt`);
  }
  setTime(h: number, manual: boolean): void { const t = formatHours(h); this.q('[data-time]').textContent = `${t}${manual ? ' (set)' : ''}.`; this.q('[data-o="time"]').textContent = manual ? t : `${t} live`; const i = this.q<HTMLInputElement>('[data-hour]'); if (document.activeElement !== i) i.value = String(h); }

  showAircraft(a: Tracked | null, following: boolean): void {
    const c = this.q('.card'); this.following = following; if (!a) { c.hidden = true; this.cardId = ''; return; }
    const s = a.state, p = a.pose, put = (k: string, v: string) => { const e = this.q(`[data-f="${k}"]`); if (e.textContent !== v) e.textContent = v; };
    if (this.cardId !== s.id) { this.cardId = s.id; c.hidden = false; this.q('.card h2').textContent = s.callsign || s.reg || s.id.toUpperCase(); }
    this.q('.card .sub').textContent = `${a.airline.name}, ${a.typeName}`;
    const alt = s.onGround || p.z < 0.2 ? 0 : p.z / 0.3048 + FIELD_ELEV_FT;
    put('alt', alt === 0 ? 'On ground' : `${(Math.round(alt / 25) * 25).toLocaleString()} ft`); put('gs', `${Math.round(p.gsKt)} kt`);
    const vs = Math.round(p.vsFpm / 64) * 64; put('vs', alt === 0 || Math.abs(vs) < 100 ? 'Level' : `${vs > 0 ? '+' : '−'}${Math.abs(vs).toLocaleString()} fpm`); put('hdg', `${String(Math.round((360 + (-a.root.rotation.y * 180) / Math.PI) % 360) || 360).padStart(3, '0')}°`); put('reg', s.reg || 'Not reported'); put('sq', s.squawk || 'Not reported');
    this.q('[data-follow]').setAttribute('aria-pressed', String(following)); this.q('[data-follow]').textContent = following ? 'Following' : 'Follow';
  }
  private put(el: HTMLElement, a: Tracked | null, cam: THREE.PerspectiveCamera): void {
    if (!a) { el.hidden = true; return; } const v = a.position.clone(); v.y += a.spec.depth * a.scale * 2.1 + 3; v.project(cam); if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { el.hidden = true; return; }
    const t = `${a.state.callsign || a.state.reg || a.state.id.toUpperCase()} ${a.state.type}`; if (el.textContent !== t) el.textContent = t; el.hidden = false; el.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
  tags(selected: Tracked | null, hovered: Tracked | null, cam: THREE.PerspectiveCamera): void { this.put(this.tag, selected, cam); this.put(this.hover, hovered && hovered !== selected ? hovered : null, cam); }
}
