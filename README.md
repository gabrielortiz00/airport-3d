# Live 3D Airport: Boston Logan (KBOS)

A 1:1 scale model of Logan in the browser. Walk the infield at eye height, sit in the tower cab, or orbit overhead while real ADS-B traffic moves through the current METAR weather. Vite, TypeScript and Three.js (1 unit = 1 m), with hero assets built by a headless Blender pipeline.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
```

The generated models, map data and imagery are included, so Blender and Python are only needed to rebuild them.

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `preview` | Dev server, production build, serve the build |
| `npm test`, `npm run typecheck` | Unit tests, type check |
| `npm run models` | Rebuild every GLB (`blender/build.sh aircraft tower` for a subset; set `BLENDER` if it is not on `PATH` or in `/Applications`) |
| `npm run data` | Rebuild `public/data` from OpenStreetMap and FAA runway ends (needs `uv`) |
| `npm run imagery` | Re-download the USGS orthophotos (needs `uv`) |

If a GLB is missing, the app substitutes simple geometry with the right dimensions and logs a warning.

## Controls

| | |
| --- | --- |
| `1` `2` `3` | Walk, tower cab, aerial |
| Click, mouse, `WASD`, `Shift` | Look and walk (pointer lock), run |
| Scroll | Zoom, or binoculars in the cab |
| `R` | Switch between the 4R/22L and 33L spotting positions |
| Click an aircraft, `F` | Details, follow |

URL parameters: `mode=walk|tower|orbit`, `traffic=live|demo`, `wx=live|clear|scattered|overcast|fog|rain|snow`, `time=<0-24, Boston>`, `spot=1`, `at=x,y`, `look=heading,pitch,zoom`, `cam=x,y,z,tx,ty,tz`, `dpr=<fixed pixel ratio>`.

## How it fits together

```
blender/            Python generators -> public/models/*.glb
tools/              OSM/FAA and USGS fetchers -> public/data, public/imagery
src/geo/            ENU projection, FAA runway geometry, taxi routing graph
src/data/           METAR, live ADS-B, demo traffic
src/assets/         ICAO type and callsign registry, livery painter, GLB loader, fallbacks
src/scene/airport/  Ground, markings, lights, water, city, grass
src/scene/atmosphere/  Sun and moon, sky, clouds, haze, rain and snow, exposure
src/scene/aircraft/ Dead reckoning, pitch, bank and flare, aircraft lights
src/camera, src/ui  Camera rig, HUD
```

Scene axes are x = east, y = up, z = south, with the origin at 42.3656 N, 71.0096 W.

**Traffic.** adsb.lol is polled every few seconds, with adsb.fi as backup. Positions are dead-reckoned between polls and pressure altitude is corrected with the METAR altimeter setting. After repeated failures the app switches to demo traffic and says so. Live mode shows only aircraft that are transmitting, so gates look emptier than in demo mode.

**Proxy.** The browser cannot call these APIs directly. `vite.config.ts` proxies `/api/awc`, `/api/adsblol` and `/api/adsbfi` for `dev` and `preview`; a static deployment needs equivalent rewrites.

**Resolution.** Render resolution adapts to hold the frame rate. Use `dpr=` to pin it.

## Limits

- Terrain is flat at field elevation. Grass and trees follow the summer orthophoto all year.
- Building heights outside the airport come from OpenStreetMap and are estimated where untagged. Terminal facades and the cab interior are representative, not surveyed.
- Liveries are simplified paint schemes, not reproductions.
- Aircraft types without their own model use the nearest one, scaled to the real dimensions.
- Not for navigation.

## Data credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL (`public/data` is derived from it). Imagery: USGS/USDA NAIP, public domain. Weather: NOAA Aviation Weather Center. Traffic: [adsb.lol](https://adsb.lol) (ODbL) and [adsb.fi](https://adsb.fi). Runway ends: FAA.
