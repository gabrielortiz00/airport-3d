"""Boston Logan ATCT: two sand-coloured elliptical pylons, a dark office block spanning
them, a hipped top and an octagonal cab with radome. Overall height 86.87 m (OSM/FAA);
plan dimensions from the OSM footprint, proportions from public reference photographs.

Local origin = centre of footprint at ground. The long axis is baked in at 31 deg true.
"""
import math, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from common import *
import textures as T

AXIS = math.radians(90 - 30.9)   # long axis bearing 030.9 true, as a math angle
FLOOR = 80.9                     # cab floor
SILL, HEAD = FLOOR + .56, FLOOR + 3.15
R0, R1 = 4.75, 5.35              # apothem of the glass at sill and head


def octo(r, z, k=8, phase=.5):
    """Octagon with flat-to-flat apothem r."""
    c = r / math.cos(math.pi / k)
    return [(c * math.cos(2 * math.pi * (i + phase) / k), c * math.sin(2 * math.pi * (i + phase) / k), z) for i in range(k)]


def ring(b, A, B, mat, us=1.0, flip=False):
    k = len(A)
    for i in range(k):
        j = (i + 1) % k
        w, h = math.dist(A[i], A[j]) * us, math.dist(A[i], B[i]) * us
        q, uv = [A[i], A[j], B[j], B[i]], [(0, 0), (w, 0), (w, h), (0, h)]
        if flip: q.reverse(); uv.reverse()
        b.face(q, mat, uv)


def exterior(M):
    b = Builder()
    for sx in (-1, 1):
        prof = [(z, 1.0) for z in (0, 25, 50, 76)]
        P, U = [], []
        for i in range(57):
            t = 2 * math.pi * i / 56
            P.append([(sx * 12.35 + 4.7 * math.cos(t), 5.5 * math.sin(t), z) for z, _ in prof])
            U.append([(i / 56 * 3, z / 5.4) for z, _ in prof])
        b.grid(P, M["pylon"], U)
        cap = [(sx * 12.35 + 4.7 * math.cos(2 * math.pi * i / 56), 5.5 * math.sin(2 * math.pi * i / 56), 76.0) for i in range(56)]
        b.face(cap, M["roof"])
        lip = [(76, 1.0), (76.5, 1.0), (76.5, .95), (76, .95)]
        b.revolve(lip, M["pylon"], (sx * 12.35, 0, 0), seg=40, sx=4.72, sy=5.52)
        for i in range(56):                                     # vent slots below the parapet
            t = 2 * math.pi * (i + .5) / 56
            if math.cos(t) * sx > -.35 and i % 2 == 0:
                b.box((sx * 12.35 + 4.70 * math.cos(t), 5.5 * math.sin(t), 73.7), (.42, .16, 1.25), M["dark"], rot=t + math.pi / 2)
        for k in range(6):                                      # stair slit windows, facing outward
            b.box((sx * 12.35, -5.49, 8 + k * 11.5), (.5, .12, 1.2), M["dark"])

    hw, hy = 8.6, 5.35
    z = 45.4
    b.box((0, 0, z + 1.4), (2 * hw, 2 * hy, 2.8), M["fascia"], uvscale=.3); z += 2.8
    for i in range(4):
        n = 2 * hw / 1.45
        for s in (-1, 1):
            a, c = (-hw, hw) if s < 0 else (hw, -hw)
            b.face([(a, s * (hy - .55), z), (c, s * (hy - .55), z), (c, s * (hy - .55), z + 2.5), (a, s * (hy - .55), z + 2.5)],
                   M["office"], [(0, 0), (n / 4, 0), (n / 4, 1), (0, 1)])
        z += 2.5
        if i < 3: b.box((0, 0, z + 1.25), (2 * hw, 2 * hy, 2.5), M["fascia"], uvscale=.3); z += 2.5
    # hipped top: a trapezoid silhouette extruded through the full breadth
    prof = [(-hw, z), (hw, z), (hw, 75.2), (4.9, 79.9), (-4.9, 79.9), (-hw, 75.2)]
    b.face([(x, -hy, h) for x, h in prof], M["fascia"], [(x * .3, h * .3) for x, h in prof])
    b.face([(x, hy, h) for x, h in reversed(prof)], M["fascia"], [(x * .3, h * .3) for x, h in reversed(prof)])
    for i in range(len(prof)):
        (x0, h0), (x1, h1) = prof[i], prof[(i + 1) % len(prof)]
        b.face([(x0, hy, h0), (x0, -hy, h0), (x1, -hy, h1), (x1, hy, h1)][::-1], M["roof"] if i in (2, 3, 4) else M["fascia"])

    # cab shell
    ring(b, octo(4.5, 79.9), octo(4.6, FLOOR - .1), M["fascia"])
    ring(b, octo(4.6, FLOOR - .1), octo(R0 + .05, SILL), M["fascia"])
    ring(b, octo(R1 + .12, HEAD), octo(R1 + .25, HEAD + .25), M["fascia"])
    ring(b, octo(R1 + .25, HEAD + .25), octo(R1 - .1, HEAD + 1.05), M["fascia"])
    ring(b, octo(R1 - .1, HEAD + 1.05), octo(3.2, HEAD + 1.25), M["roof"])
    b.revolve([(HEAD + 1.0, 2.5), (HEAD + 1.35, 2.75), (HEAD + 1.9, 2.8), (HEAD + 2.35, 2.45), (HEAD + 2.66, 1.5), (HEAD + 2.82, 0.0)], M["radome"], seg=36)
    b.face(octo(3.2, HEAD + 1.25), M["roof"])
    # catwalk with guard rail
    ring(b, octo(4.5, 80.0), octo(6.0, 80.0), M["steel"], flip=True); ring(b, octo(4.5, 79.9), octo(6.0, 79.9), M["steel"])
    o = octo(5.95, 80.0)
    for i in range(8):
        p, q = o[i], o[(i + 1) % 8]
        for h in (.55, 1.05): b.tube((*p[:2], 80 + h), (*q[:2], 80 + h), .022, M["steel"], seg=5, caps=False)
        for k in range(4):
            x, y = p[0] + (q[0] - p[0]) * k / 4, p[1] + (q[1] - p[1]) * k / 4
            b.tube((x, y, 80), (x, y, 81.05), .022, M["steel"], seg=5, caps=False)
    # antennas and dishes
    for i, (x, y, z0, h) in enumerate([(5.0, 1.2, HEAD + .9, 4.6), (-5.0, -1.2, HEAD + .9, 4.6), (1.4, -4.9, HEAD + .9, 3.4), (-1.4, 4.9, HEAD + .9, 3.4),
                                       (13.5, 2.5, 76, 6.5), (11, -3, 76, 5), (15.2, -.6, 76, 4), (-13.5, 2, 76, 5.5), (-15, -1.5, 76, 4), (-11, -3.2, 76, 6)]):
        b.tube((x, y, z0), (x, y, z0 + h), .045, M["steel"], .015, seg=6)
    for x, y in ((-12.6, -1.4), (12.2, 1.6)):
        b.tube((x, y, 76), (x, y, 77.6), .12, M["steel"], seg=8)
        b.revolve([(78.0 + .55 * (1 - math.cos(a)), 1.05 * math.sin(a)) for a in [i * math.pi / 10 for i in range(11)]], M["radome"], (x, y, 0), seg=20)
    b.box((12.6, -2.2, 77.1), (2.2, 1.5, 1.2), M["steel"]); b.box((-10.8, 1.5, 76.9), (1.4, 1.8, .9), M["steel"])
    # base building
    b.box((0, 0, 3.0), (17.5, 9.4, 6.0), M["fascia"], uvscale=.3); b.box((0, 0, 6.2), (18.2, 10.0, .5), M["pylon"], uvscale=.18)
    return b


def cab(M):
    b = Builder()
    g = Builder()
    lo, hi = octo(R0, SILL), octo(R1, HEAD)
    ring(g, lo, hi, M["glass"])
    for i in range(8):                                          # slim corner mullions + sill/head rails
        b.tube(lo[i], hi[i], .055, M["frame"], seg=8, caps=False)
        for P, r in ((lo, .05), (hi, .06)): b.tube(P[i], P[(i + 1) % 8], r, M["frame"], seg=6, caps=False)
    b.face(octo(4.7, FLOOR), M["carpet"], [(x * .8, y * .8) for x, y, _ in octo(4.7, FLOOR)])
    b.face(octo(R1 + .1, HEAD)[::-1], M["ceiling"], [(x * .5, y * .5) for x, y, _ in octo(R1, HEAD)][::-1])
    ring(b, octo(4.62, FLOOR), octo(R0 - .02, SILL), M["wall"], flip=True)
    for i in range(8):                                          # recessed dim downlights
        a = 2 * math.pi * i / 8
        b.revolve([(HEAD - .015, .10), (HEAD - .03, .09), (HEAD - .012, 0)], M["lamp"], (2.6 * math.cos(a), 2.6 * math.sin(a), 0), seg=12, flip=True)

    # perimeter console: seven of the eight sides (the eighth leaves the stairhead clear)
    for i in range(8):
        if i == 5: continue
        a = 2 * math.pi * (i + 1) / 8
        ux, uy, tx, ty = math.cos(a), math.sin(a), -math.sin(a), math.cos(a)
        at = lambda r, s, z: (ux * r + tx * s, uy * r + ty * s, FLOOR + z)
        yaw = a - math.pi / 2                                   # local +Y points outward
        wi, wo = 1.33, 1.86
        top = [at(3.45, -wi, .72), at(3.45, wi, .72), at(4.55, wo, .72), at(4.55, -wo, .72)]
        b.face(top[::-1], M["desk"], [(0, 0), (1, 0), (1, .5), (0, .5)])
        lowr = [(p[0], p[1], p[2] - .05) for p in top]
        b.face([lowr[1], lowr[0], top[0], top[1]][::-1], M["frame"])
        b.face(lowr, M["frame"])
        b.box(at(4.1, 0, .34), (2.9, .5, .66), M["cabinet"], rot=yaw)
        for s in (-.66, .66): b.box(at(3.84, s, .34), (.03, .02, .5), M["frame"], rot=yaw)
        n = 0
        for s in (-.92, -.05, .82):                             # flush-tilted displays, kept below the sight line
            n += 1
            c = at(4.12, s, .845)
            b.box(c, (.62, .035, .38), M["bezel"], rot=yaw, tilt=-1.02)
            nx, ny, nz = -ux * math.cos(.55) , -uy * math.cos(.55), math.sin(.55)
            tl = -1.02
            f = lambda px, pz: (c[0] + px * math.cos(yaw) - (-.020 * math.cos(tl) - pz * math.sin(tl)) * math.sin(yaw),
                                c[1] + px * math.sin(yaw) + (-.020 * math.cos(tl) - pz * math.sin(tl)) * math.cos(yaw),
                                c[2] + -.020 * math.sin(tl) + pz * math.cos(tl))
            b.face([f(-.29, -.17), f(.29, -.17), f(.29, .17), f(-.29, .17)], M["scope"] if (i + n) % 2 else M["wx"], [(0, .2), (1, .2), (1, .8), (0, .8)] if (i + n) % 2 else [(0, 0), (1, 0), (1, 1), (0, 1)])
            b.box(at(3.68, s, .733), (.42, .14, .022), M["bezel"], rot=yaw)     # keyboard
            for kx in range(10):
                for ky in range(3): b.box(at(3.64 + ky * .035, s - .17 + kx * .038, .748), (.028, .026, .008), M["key"], rot=yaw, skip=("-z",))
        b.box(at(3.72, .42, .745), (.10, .20, .05), M["bezel"], rot=yaw); b.tube(at(3.66, .42, .79), at(3.82, .42, .79), .018, M["bezel"], seg=8)
        b.box(at(3.70, -.50, .728), (.21, .28, .006), M["paper"], rot=yaw + .12)
        for k in range(5): b.box(at(4.38, -1.25 + k * .055, .75), (.028, .19, .02), M["strip"] if k % 2 else M["paper"], rot=yaw, tilt=.2)
        if i % 3 == 0:
            m = at(3.60, 1.1, 0); b.revolve([(.72, .035), (.72, .04), (.81, .042), (.81, .036), (.74, .034), (.74, 0)], M["mug"], (m[0], m[1], FLOOR), seg=14)

    for a, r in ((.15, 1.9), (2.0, 2.4), (3.4, 2.5)):           # controller chairs
        x, y = r * math.cos(a), r * math.sin(a); yaw = a - math.pi / 2; z = FLOOR
        for k in range(5):
            t = 2 * math.pi * k / 5; b.tube((x, y, z + .09), (x + .3 * math.cos(t), y + .3 * math.sin(t), z + .05), .022, M["frame"], seg=6)
            b.revolve([(0, .001), (.0, .02), (.05, .025), (.05, 0)], M["bezel"], (x + .3 * math.cos(t), y + .3 * math.sin(t), z), seg=8)
        b.tube((x, y, z + .08), (x, y, z + .46), .03, M["steel"], seg=10)
        b.box((x, y, z + .50), (.50, .48, .09), M["fabric"], rot=yaw)
        bx, by = x - .25 * math.cos(a), y - .25 * math.sin(a)
        b.box((bx, by, z + .86), (.46, .07, .58), M["fabric"], rot=yaw, tilt=.12)
        for s in (-1, 1):
            q = (x - math.sin(a) * .28 * s, y + math.cos(a) * .28 * s); b.box((*q, z + .70), (.05, .28, .03), M["bezel"], rot=yaw)
            b.tube((*q, z + .5), (*q, z + .70), .015, M["frame"], seg=6)

    for a in (.9, 2.5, 5.3):                                    # ceiling-hung information displays
        x, y = 3.95 * math.cos(a), 3.95 * math.sin(a); yaw = a - math.pi / 2
        b.tube((x, y, HEAD), (x, y, HEAD - .28), .02, M["frame"], seg=6)
        c = (x, y, HEAD - .43); b.box(c, (.60, .04, .35), M["bezel"], rot=yaw, tilt=.16)
        q = [(-.28, -.155), (.28, -.155), (.28, .155), (-.28, .155)]
        b.face([(c[0] + px * math.cos(yaw) - (-.024 - pz * .16) * math.sin(yaw), c[1] + px * math.sin(yaw) + (-.024 - pz * .16) * math.cos(yaw), c[2] + pz) for px, pz in q],
               M["wx"], [(0, 0), (1, 0), (1, 1), (0, 1)])

    a = 2 * math.pi * 6 / 8                                     # stairhead
    sx, sy = 3.0 * math.cos(a), 3.0 * math.sin(a)
    b.box((sx, sy, FLOOR + .006), (1.5, 1.7, .012), M["dark"], rot=a - math.pi / 2)
    for s in (-1, 1):
        for h in (.5, 1.0):
            p = [(sx + s * .75 * -math.sin(a) + r * math.cos(a), sy + s * .75 * math.cos(a) + r * math.sin(a), FLOOR + h) for r in (-.8, .8)]
            b.tube(p[0], p[1], .02, M["steel"], seg=8)
            if h == 1.0:
                for q in p: b.tube((q[0], q[1], FLOOR), q, .02, M["steel"], seg=8)
    return b, g


def main():
    reset()
    scope, wx = T.radar_screen(), T.text_screen()
    M = {
        "pylon": material("pylon_concrete", **T.board_concrete()),
        "office": material("office_glass", **T.facade("office", "tower_office", 3), emit_strength=1.0),
        "fascia": material("bronze_fascia", (.026, .020, .018), .5, .3), "dark": material("dark_void", (.012, .012, .014), .7),
        "roof": material("roof_membrane", (.42, .42, .41), .85), "radome": material("radome", (.86, .86, .84), .35),
        "steel": material("steel", (.45, .46, .47), .4, .8), "glass": material("cab_glass", (.55, .68, .66), .02, 0, alpha=.10, double=True),
        "frame": material("cab_frame", (.05, .052, .055), .45, .6), "carpet": material("carpet", **T.carpet()),
        "ceiling": material("acoustic_ceiling", (.035, .037, .04), .95), "wall": material("cab_wall", (.16, .165, .17), .8),
        "desk": material("desk_laminate", (.105, .11, .115), .42), "cabinet": material("cabinet", (.22, .225, .23), .55, .1),
        "bezel": material("black_plastic", (.018, .018, .02), .42), "key": material("keycaps", (.08, .08, .085), .6),
        "paper": material("paper", (.78, .77, .72), .9), "strip": material("strip_holder", (.62, .30, .08), .5),
        "mug": material("mug", (.75, .74, .70), .25), "fabric": material("chair_fabric", (.05, .06, .085), .95),
        "lamp": material("downlight", (.9, .8, .6), .5, emit=(1, .72, .42), emit_strength=.6),
        "scope": material("screen_scope", (0, 0, 0), .25, base=scope, emit_tex=scope, emit_strength=1.0),
        "wx": material("screen_wx", (0, 0, 0), .25, base=wx, emit_tex=wx, emit_strength=1.0),
    }
    root = empty("tower_root", rot=AXIS)
    exterior(M).object("tower_exterior", root)
    b, g = cab(M)
    b.object("cab_interior", root); g.object("cab_glass", root)
    # Seated controller position on the east side, looking over the runways (bearing 076 true).
    t = math.radians(90 - 76)
    e = empty("cab_eye", (2.55 * math.cos(t), 2.55 * math.sin(t), FLOOR + 1.32)); e["lookBearing"] = 76
    empty("cab_centre", (0, 0, FLOOR))
    export("tower")


if __name__ == "__main__":
    main()
