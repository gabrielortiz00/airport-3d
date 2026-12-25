"""Bake OpenStreetMap geometry into the compact ENU files the app and Blender read.

    uv run --with shapely==2.1.2 --with pillow --with numpy tools/build_airport_data.py [--refresh]

Outputs (metres, x = east, y = north, origin = 42.3656 N 71.0096 W):
    public/data/kbos.json   pavement, taxi centrelines, stands, buildings, shoreline
    public/data/city.json   oriented boxes for surrounding buildings
    public/data/mask.png    airfield grass mask (see MASK)

Runway geometry is NOT taken from OSM: it comes from the FAA endpoints below, which
are mirrored in src/geo/runways.ts (tests/runways.test.ts checks they agree).
Map data (c) OpenStreetMap contributors, ODbL.
"""
import json, math, pathlib, sys, time, urllib.parse, urllib.request
from shapely.geometry import LineString, Point, Polygon, MultiPolygon, box
from shapely.ops import polygonize, unary_union, nearest_points
from shapely import affinity, set_precision
from shapely.strtree import STRtree

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / "tools/.cache", ROOT / "public/data"
LAT0, LON0 = 42.3656, -71.0096
MASK = (-2300.0, -2300.0, 2300.0, 2300.0)  # must match GRASS_MASK in src/scene/airport/grass.ts
REGION = box(-8200, -8200, 8200, 8200)

RUNWAYS = {  # FAA NASR endpoints: lat, lon, lat, lon, width ft
    "04R/22L": (42.35105817, -71.01179388, 42.37689997, -70.99929092, 150),
    "04L/22R": (42.35798825, -71.01433853, 42.37829887, -71.00451387, 150),
    "09/27": (42.35575417, -71.01289408, 42.36021575, -70.98770212, 150),
    "15R/33L": (42.37427080, -71.01789213, 42.35465078, -70.99158605, 150),
    "14/32": (42.35659780, -71.02327462, 42.34859903, -71.00824558, 100),
    "15L/33R": (42.37319467, -71.00861242, 42.36821642, -71.00194467, 100),
}

QUERIES = {
    "airport": """(way["aeroway"](42.340,-71.040,42.390,-70.980);node["aeroway"](42.340,-71.040,42.390,-70.980);
        way["building"](42.355,-71.030,42.377,-70.995);relation["aeroway"](42.340,-71.040,42.390,-70.980);
        relation["building"](42.355,-71.030,42.377,-70.995););out geom;""",
    "skyline": """(way["building"]["height"](if:number(t["height"])>=28)(42.335,-71.095,42.40,-70.96);
        way["building"]["building:levels"](if:number(t["building:levels"])>=9)(42.335,-71.095,42.40,-70.96););out tags geom;""",
    "coast": """way["natural"="coastline"](42.27,-71.10,42.45,-70.88);out tags geom;""",
    "city": """(way["building"](42.335,-71.062,42.402,-71.012);way["building"](42.350,-71.0,42.402,-70.955);
        way["building"](42.325,-71.062,42.352,-71.025););out geom qt;""",
}

A, F = 6378137.0, 1 / 298.257223563
E2 = F * (2 - F)

def ecef(lat, lon):
    la, lo = math.radians(lat), math.radians(lon)
    n = A / math.sqrt(1 - E2 * math.sin(la) ** 2)
    return n * math.cos(la) * math.cos(lo), n * math.cos(la) * math.sin(lo), n * (1 - E2) * math.sin(la)

O = ecef(LAT0, LON0)
SL, CL = math.sin(math.radians(LAT0)), math.cos(math.radians(LAT0))
SO, CO = math.sin(math.radians(LON0)), math.cos(math.radians(LON0))

def enu(lat, lon):
    x, y, z = (p - q for p, q in zip(ecef(lat, lon), O))
    return -SO * x + CO * y, -SL * CO * x - SL * SO * y + CL * z

def load(name):
    path = CACHE / f"{name}.json"
    if "--refresh" in sys.argv or not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        body = urllib.parse.urlencode({"data": "[out:json][timeout:90];" + QUERIES[name]}).encode()
        for attempt in range(5):
            try:
                req = urllib.request.Request("https://overpass-api.de/api/interpreter", body, {"User-Agent": "airport-3d-build/0.1"})
                data = urllib.request.urlopen(req, timeout=110).read()
                json.loads(data)
                path.write_bytes(data)
                break
            except Exception as ex:
                print("overpass retry", name, ex)
                time.sleep(4 * 2 ** attempt)
    return json.loads(path.read_text())["elements"]

def line(e):
    return [enu(p["lat"], p["lon"]) for p in e["geometry"]]

def polys(g):
    if g.is_empty: return []
    if isinstance(g, Polygon): return [g]
    return [p for p in getattr(g, "geoms", []) for p in polys(p)]

def area(e):
    """Polygon for a closed way or multipolygon relation."""
    if e["type"] == "way":
        pts = line(e)
        return Polygon(pts).buffer(0) if len(pts) > 3 and pts[0] == pts[-1] else None
    rings = {"outer": [], "inner": []}
    for m in e.get("members", []):
        if m["type"] == "way" and m["role"] in rings and m.get("geometry"):
            rings[m["role"]].append(LineString(line(m)))
    outer = unary_union(list(polygonize(unary_union(rings["outer"])))) if rings["outer"] else Polygon()
    inner = unary_union(list(polygonize(unary_union(rings["inner"])))) if rings["inner"] else Polygon()
    return outer.difference(inner)

def r1(pts):
    return [round(v, 2) for p in pts for v in p[:2]]

def dump(g, min_area=4.0, tol=0.0):
    out = []
    for p in polys(g):
        if tol: p = p.simplify(tol)
        for q in polys(p):
            if q.area >= min_area:
                out.append([r1(q.exterior.coords[:-1])] + [r1(h.coords[:-1]) for h in q.interiors if Polygon(h).area >= min_area])
    return out

def num(v, default=None):
    try: return float(str(v).split(";")[0].replace("m", "").strip())
    except ValueError: return default

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    els = load("airport")
    by = lambda k: [e for e in els if e.get("tags", {}).get("aeroway") == k]

    # --- shoreline: OSM coastlines keep land on their left ------------------------------
    coast = [LineString(line(e)) for e in load("coast")]
    net = unary_union([c.intersection(REGION) for c in coast] + [REGION.exterior])
    land = []
    segs = [LineString(c.coords[i:i + 2]) for c in coast for i in range(len(c.coords) - 1)]
    tree = STRtree(segs)
    for face in polygonize(net):
        votes = 0.0
        for i in tree.query(face.exterior, predicate="dwithin", distance=0.01):
            (x0, y0), (x1, y1) = segs[i].coords
            n = math.hypot(x1 - x0, y1 - y0)
            if n < 0.5: continue
            mx, my, nx, ny = (x0 + x1) / 2, (y0 + y1) / 2, -(y1 - y0) / n, (x1 - x0) / n
            if face.contains(Point(mx + nx * .2, my + ny * .2)): votes += n
            if face.contains(Point(mx - nx * .2, my - ny * .2)): votes -= n
        if votes > 0: land.append(face)
    land = unary_union(land)

    # --- runways & pavement --------------------------------------------------------------
    rwy, shoulder = [], []
    for name, (a, b, c, d, w) in RUNWAYS.items():
        ln = LineString([enu(a, b), enu(c, d)])
        hw = w * .3048 / 2
        rwy.append(ln.buffer(hw, cap_style="flat"))
        shoulder.append(ln.buffer(hw + (9 if w == 150 else 4), cap_style="flat"))
    stop = [LineString(line(e)).buffer(26, cap_style="flat") for e in by("stopway") if "length" not in e["tags"]]
    rwy_u = unary_union(rwy)
    buildings = [(e, area(e)) for e in els if "building" in e.get("tags", {}) or e.get("tags", {}).get("aeroway") == "terminal"]
    seen, uniq = set(), []
    for e, g in buildings:
        if g is None or g.is_empty or (e["type"], e["id"]) in seen: continue
        seen.add((e["type"], e["id"])); uniq.append((e, g))
    buildings = uniq
    bld_u = unary_union([g for _, g in buildings])

    aprons = [g for e in by("apron") if (g := area(e)) is not None]
    stands_raw = [(e, line(e)) for e in by("parking_position")]
    apron = unary_union(aprons + [LineString(l).buffer(24) for _, l in stands_raw] +
                        [LineString(line(e)).buffer(20) for e in by("taxilane")])
    apron = apron.buffer(14).buffer(-14)
    lines = [LineString(line(e)) for e in by("taxiway")]
    taxi_core = unary_union([l.buffer(11.5) for l in lines])
    taxi_core = taxi_core.buffer(16).buffer(-16)          # fillets at the junctions
    taxi = unary_union([taxi_core.buffer(4)] + shoulder + stop)
    land_in = land.buffer(-1)
    apron = apron.difference(bld_u.buffer(-.3)).intersection(land_in)
    taxi = taxi.difference(bld_u).intersection(land_in.union(unary_union(stop + shoulder)))
    asphalt = taxi.difference(apron)
    pavement = unary_union([asphalt, apron, rwy_u])

    edge = []  # taxiway edge stripes: where core pavement borders grass, clear of runways
    core = taxi_core.union(apron).difference(rwy_u.buffer(14))
    grassish = land.difference(unary_union([taxi_core, apron, rwy_u.buffer(16), bld_u.buffer(30)]))
    for p in polys(core.buffer(-.5)):
        for ring in [p.exterior, *p.interiors]:
            part = LineString(ring.coords).intersection(grassish.buffer(3))
            for s in getattr(part, "geoms", [part]):
                if s.geom_type == "LineString" and s.length > 12: edge.append(s.simplify(.15))
    lights = []
    for s in edge:
        off = s.length / max(1, round(s.length / 30))
        lights += [s.interpolate(i * off) for i in range(int(round(s.length / off)) + 1)]
    lights = [p for i, p in enumerate(lights) if all(p.distance(q) > 9 for q in lights[max(0, i - 40):i])]

    # --- hold-short bars: orient each node along its taxiway toward the nearest runway ----
    holds = []
    ltree = STRtree(lines)
    for e in by("holding_position"):
        p = Point(enu(e["lat"], e["lon"]))
        l = lines[ltree.nearest(p)]
        if l.distance(p) > 3: continue
        s = l.project(p); a, b = l.interpolate(max(0, s - 2)), l.interpolate(min(l.length, s + 2))
        h = math.atan2(b.x - a.x, b.y - a.y)
        q = nearest_points(p, rwy_u)[1]
        if (q.x - p.x) * math.sin(h) + (q.y - p.y) * math.cos(h) < 0: h += math.pi
        holds.append({"x": round(p.x, 2), "y": round(p.y, 2), "hdg": round(math.degrees(h) % 360, 2),
                      "ils": e["tags"].get("holding_position:type") == "ILS"})

    # --- stands: the nose end is whichever end is nearer a building ---------------------
    bridges = [(e["tags"].get("ref", ""), line(e)) for e in by("jet_bridge")]
    term_u = unary_union([g for e, g in buildings if e["tags"].get("aeroway") == "terminal"])
    stands = []
    for e, l in stands_raw:
        if len(l) < 2: continue
        near_term = min(Point(l[0]).distance(term_u), Point(l[-1]).distance(term_u)) < 70
        ref = term_u if near_term else bld_u
        if Point(l[0]).distance(ref) < Point(l[-1]).distance(ref): l = l[::-1]
        (x0, y0), (x1, y1) = l[-2], l[-1]
        stands.append({"ref": e["tags"].get("ref", ""), "x": round(x1, 2), "y": round(y1, 2),
                       "hdg": round(math.degrees(math.atan2(x1 - x0, y1 - y0)) % 360, 2),
                       "gate": near_term, "len": round(LineString(l).length, 1), "line": r1(l)})

    # --- airport buildings ---------------------------------------------------------------
    airport_zone = Polygon([(-1420, -1080), (-1330, 60), (-1330, 420), (-1580, 700), (-1640, 900), (-1330, 1420),
                            (-900, 1080), (-150, 380), (1000, 400), (2000, -400), (2000, -1300), (400, -2200), (100, -2100)])
    out_b = []
    for e, g in buildings:
        t = e["tags"]
        if t.get("man_made") == "tower" or not g.centroid.within(airport_zone.buffer(120)): continue
        kind = ("terminal" if t.get("aeroway") == "terminal" and "Signature" not in t.get("name", "") else
                "hangar" if t.get("aeroway") == "hangar" else
                "parking" if t.get("building") in ("parking", "garage", "garages") or t.get("amenity") == "parking" else "other")
        lv = num(t.get("building:levels"))
        h = num(t.get("height")) or {"terminal": 15.0, "hangar": 24.0, "parking": 14.0}.get(kind) or (lv * 3.6 if lv else 9.0)
        name = t.get("name", "")
        if "Hilton" in name: h = 34.0
        if "Hyatt" in name: h = 42.0
        if g.area < 25: continue
        out_b.append({"id": e["id"], "name": name, "kind": kind, "h": round(h, 1), "poly": dump(g, 6, .15)})

    # --- surroundings --------------------------------------------------------------------
    sky, sky_ids = [], set()
    for e in load("skyline"):
        g = area(e)
        if g is None or g.is_empty or g.area < 60: continue
        t = e["tags"]; h = num(t.get("height")) or (num(t.get("building:levels"), 9) * 3.5)
        if h > 260 or g.centroid.within(airport_zone): continue
        sky_ids.add(e["id"])
        sky.append({"h": round(h, 1), "p": r1(max(polys(g), key=lambda p: p.area).simplify(.8).exterior.coords[:-1])})
    used = {b["id"] for b in out_b} | sky_ids
    city = []
    for e in load("city"):
        if e["id"] in used or "geometry" not in e: continue
        g = area(e)
        if g is None or g.is_empty or g.area < 45 or g.centroid.within(airport_zone): continue
        rect = g.minimum_rotated_rectangle
        if rect.geom_type != "Polygon": continue
        c = list(rect.exterior.coords); w, d = math.dist(c[0], c[1]), math.dist(c[1], c[2])
        fill = math.sqrt(g.area / max(rect.area, 1))
        ang = math.degrees(math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0]))
        t = e["tags"]; lv = num(t.get("building:levels"))
        h = num(t.get("height")) or (lv * 3.3 if lv else (8 + (e["id"] % 5) if g.area < 400 else 9 + (e["id"] % 4)))
        city += [round(g.centroid.x), round(g.centroid.y), round(w * fill, 1), round(d * fill, 1), round(ang), round(h)]

    data = {
        "attribution": "Map data (c) OpenStreetMap contributors (ODbL); runway data FAA NASR",
        "origin": [LAT0, LON0],
        "land": dump(land, 200, .4), "asphalt": dump(asphalt, 4, .05), "apron": dump(apron, 4, .05),
        "taxi": [{"ref": e["tags"].get("ref", ""), "kind": e["tags"]["aeroway"], "pts": r1(line(e))}
                 for e in by("taxiway") + by("taxilane")],
        "taxiEdge": [r1(s.coords) for s in edge], "taxiLights": r1([(p.x, p.y) for p in lights]),
        "holds": holds, "stands": stands,
        "bridges": [{"ref": r, "pts": r1(l)} for r, l in bridges],
        "windsocks": r1([enu(e["lat"], e["lon"]) for e in by("windsock")]),
        "papi": r1([enu(e["lat"], e["lon"]) for e in by("navigationaid") if e["tags"].get("navigationaid") == "papi"]),
        "buildings": out_b, "zone": r1(airport_zone.exterior.coords[:-1]),
    }
    (OUT / "kbos.json").write_text(json.dumps(data, separators=(",", ":")))
    (OUT / "city.json").write_text(json.dumps({"boxes": city, "skyline": sky}, separators=(",", ":")))

    # --- grass mask ----------------------------------------------------------------------
    from PIL import Image, ImageDraw
    n = 2048; sx = n / (MASK[2] - MASK[0])
    px = lambda pts: [((x - MASK[0]) * sx, (MASK[3] - y) * sx) for x, y in pts]
    im = Image.new("L", (n, n), 0); dr = ImageDraw.Draw(im)
    side = airport_zone.difference(Polygon([(-1700, -1100), (-560, -1100), (-430, -600), (-250, 60), (-250, 330), (-800, 830), (-1330, 1420), (-1700, 1420)]))
    grass = land.buffer(-9).intersection(side.union(Polygon([(-560, -1100), (-1000, -1060), (0, -1900), (100, -900)]))).difference(pavement.buffer(.8)).difference(bld_u.buffer(2))
    north = Polygon([(-250, 330), (-200, 1700), (1100, 1700), (1100, 300)])
    grass = grass.union(land.buffer(-9).intersection(north).difference(pavement.buffer(.8)))
    for p in polys(grass):
        dr.polygon(px(p.exterior.coords), fill=255)
        for h in p.interiors: dr.polygon(px(h.coords), fill=0)
    im.save(OUT / "mask.png", optimize=True)

    for k, v in data.items():
        if isinstance(v, list): print(k, len(v))
    print("land km2", round(land.area / 1e6, 2), "city", len(city) // 6, "skyline", len(sky))
    for f in OUT.iterdir(): print(f.name, f.stat().st_size)

if __name__ == "__main__":
    main()
