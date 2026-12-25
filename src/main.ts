import * as THREE from 'three';
import './ui/style.css';
import { missingModels, screenUniform } from './assets/modelLoader';
import { CameraRig } from './camera/cameraRig';
import { AdsbFeed } from './data/adsb';
import { DemoTraffic } from './data/demoTraffic';
import { applyOverride, MetarService, type Weather, type WeatherOverride, type WeatherPreset } from './data/metar';
import type { FeedStatus } from './data/types';
import { loadCity, loadLayout } from './geo/layoutData';
import { AircraftManager, type Tracked } from './scene/aircraft/aircraftManager';
import { buildAirport } from './scene/airport/airport';
import { loadOrtho } from './scene/airport/ground';
import { lightUniforms } from './scene/airport/lights';
import { Atmosphere, type ViewKind } from './scene/atmosphere/atmosphere';
import { G, installGlobalShaderPatches, makeNoiseTexture } from './scene/shaderPatches';
import { Hud } from './ui/hud';
import { bostonHours, SceneClock } from './ui/time';

const params = new URLSearchParams(location.search);
const loading = document.querySelector<HTMLElement>('.loading')!, message = loading.querySelector('p')!;

async function start(): Promise<void> {
  installGlobalShaderPatches();
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement; canvas.className = 'view'; canvas.tabIndex = 0; canvas.setAttribute('aria-label', '3D view of Boston Logan airport'); document.body.prepend(canvas);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 90000);
  G.uNoise.value = makeNoiseTexture();

  message.textContent = 'Loading airfield, terminals and aircraft';
  const [layout, city] = await Promise.all([loadLayout(), loadCity(), loadOrtho(renderer.capabilities.getMaxAnisotropy())]);
  const planes = new AircraftManager(layout), [airport] = await Promise.all([buildAirport(layout, city), planes.load()]);
  scene.add(airport.group, planes.group);
  const atmosphere = new Atmosphere(renderer, scene, camera), rig = new CameraRig(camera, canvas, airport), clock = new SceneClock();

  // ---- traffic and weather --------------------------------------------------------------
  let traffic: 'live' | 'demo' = 'live', status: FeedStatus | null = null, note = '', fails = 0, override: WeatherOverride = { preset: 'live' }, weather: Weather;
  const demo = new DemoTraffic(layout);
  let selected: Tracked | null = null, hovered: Tracked | null = null, follow = false;
  const select = (a: Tracked | null) => { selected = a; if (!a) follow = false; hud.showAircraft(a, follow); };
  const showFeed = () => hud.setFeed(traffic, status, planes.count, note);
  const feed = new AdsbFeed((s) => { planes.ingest(s, Date.now()); }, (s) => {
    status = s; fails = s.ok ? 0 : fails + 1; showFeed();
    if (fails >= 4 && traffic === 'live') setTraffic('demo', 'Live feed unavailable');
  });
  function setTraffic(t: 'live' | 'demo', why = ''): void {
    traffic = t; note = why; fails = 0; status = null; select(null); planes.clear(); hud.setTraffic(t);
    if (t === 'live') feed.start(); else { feed.stop(); demo.setWind(weather.windDir, weather.windKt); demo.reset(); }
    showFeed();
  }
  const metar = new MetarService((w) => { feed.altimHpa = w.altimHpa; refreshWeather(); });
  function refreshWeather(): void { weather = applyOverride(metar.current, override); atmosphere.setWeather(weather); demo.setWind(weather.windDir, weather.windKt); hud.setWeather(weather, metar.error); }

  const setMode = (m: ViewKind) => {
    rig.setMode(m); hud.setMode(m, m === 'walk' ? rig.spotName : ''); if (airport.grass) airport.grass.visible = m === 'walk'; atmosphere.precipitation.minDistance = m === 'tower' ? 8 : 0.6;
  };
  const hud = new Hud({
    mode: (m) => { setMode(m); rig.lock(); }, traffic: (t) => setTraffic(t), weather: (o) => { override = o; refreshWeather(); },
    time: (h) => { clock.override = h; hud.setTime(bostonHours(clock.now()), h !== null); }, deselect: () => select(null), follow: (on) => { follow = on; if (on && rig.mode !== 'orbit') setMode('orbit'); hud.showAircraft(selected, follow); },
  });
  rig.onLock = (l) => hud.setLocked(l);
  rig.followed = () => (follow && selected ? selected.position.clone().setY(selected.position.y + 3) : null);

  // ---- URL overrides: ?mode=tower&traffic=demo&wx=fog&time=20.5&cam=x,y,z,tx,ty,tz --------
  if (params.has('time')) clock.override = +params.get('time')!;
  if (params.has('wx')) { override = { preset: params.get('wx') as WeatherPreset }; hud.setPreset(override.preset); }
  refreshWeather(); metar.start();
  const mode = params.get('mode') as ViewKind | null; setMode(mode && ['walk', 'tower', 'orbit'].includes(mode) ? mode : 'orbit');
  if (params.has('spot')) { rig.respawn(+params.get('spot')! ? 1 : 0); if (rig.mode === 'walk') hud.setMode('walk', rig.spotName); }
  if (params.has('at')) { const [x, y] = params.get('at')!.split(',').map(Number); rig.moveTo(x, y); }
  if (params.has('look')) { const [h, p, z] = params.get('look')!.split(',').map(Number); rig.look(h, p ?? 0, z ?? 1); }
  if (params.has('cam')) { const c = params.get('cam')!.split(',').map(Number); rig.place(new THREE.Vector3(c[0], c[1], c[2]), new THREE.Vector3(c[3], c[4], c[5])); }
  setTraffic(params.get('traffic') === 'demo' ? 'demo' : 'live');

  // ---- input ----------------------------------------------------------------------------
  const ndc = new THREE.Vector2(), at = (e: PointerEvent) => (rig.locked ? ndc.set(0, 0) : ndc.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)); let down: [number, number, boolean] = [0, 0, false], pointer: PointerEvent | null = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY, rig.locked]; canvas.focus(); });
  canvas.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || (!down[2] && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5)) return;
    const hit = planes.pick(at(e), camera, innerHeight); if (hit) select(hit); else if (rig.mode !== 'orbit' && !rig.locked) rig.lock(); else if (rig.mode === 'orbit') select(null);
  });
  canvas.addEventListener('pointermove', (e) => { pointer = e; });
  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey) return;
    const m = ({ Digit1: 'walk', Digit2: 'tower', Digit3: 'orbit' } as Record<string, ViewKind>)[e.code]; if (m) setMode(m);
    else if (e.code === 'KeyR' && rig.mode === 'walk') { rig.respawn(); hud.setMode('walk', rig.spotName); } else if (e.code === 'KeyF' && selected) { follow = !follow; if (follow && rig.mode !== 'orbit') setMode('orbit'); }
  });

  // ---- resolution governor: trades pixels, never frames, on slower GPUs --------------------
  const cap = Math.min(devicePixelRatio, +(params.get('dpr') ?? 2)), fixed = params.has('dpr'); let ratio = fixed ? cap : Math.min(cap, 1.5), avg = 16.7, settle = 2500, ceiling = cap, retry = 0;
  const resize = () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); lightUniforms.uPx.value = (innerHeight * ratio) / 2; };
  addEventListener('resize', resize); resize();
  const govern = (ms: number) => {
    if (fixed || document.hidden || ms > 200) return; settle -= ms; avg += (ms - avg) * 0.04;
    if ((retry -= ms) < 0) ceiling = cap; if (settle > 0) return;
    // Remember the ratio that dropped frames for a while, so the governor settles instead of hunting.
    if (avg > 18.2 && ratio > 0.8) { ceiling = ratio * 0.93; retry = 90000; ratio = Math.max(0.8, ratio * 0.88); settle = 1500; avg = 16.7; resize(); } else if (avg < 17.0 && ratio * 1.08 <= ceiling) { ratio *= 1.08; settle = 5000; resize(); }
  };

  let last = performance.now(), tick = 0;
  const frame = (t: number) => {
    const raw = t - last, dt = Math.min(0.1, raw / 1000); last = t; const now = Date.now(); G.uTime.value = (t / 1000) % 3600;
    if (traffic === 'demo') planes.ingest(demo.sample(now), now);
    rig.update(dt); camera.updateMatrixWorld(); planes.update(dt, now, camera);
    if (selected && !planes.find(selected.state.id)) select(null);
    const dist = rig.mode === 'orbit' ? Math.max(camera.position.y * 1.1, rig.orbit.getDistance()) : 100;
    atmosphere.setView(rig.mode, dist); atmosphere.update(dt, clock.now(), rig.mode); airport.update();
    screenUniform.value = 0.42 / renderer.toneMappingExposure; lightUniforms.uGain.value = 1.15; lightUniforms.uPx.value = (innerHeight * ratio) / 2 / Math.tan((camera.fov * Math.PI) / 360);
    renderer.render(scene, camera);
    if (tick++ % 6 === 0) { if (pointer && !rig.locked) hovered = planes.pick(at(pointer), camera, innerHeight); else if (rig.locked) hovered = planes.pick(ndc.set(0, 0), camera, innerHeight); canvas.style.cursor = hovered ? 'pointer' : ''; if (selected) hud.showAircraft(selected, follow); }
    if (tick % 30 === 0) { hud.setTime(bostonHours(clock.now()), clock.override !== null); showFeed(); }
    hud.tags(selected, hovered, camera); govern(raw);
  };
  if (missingModels.length) console.warn(`[models] using fallbacks for: ${missingModels.join(', ')}`);
  message.textContent = 'Compiling shaders'; atmosphere.setView(rig.mode, 100); atmosphere.update(0.016, clock.now(), rig.mode); await renderer.compileAsync(scene, camera);
  hud.setTime(bostonHours(clock.now()), clock.override !== null); renderer.setAnimationLoop(frame); setTimeout(() => loading.classList.add('done'), 250);
  if (import.meta.env.DEV) Object.assign(window, { kbos: { renderer, scene, camera, planes, rig, atmosphere, demo, G, select, ratio: () => ratio, avg: () => avg } });
}

start().catch((e) => { console.error(e); message.textContent = `The scene could not start: ${e instanceof Error ? e.message : e}. WebGL 2 is required.`; });
