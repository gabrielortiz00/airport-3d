"""Terminals A, B, C, E, garages, hangars and support buildings, plus all 111 jet bridges.

Everything is modelled in absolute scene ENU metres from public/data/kbos.json, so the GLB
drops into the app at the origin with no further placement.
"""
import json, math, pathlib, random, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from common import *
import textures as T
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

FLOOR = 4.3   # jet bridge rotunda floor height


def pairs(flat): return [(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]
def signed(r): return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1])) / 2


def inside(p, rings):
    c = False
    for r in rings:
        for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]):
            if (y0 > p[1]) != (y1 > p[1]) and p[0] < (x1 - x0) * (p[1] - y0) / (y1 - y0) + x0: c = not c
    return c


def edge_dist(p, rings):
    best = 1e9
    for r in rings:
        for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]):
            dx, dy = x1 - x0, y1 - y0; L = dx * dx + dy * dy or 1
            t = max(0, min(1, ((p[0] - x0) * dx + (p[1] - y0) * dy) / L))
            best = min(best, math.hypot(p[0] - x0 - t * dx, p[1] - y0 - t * dy))
    return best


def building(b, bd, M, style):
    h, rng = bd["h"], random.Random(bd["id"])
    uw, uh = {"terminal": (12, None), "parking": (9, 3.5), "hangar": (8, None)}.get(style, (7.2, 3.6))
    wall = M[style if style in M else f"other{bd['id'] % 3}"]
    for poly in bd["poly"]:
        rings = [pairs(r) for r in poly]
        rings = [r if (signed(r) > 0) == (i == 0) else r[::-1] for i, r in enumerate(rings)]
        for r in rings:
            s = 0.0
            for p, q in zip(r, r[1:] + r[:1]):
                L = math.dist(p, q)
                if L < .05: continue
                n = max(1, round(L / uw)) / L if L > uw * .6 else 1 / uw
                u0, u1 = s, s + L * n
                v1 = 1 if uh is None else max(1, round(h / uh))
                b.face([(*p, 0), (*q, 0), (*q, h), (*p, h)], wall, [(u0, 0), (u1, 0), (u1, v1), (u0, v1)])
                b.face([(*p, h), (*q, h), (*q, h + .9), (*p, h + .9)], M["parapet"])
                nx, ny = -(q[1] - p[1]) / L * .35, (q[0] - p[0]) / L * .35
                pi, qi = (p[0] + nx, p[1] + ny), (q[0] + nx, q[1] + ny)
                b.face([(*p, h + .9), (*q, h + .9), (*qi, h + .9), (*pi, h + .9)], M["parapet"])
                b.face([(*qi, h), (*pi, h), (*pi, h + .9), (*qi, h + .9)], M["parapet"])
                s = u1 % 1
        flat = [Vector((*p, 0)) for r in rings for p in r]
        for t in tessellate_polygon([[Vector((*p, 0)) for p in r] for r in rings]):
            tri = [flat[i] for i in t]
            if (tri[1] - tri[0]).cross(tri[2] - tri[0]).z < 0: tri.reverse()
            b.face([(v.x, v.y, h + .02) for v in tri], M["roof"])
        area = abs(signed(rings[0]))
        if style in ("terminal", "other") and area > 500:           # rooftop plant
            xs, ys = [p[0] for p in rings[0]], [p[1] for p in rings[0]]
            a = max(zip(rings[0], rings[0][1:]), key=lambda e: math.dist(*e))
            yaw = math.atan2(a[1][1] - a[0][1], a[1][0] - a[0][0])
            want = min(46, int(area / 420))
            for _ in range(want * 6):
                if want <= 0: break
                p = (rng.uniform(min(xs), max(xs)), rng.uniform(min(ys), max(ys)))
                if not inside(p, rings) or edge_dist(p, rings) < 6: continue
                want -= 1
                w, d, z = rng.choice([(3.2, 2.2, 1.6), (6.5, 2.6, 2.1), (2.0, 2.0, 1.2), (9, 3, 2.4)])
                b.box((*p, h + z / 2), (w, d, z), M["plant"], rot=yaw, skip=("-z",))
                if w > 5:
                    for k in (-1, 1): b.tube((p[0] + math.cos(yaw) * k * w / 4, p[1] + math.sin(yaw) * k * w / 4, h + z),
                                             (p[0] + math.cos(yaw) * k * w / 4, p[1] + math.sin(yaw) * k * w / 4, h + z + .25), .85, M["void"], seg=10)


def jetbridge(b, pts, M, terms):
    """pts run terminal -> aircraft (flipped when OSM drew them the other way)."""
    if min(edge_dist(pts[0], r) for r in terms) > min(edge_dist(pts[-1], r) for r in terms): pts = pts[::-1]
    L = sum(math.dist(p, q) for p, q in zip(pts, pts[1:]))
    if L < 6: return
    b.revolve([(FLOOR - .4, 2.2), (FLOOR + 3.1, 2.2), (FLOOR + 3.4, 1.4), (FLOOR + 3.5, 0)], M["bridge"], (*pts[0], 0), seg=14)
    b.revolve([(FLOOR - .4, 0), (FLOOR - .4, 2.2)], M["void"], (*pts[0], 0), seg=14)
    b.tube((*pts[0], 0), (*pts[0], FLOOR - .4), .45, M["steel"], seg=10, caps=False)
    s = 0.0
    zat = lambda d: FLOOR - 1.35 * d / L                              # slopes down to a narrowbody L1 sill
    n = len(pts) - 1
    for k, (p, q) in enumerate(zip(pts, pts[1:])):
        d = math.dist(p, q)
        if d < .3: s += d; continue
        yaw = math.atan2(q[1] - p[1], q[0] - p[0]); ux, uy = math.cos(yaw), math.sin(yaw)
        cuts = [0, .5, 1] if d > 14 else [0, 1]
        for c0, c1 in zip(cuts, cuts[1:]):                            # telescoping tunnel sections
            w, hh = (1.5, 2.75) if c0 == 0 else (1.68, 2.95)
            a0, a1 = d * c0, d * c1 + (.15 if c1 < 1 else 0)
            z0, z1 = zat(s + a0) - (hh - 2.75) / 2, zat(s + a1) - (hh - 2.75) / 2
            P = lambda a, o, z: (p[0] + ux * a - uy * o, p[1] + uy * a + ux * o, z)
            U = (a1 - a0) / 6
            b.face([P(a0, -w, z0), P(a1, -w, z1), P(a1, -w, z1 + hh), P(a0, -w, z0 + hh)], M["bridge"], [(0, 0), (U, 0), (U, 1), (0, 1)])
            b.face([P(a1, w, z1), P(a0, w, z0), P(a0, w, z0 + hh), P(a1, w, z1 + hh)], M["bridge"], [(0, 0), (U, 0), (U, 1), (0, 1)])
            b.face([P(a0, -w, z0 + hh), P(a1, -w, z1 + hh), P(a1, w, z1 + hh), P(a0, w, z0 + hh)], M["bridge_roof"])
            b.face([P(a0, w, z0), P(a1, w, z1), P(a1, -w, z1), P(a0, -w, z0)], M["void"])
            for a, f in ((a0, 1), (a1, 0)):
                z = z0 if f else z1
                q4 = [P(a, w, z), P(a, -w, z), P(a, -w, z + hh), P(a, w, z + hh)]
                b.face(q4 if f else q4[::-1], M["bridge_roof"])
        if k == n - 1:
            t = max(d * .72, d - 7); x, y, z = p[0] + ux * t, p[1] + uy * t, zat(s + t)
            for o in (-2.0, 2.0):                                     # drive columns and bogie
                b.box((x - uy * o, y + ux * o, (z + 1.6) / 2 + .5), (.32, .32, z + 1.0), M["steel"], rot=yaw)
            b.box((x, y, z - .3), (.5, 4.3, .4), M["steel"], rot=yaw); b.box((x, y, .85), (.5, 3.2, .35), M["steel"], rot=yaw)
            for o in (-1.0, 1.0): b.tube((x - uy * (o - .22), y + ux * (o - .22), .5), (x - uy * (o + .22), y + ux * (o + .22), .5), .5, M["rubber"], seg=12)
            z = zat(L); cx, cy = q[0] + ux * .8, q[1] + uy * .8
            b.box((cx, cy, z + 1.45), (3.4, 3.7, 3.1), M["bridge_roof"], rot=yaw)
            b.box((cx + ux * 1.72, cy + uy * 1.72, z + 1.9), (.06, 2.9, 1.0), M["cabglass"], rot=yaw)
            for i in range(4): b.box((cx + ux * (1.8 + i * .22), cy + uy * (1.8 + i * .22), z + 1.3), (.12, 3.0 - i * .05, 2.7 - i * .06), M["bellows"], rot=yaw)
        s += d


def main():
    reset()
    data = json.loads(DATA.read_text())
    M = {k: material(f"facade_{k}", **T.facade(k, k, sd)) for k, sd in (("terminal", 1), ("parking", 2), ("hangar", 4))}
    M |= {f"other{i}": material(f"facade_other{i}", **T.facade(f"other{i}", "other", i)) for i in range(3)}
    M |= {
        "roof": material("roof_ortho", (.6, .6, .59), .88), "parapet": material("parapet", (.62, .62, .60), .7),
        "plant": material("roof_plant", (.52, .54, .55), .55, .3), "void": material("dark_void", (.03, .03, .032), .8),
        "bridge": material("jetbridge_panel", **T.corrugated()), "bridge_roof": material("jetbridge_roof", (.60, .61, .61), .6, .1),
        "steel": material("steel", (.32, .33, .34), .5, .6), "rubber": material("rubber", (.02, .02, .02), .9),
        "cabglass": material("bridge_glass", (.03, .04, .05), .06), "bellows": material("bellows", (.045, .045, .05), .9),
    }
    root = empty("terminals_root")
    groups, terms = {}, []
    for bd in data["buildings"]:
        rings = [[pairs(r) for r in p] for p in bd["poly"]]
        style = bd["kind"]
        if style == "terminal":
            terms += rings
            nm = bd["name"] or "Connector"
            key = "terminal_" + (nm.split()[1] if nm.startswith("Terminal") else nm)
        else: key = {"parking": "garages", "hangar": "hangars"}.get(style, "support")
        building(groups.setdefault(key, Builder()), bd, M, style)
    for k, b in groups.items(): b.object(k, root)
    b = Builder()
    for br in data["bridges"]: jetbridge(b, pairs(br["pts"]), M, terms)
    b.object("jetbridges", root)
    print("groups", sorted(groups))
    export("terminals")


if __name__ == "__main__":
    main()
