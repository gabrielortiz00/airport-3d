"""Parametric, dimensionally accurate aircraft with a shared livery atlas.

Local axes: +Y = nose, +X = starboard, +Z = up. Origin = main-gear contact point on the
centreline. Each GLB holds nodes LOD0, LOD1, `gear` (LOD0 child) and light_* empties.

Livery atlas (material "livery", 2:1). v measured from the BOTTOM of the image:
    fuselage   u 0..1 nose->tail,  v 0.30..1.00 wrapping belly -> port -> crown -> starboard -> belly
    fin        u 0.00..0.34, v 0.00..0.28   side view, u = nose->tail, v = root->tip
    nacelle    u 0.36..0.64, v 0.00..0.28   u = lip->nozzle, v = around
    winglet    u 0.66..0.80, v 0.00..0.28   side view
    plain      u 0.82..1.00, v 0.00..0.28   bare grey (LOD1 wings)
src/assets/livery.ts paints the same layout.
"""
import math, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from common import *
import textures as T

FUS, FIN, NAC, WLT, PLAIN = (0, .30, 1, 1), (0, 0, .34, .28), (.36, 0, .64, .28), (.66, 0, .80, .28), (.91, .14)

# Manufacturer planning-document dimensions in metres.
# L length, span, H overall height, W/D fuselage width/depth, cl = fuselage centreline above ground,
# wb wheelbase, trk main-gear track, wing = root apex as fraction of L, sweep = LE deg, cr/ct root/tip chord
S = {
    "a220": dict(L=38.7, span=35.1, H=11.5, W=3.5, D=3.7, cl=3.30, wb=15.0, trk=6.7, wing=.335, sweep=28, cr=6.4, ct=1.55, dih=5, eng=dict(y=5.6, d=2.35, l=3.9, z=1.62), tip="raked", hs=(12.2, 3.5, 1.4), fin=(6.4, 2.3)),
    "a320": dict(L=37.57, span=35.8, H=11.76, W=3.95, D=4.14, cl=3.62, wb=12.64, trk=7.59, wing=.315, sweep=27.5, cr=7.0, ct=1.6, dih=5.1, eng=dict(y=5.75, d=2.37, l=4.4, z=1.72), tip="sharklet", hs=(12.45, 4.1, 1.5), fin=(5.9, 2.0)),
    "a321": dict(L=44.51, span=35.8, H=11.76, W=3.95, D=4.14, cl=3.62, wb=16.9, trk=7.59, wing=.345, sweep=27.5, cr=7.0, ct=1.6, dih=5.1, eng=dict(y=5.75, d=2.37, l=4.4, z=1.72), tip="sharklet", hs=(12.45, 4.1, 1.5), fin=(5.9, 2.0)),
    "b738": dict(L=39.47, span=35.79, H=12.57, W=3.76, D=4.01, cl=3.35, wb=15.6, trk=5.72, wing=.325, sweep=27.5, cr=7.2, ct=1.6, dih=6, eng=dict(y=4.83, d=2.1, l=4.1, z=1.55, flat=.88), tip="blended", hs=(14.35, 4.2, 1.4), fin=(7.0, 2.1), dorsal=1),
    "b752": dict(L=47.32, span=38.05, H=13.56, W=3.76, D=4.01, cl=4.25, wb=18.29, trk=7.32, wing=.33, sweep=28, cr=8.2, ct=1.9, dih=5, eng=dict(y=6.5, d=2.5, l=5.0, z=2.15), tip="blended", hs=(15.2, 4.6, 1.6), fin=(7.3, 2.4), bogie=2),
    "e175": dict(L=31.68, span=28.65, H=9.86, W=3.01, D=3.35, cl=2.95, wb=11.4, trk=5.2, wing=.315, sweep=26, cr=5.6, ct=1.45, dih=5, eng=dict(y=4.3, d=1.75, l=3.3, z=1.40), tip="blended", hs=(10.0, 3.0, 1.2), fin=(4.9, 1.7)),
    "crj9": dict(L=36.4, span=24.85, H=7.51, W=2.69, D=2.69, cl=2.35, wb=17.25, trk=4.1, wing=.44, sweep=29, cr=5.2, ct=1.2, dih=2.5, eng=dict(y=2.35, d=1.45, l=3.6, z=2.95, aft=.72), tip="blended", hs=(8.5, 2.5, 1.2), fin=(4.0, 2.7), ttail=1),
    "b789": dict(L=62.81, span=60.12, H=17.02, W=5.77, D=5.94, cl=5.0, wb=25.83, trk=9.8, wing=.315, sweep=34, cr=12.0, ct=1.6, dih=6.5, eng=dict(y=9.75, d=3.55, l=5.9, z=2.55), tip="raked", hs=(19.8, 6.0, 1.9), fin=(9.0, 2.9), bogie=2),
    "a333": dict(L=63.67, span=60.3, H=16.79, W=5.64, D=5.64, cl=5.1, wb=25.38, trk=10.68, wing=.33, sweep=32, cr=11.6, ct=2.4, dih=5.5, eng=dict(y=9.37, d=3.1, l=6.2, z=2.55), tip="canted", hs=(19.4, 6.2, 2.2), fin=(8.9, 3.2), bogie=2),
    "b77w": dict(L=73.86, span=64.8, H=18.5, W=6.20, D=6.20, cl=5.55, wb=31.22, trk=10.97, wing=.335, sweep=34, cr=13.6, ct=1.8, dih=6, eng=dict(y=9.61, d=3.95, l=7.3, z=2.85), tip="raked", hs=(21.5, 6.8, 2.2), fin=(9.6, 3.2), bogie=3),
    "bizjet": dict(L=29.4, span=28.5, H=7.7, W=2.4, D=2.4, cl=2.30, wb=13.7, trk=4.4, wing=.42, sweep=30, cr=5.2, ct=1.3, dih=3, eng=dict(y=2.35, d=1.35, l=4.0, z=2.95, aft=.70), tip="blended", hs=(9.5, 2.6, 1.2), fin=(4.0, 2.6), ttail=1),
}


def lerp(a, b, t): return a + (b - a) * t
def smooth(t): t = max(0, min(1, t)); return t * t * (3 - 2 * t)
def atlas(R, u, v): return (lerp(R[0], R[2], u), lerp(R[1], R[3], v))


class Fuselage:
    def __init__(s, p):
        s.p, s.L, s.W, s.D = p, p["L"], p["W"], p["D"]
        s.nose, s.tail = 1.75 * s.D, 3.35 * s.D
        s.top_y = p["H"]

    def section(s, d):
        """At d metres aft of the nose: half width, top z, bottom z (relative to centreline)."""
        W, D, L = s.W, s.D, s.L; tip = -.17 * D
        e = lambda t, k: (1 - (1 - min(1, max(0, t))) ** 2) ** k
        # crown rises through the windscreen break, belly fills in quickly
        top = tip + (D / 2 - tip) * e(d / s.nose, .62) * lerp(.93, 1, smooth((d / D - .45) / .9))
        bot = tip - (D / 2 + tip) * e(d / (1.15 * D), .54)
        hw = W / 2 * e(d / (1.5 * D), .55)
        a = (d - (L - s.tail)) / s.tail
        if a > 0:
            bot = lerp(bot, .27 * D, a ** 1.55); top = lerp(top, .40 * D, a ** 2.4); hw = lerp(hw, .055 * W, a ** 1.75)
        return hw, top, bot

    def point(s, d, th, off=0.0):
        """th: 0 belly, pi/2 port, pi crown, 3pi/2 starboard."""
        hw, top, bot = s.section(d); c, h = (top + bot) / 2, (top - bot) / 2
        return (-(hw + off) * math.sin(th), s.ypos(d), s.p["cl"] + c - (h + off) * math.cos(th))

    def ypos(s, d): return s.p["_main"] - d

    def mesh(s, b, mat, seg, stations):
        P, U = [], []
        for i in range(seg + 1):
            th = 2 * math.pi * i / seg
            P.append([s.point(d, th) for d in stations]); U.append([atlas(FUS, d / s.L, i / seg) for d in stations])
        b.grid(P, mat, U, flip=True)                                 # stations run aft, so reverse to face outward
        hw, top, bot = s.section(s.L)
        b.revolve([(-.12, .6 * hw), (0, hw * .98)], mat, (0, s.ypos(s.L), s.p["cl"] + (top + bot) / 2), axis="y", seg=10, uv=lambda *_: PLAIN)


def airfoil(n, tc):
    """Closed section starting at the trailing edge: upper TE->LE then lower LE->TE; (x, z) for unit chord."""
    t = lambda x: 5 * tc * (.2969 * math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1015 * x ** 4)
    cam = lambda x: .018 * (1 - (2 * x - .8) ** 2) if x < .9 else .018 * (1 - (2 * x - .8) ** 2)
    xs = [.5 * (1 + math.cos(math.pi * i / n)) for i in range(n + 1)]
    return [(x, cam(x) + t(x)) for x in xs] + [(x, cam(x) - t(x)) for x in reversed(xs[:-1])]


def loft(b, secs, mat, n, uvf, flip=False):
    """secs: dicts(le=(x,y,z), c, tc, up=(x,z) unit thickness direction, tw)."""
    P, U = [], []
    for k, s in enumerate(secs):
        row, ur = [], []
        for i, (x, z) in enumerate(airfoil(n, s["tc"])):
            ux, uz = s.get("up", (0, 1)); tw = s.get("tw", 0)
            zz = z * s["c"] - (x - .3) * s["c"] * math.sin(tw)
            row.append((s["le"][0] + ux * zz, s["le"][1] - x * s["c"], s["le"][2] + uz * zz)); ur.append(uvf(x, s["v"], s))
        P.append(row); U.append(ur)
    b.grid(P, mat, U, flip=flip)
    b.face(P[-1] if flip else P[-1][::-1], mat, U[-1])


def wings(b, p, M, lod):
    F, L, half = None, p["L"], p["span"] / 2
    y0 = p["_main"] - p["wing"] * L; z0 = p["cl"] - .34 * p["D"]
    sw, dh = math.tan(math.radians(p["sweep"])), math.tan(math.radians(p["dih"]))
    r = p["W"] * .38; kink = .36 * half
    if p["tip"] == "raked": body = half * .90
    elif p["tip"] in ("sharklet", "blended"): body = half - 1.0
    else: body = half - .7
    te_k = p["cr"] * .60
    n = 9 if lod == 0 else 4
    for sx in (1, -1):
        secs = []
        for t in ([0, .25, .6, 1] if lod == 0 else [0, 1]):
            x = lerp(0, kink, t); c = lerp(p["cr"] * 1.12, te_k, x / kink)
            secs.append(dict(x=x, c=c, tc=lerp(.145, .115, t)))
        for t in ([.3, .65, 1] if lod == 0 else [1]):
            x = lerp(kink, body, t); secs.append(dict(x=x, c=lerp(te_k, p["ct"] * (1.25 if p["tip"] == "raked" else 1), t), tc=.105))
        out = []
        for s in secs:
            flex = .010 * (s["x"] / half) ** 2 * p["span"]
            out.append(dict(le=(sx * s["x"], y0 - s["x"] * sw, z0 + s["x"] * dh + flex), c=s["c"], tc=s["tc"], up=(0, 1), v=s["x"] / half, tw=math.radians(lerp(3, -1, s["x"] / half))))
        tip = out[-1]; tx, ty, tz = tip["le"]
        wuv = (lambda x, v, s: (x, v)) if lod == 0 else (lambda x, v, s: PLAIN)
        wm = M["wing"] if lod == 0 else M["livery"]
        if p["tip"] == "raked":
            for t in (.5, 1):
                dx = (half - body) * t
                out.append(dict(le=(tx + sx * dx, ty - dx * sw * (1 + 1.1 * t), tz + dx * dh * 1.5), c=tip["c"] * (1 - .72 * t), tc=.10, up=(0, 1), v=(abs(tx) + dx) / half))
            loft(b, out, wm, n, wuv, flip=sx > 0)
        else:
            loft(b, out, wm, n, wuv, flip=sx > 0)
            wh = {"sharklet": 2.4, "blended": 2.3, "canted": 1.7}[p["tip"]] * min(1.3, p["span"] / 35)
            reach = half - abs(tx); w = []
            for t in ([0, .25, .5, .75, 1] if lod == 0 else [0, 1]):
                a = math.radians(lerp(12, 82 if p["tip"] != "canted" else 45, min(1, t * 1.7)))
                h = wh * t ** 1.45; dx = reach * (1 - (1 - t) ** 2.2)
                w.append(dict(le=(tx + sx * dx, ty - (dx * sw + h * .78), tz + dx * dh + h), c=lerp(p["ct"], p["ct"] * .38, t), tc=.09, up=(-sx * math.sin(a), math.cos(a)), v=t))
            loft(b, w, M["livery"], n, lambda x, v, s: atlas(WLT, x, v), flip=sx > 0)
        if lod == 0 and p["W"] > 2.8:                                # flap-track fairings
            for f in (.24, .42, .60):
                x = f * half; c = lerp(p["cr"] * 1.12, te_k, min(1, x / kink)) if x < kink else lerp(te_k, p["ct"], (x - kink) / (body - kink))
                cy, cz, ln = y0 - x * sw - c * .88, z0 + x * dh + .01 * f * f * p["span"] - .05 * c, c * .50
                b.revolve([(ln * (.5 - k / 8), .055 * c * math.sin(math.pi * k / 8) ** .7 + .001) for k in range(9)], M["livery"], (sx * x, cy, cz), axis="y", seg=8, uv=lambda *_: PLAIN, flip=True)
    if p["W"] > 2.8:                                                 # belly fairing over the centre box
        ln = p["cr"] * 1.7; cy = y0 - p["cr"] * .55; k = 10 if lod == 0 else 4
        b.revolve([(ln * (.5 - i / k), max(.01, math.sin(math.pi * i / k)) ** .5) for i in range(k + 1)], M["livery"],
                  (0, cy, p["cl"] - p["D"] * .30), axis="y", seg=18 if lod == 0 else 8, sx=p["W"] * .50, sy=p["D"] * .27, uv=lambda *_: PLAIN, flip=True)


def tails(b, p, M, lod):
    L, D = p["L"], p["D"]; n = 7 if lod == 0 else 3; yt = p["_main"] - L
    fc, ft = p["fin"]; ztop = p["H"]; zr = p["cl"] + D * .30; h = ztop - zr
    sw = math.tan(math.radians(40 if not p.get("ttail") else 36))
    yr = yt + fc + (h * sw + ft - fc) * .80 + (0.9 if p["W"] > 2.8 else .4)
    if p.get("ttail"): yr = yt + fc + 1.2
    x0, x1 = yr, yr - h * sw - ft; fw = max(x0 - x1, fc)
    fuv = lambda x, v, s: atlas(FIN, (yr - (s["le"][1] - x * s["c"])) / fw, v)
    secs = []
    if p.get("dorsal"): secs.append(dict(le=(0, yr + 2.6, zr + D * .08), c=fc + 2.6, tc=.03, up=(1, 0), v=.0))
    for t in ([.0, .5, 1] if lod == 0 else [0, 1]):
        t2 = t if not p.get("dorsal") else lerp(.16, 1, t)
        secs.append(dict(le=(0, yr - h * t2 * sw, zr + h * t2), c=lerp(fc, ft, t2), tc=.10, up=(1, 0), v=t2))
    P = secs
    loft(b, P, M["livery"], n, fuv, flip=True)
    sp, cr, ct = p["hs"]; half = sp / 2; sh = math.tan(math.radians(33))
    if p.get("ttail"): zy, ay = ztop - .05, yr - h * sw + .3
    else: zy, ay = p["cl"] + D * .24, yt + cr + half * sh * .62 + ct * .2
    for sx in (1, -1):
        s2 = [dict(le=(sx * half * t, ay - half * t * sh, zy + half * t * math.tan(math.radians(0 if p.get("ttail") else 6))), c=lerp(cr, ct, t), tc=.09, up=(0, 1), v=t) for t in ((0, .5, 1) if lod == 0 else (0, 1))]
        loft(b, s2, M["wing"] if lod == 0 else M["livery"], n, (lambda x, v, s: (lerp(.02, .6, x), lerp(.06, .11, v))) if lod == 0 else (lambda *_: PLAIN), flip=sx > 0)
    return ztop


def engines(b, p, M, lod):
    e = p["eng"]; r, l = e["d"] / 2, e["l"]; seg = 28 if lod == 0 else 9
    sw = math.tan(math.radians(p["sweep"])); ywing = p["_main"] - p["wing"] * p["L"] - e["y"] * sw
    y0 = (p["_main"] - e["aft"] * p["L"] + l * .5) if "aft" in e else ywing + l * .66    # lip station
    fl = e.get("flat", 1)
    for sx in (1, -1):
        c = (sx * e["y"], y0, e["z"])
        prof = [(0, .86), (.04, .925), (.12, .975), (.30, 1.0), (.55, .985), (.80, .90), (1, .76)]
        if lod: prof = [prof[0], prof[3], prof[6]]
        b.revolve([(-t * l * .82, k * r) for t, k in prof], M["livery"], c, "y", seg, uv=lambda a, j, h, q=prof: atlas(NAC, q[j][0], a), sy=fl, flip=True)
        if lod:
            b.revolve([(-.05 * l, .84 * r), (-.06 * l, 0)], M["dark"], c, "y", seg, flip=False); b.revolve([(-l * .80, .74 * r), (-l, 0)], M["dark"], c, "y", seg, flip=True)
        else:
            b.revolve([(-.22 * l, .80 * r), (-.10 * l, .79 * r), (-.03 * l, .80 * r), (0.004 * l, .825 * r), (0, .86 * r)], M["lip"], c, "y", seg, sy=fl, flip=True)
            b.revolve([(-.26 * l, .80 * r), (-.26 * l, 0)], M["dark"], c, "y", seg)
            for k in range(22):                                       # wide-chord fan blades
                t = 2 * math.pi * k / 22; q = []
                for rr, tw, dy in ((.24, .13, 0), (.795, .20, 0)):
                    for s in (-1, 1):
                        a = t + s * tw * (.24 / rr if rr > .3 else 1) * 1.1
                        q.append((c[0] + math.cos(a) * rr * r, c[1] - l * (.205 + s * .022), c[2] + math.sin(a) * rr * r))
                b.face([q[0], q[1], q[3], q[2]], M["fan"], smooth=False); b.face([q[2], q[3], q[1], q[0]], M["fan"])
            b.revolve([(-.09 * l, 0.0), (-.13 * l, .10 * r), (-.205 * l, .25 * r)], M["fan"], c, "y", 14, flip=True)
            b.revolve([(-.82 * l, .76 * r), (-.78 * l, .70 * r), (-.70 * l, .62 * r)], M["dark"], c, "y", seg, flip=True)
            b.revolve([(-.70 * l, .60 * r), (-.90 * l, .52 * r), (-1.04 * l, .40 * r), (-1.02 * l, .37 * r)], M["hot"], c, "y", seg, flip=True)
            b.revolve([(-1.0 * l, .30 * r), (-1.18 * l, .10 * r), (-1.22 * l, 0)], M["hot"], c, "y", 16, flip=True)
        t = .22 * r
        if "aft" in e:
            inner = sx * p["W"] * .40; zc = e["z"]
            P = lambda x, y, z: (x, y, z)
            for s in (1, -1):
                q = [P(inner, y0 - l * .25, zc + s * t * .7), P(c[0], y0 - l * .20, zc + s * t * .7), P(c[0], y0 - l * .78, zc + s * t * .7), P(inner, y0 - l * .78, zc + s * t * .7)]
                b.face(q if (s * sx < 0) else q[::-1], M["livery"], [PLAIN] * 4)
        else:
            zt = p["cl"] - .34 * p["D"] + e["y"] * math.tan(math.radians(p["dih"]))
            pts = [(y0 - l * .16, e["z"] + r * fl * .93), (y0 - l * .95, e["z"] + r * .25), (y0 - l * 1.25, zt - .02), (ywing + .1, zt + .12), (y0 - l * .34, e["z"] + r * fl * 1.13)]
            A, B = [(c[0] + t * .8, y, z) for y, z in pts], [(c[0] - t * .8, y, z) for y, z in pts]
            b.face(A[::-1], M["livery"], [PLAIN] * 5); b.face(B, M["livery"], [PLAIN] * 5)
            for i in range(5): b.face([A[i], A[(i + 1) % 5], B[(i + 1) % 5], B[i]], M["livery"], [PLAIN] * 4)
    return y0


def gear(p, M, lod):
    b = Builder(); D = p["D"]; big = p["L"] > 55; r = .66 if big else .56 if p["L"] > 35 else .45
    seg = 18 if lod == 0 else 8
    def wheel(x, y, rr, w):
        b.tube((x - w / 2, y, rr), (x + w / 2, y, rr), rr, M["rubber"], seg=seg)
        if lod == 0: b.tube((x - w / 2 - .012, y, rr), (x + w / 2 + .012, y, rr), rr * .52, M["steel"], seg=12)
    zb = p["cl"] - D * .42
    for sx in (1, -1):
        x = sx * p["trk"] / 2; bog = p.get("bogie", 1)
        ys = [0] if bog == 1 else [-.75, .75] if bog == 2 else [-1.45, 0, 1.45]
        for y in ys:
            for o in (-1, 1): wheel(x + o * r * .72, y, r, r * .72)
            b.tube((x - r * .8, y, r), (x + r * .8, y, r), .08, M["steel"], seg=6)
        if bog > 1: b.tube((x, ys[0], r), (x, ys[-1], r), .14, M["steel"], seg=8)
        top = (x * .93, .15, zb + .45)
        b.tube((x, 0, r), top, .13 if not big else .2, M["steel"], seg=8)
        if lod == 0:
            b.tube((x * .98, 0, r + .5), (x * .45, .1, zb + .2), .07, M["steel"], seg=6); b.tube((x, 0, r + .4), (x * .95, 1.4, zb + .3), .05, M["steel"], seg=6)
            b.box((x + sx * .30, 0, zb - .15), (.05, 1.3, 1.25), M["livery_plain"])
    y, rn = p["wb"], r * .78
    for o in (-1, 1): wheel(o * rn * .62, y, rn, rn * .55)
    b.tube((0, y, rn), (0, y + .12, p["cl"] - D * .36), .09 if not big else .14, M["steel"], seg=8)
    if lod == 0:
        b.tube((0, y, rn + .5), (0, y + 1.1, p["cl"] - D * .38), .05, M["steel"], seg=6)
        for o in (-1, 1): b.box((o * .42, y + .5, p["cl"] - D * .5 - .22), (.03, 1.5, .5), M["livery_plain"]); b.tube((o * .16, y + .10, rn + .95), (o * .16, y + .2, rn + .95), .09, M["lens"], seg=8)
    return b


def windscreen(b, F, M):
    """Flight-deck glazing laid 8 mm proud of the skin."""
    D = F.D
    def pane(c, n=4):
        P = []
        for i in range(n + 1):
            row = []
            for j in range(n + 1):
                u, v = i / n, j / n
                d = lerp(lerp(c[0][0], c[1][0], u), lerp(c[3][0], c[2][0], u), v); a = lerp(lerp(c[0][1], c[1][1], u), lerp(c[3][1], c[2][1], u), v)
                row.append((d, a))
            P.append(row)
        return P
    panes = [[(.40, 4), (.47, 38), (.80, 32), (.70, 4)], [(.49, 41), (.68, 66), (.96, 56), (.83, 35)], [(.71, 69), (.97, 77), (1.14, 63), (.99, 58)]]
    for q in panes:
        for sx in (1, -1):
            g = [[F.point(d * D, math.pi - sx * math.radians(a), .008) for d, a in row] for row in pane(q)]
            b.grid(g, M["glass"], flip=sx < 0)


def airliner(name, p):
    reset(); p = dict(p)
    p["_main"] = p["L"] * (p["wing"]) + math.tan(math.radians(p["sweep"])) * p["trk"] / 2 + p["cr"] * .62    # main gear aft of nose
    p["wb"] = min(p["wb"], p["_main"] - 1.25 * p["D"] * .9)
    M = mats(); F = Fuselage(p); L = p["L"]
    root = empty(name)
    st = [0, .012, .05, .12, .22, .36, .52, .70, .92, 1.2, 1.5, 1.9]
    fwd = [s * p["D"] for s in st]; n = 10; aft0 = L - F.tail
    mid = [lerp(fwd[-1], aft0, i / 5) for i in range(1, 6)]; aft = [lerp(aft0, L, (i / n)) for i in range(1, n + 1)]
    b = Builder(); F.mesh(b, M["livery"], 44, fwd + mid + aft); windscreen(b, F, M); wings(b, p, M, 0); ztop = tails(b, p, M, 0); engines(b, p, M, 0)
    for d, th in ((.18, math.pi), (.42, math.pi), (.33, 0.0), (.55, 0.0)):   # blade antennas
        x, y, z = F.point(d * L, th); s = 1 if th else -1
        b.face([(0, y + .2, z), (0, y - .25, z), (0, y - .3, z + s * .32), (0, y - .1, z + s * .32)], M["livery"], [PLAIN] * 4); b.face([(0, y - .1, z + s * .32), (0, y - .3, z + s * .32), (0, y - .25, z), (0, y + .2, z)], M["livery"], [PLAIN] * 4)
    lod0 = b.object("LOD0", root); gear(p, M, 0).object("gear", lod0)
    b = Builder(); f2 = [s * p["D"] for s in (0, .06, .3, .8, 1.7)]
    F.mesh(b, M["livery"], 14, f2 + [aft0, lerp(aft0, L, .4), lerp(aft0, L, .75), L]); wings(b, p, M, 1); tails(b, p, M, 1); engines(b, p, M, 1)
    lod1 = b.object("LOD1", root); gear(p, M, 1).object("gear_lod1", lod1)

    half = p["span"] / 2; sw = math.tan(math.radians(p["sweep"])); y0 = p["_main"] - p["wing"] * L
    zt = p["cl"] - .34 * p["D"] + half * math.tan(math.radians(p["dih"])) + .01 * p["span"]
    yw = y0 - (half - .8) * sw
    empty("light_nav_l", (-(half - .7), yw, zt), root); empty("light_nav_r", (half - .7, yw, zt), root)
    empty("light_strobe_l", (-(half - .6), yw - .5, zt), root); empty("light_strobe_r", (half - .6, yw - .5, zt), root)
    empty("light_tail", (0, F.ypos(L) - .1, p["cl"] + .33 * p["D"]), root)
    empty("light_beacon_top", (0, F.ypos(L * .46), p["cl"] + p["D"] / 2 + .1), root); empty("light_beacon_bot", (0, F.ypos(L * .46), p["cl"] - p["D"] / 2 - .35), root)
    xl = p["W"] * .62; empty("light_landing_l", (-xl, y0 - xl * sw + .1, p["cl"] - .28 * p["D"]), root); empty("light_landing_r", (xl, y0 - xl * sw + .1, p["cl"] - .28 * p["D"]), root)
    empty("light_taxi", (0, p["wb"] + .25, 1.6), root)
    export(name)


def mats():
    grey = (.80, .81, .82)
    return {
        "livery": material("livery", grey, .28, 0), "livery_plain": material("gear_door", (.70, .71, .72), .4), "wing": material("wing", **T.wing()),
        "dark": material("engine_dark", (.018, .018, .02), .7), "lip": material("intake_lip", (.78, .78, .79), .16, 1), "fan": material("fan_titanium", (.20, .205, .215), .32, .9, double=True),
        "hot": material("exhaust", (.27, .23, .20), .38, .95), "rubber": material("tyre", (.016, .016, .017), .88), "steel": material("gear_steel", (.55, .56, .57), .35, .75),
        "glass": material("cockpit_glass", (.012, .015, .019), .04), "lens": material("lens", (.9, .9, .88), .1),
    }


def c172():
    """Cessna 172S: 8.28 m long, 11.0 m span, 2.72 m high, fixed tricycle gear, strut-braced high wing."""
    reset(); M = mats(); root = empty("c172")
    # stations: y (nose +), half width, bottom z, top z, squareness
    st = [(2.55, .20, .92, 1.36, 2.4), (2.45, .42, .74, 1.50, 2.8), (1.75, .52, .66, 1.58, 3.2), (1.05, .56, .60, 1.66, 3.4), (.55, .57, .58, 2.08, 3.6), (.15, .57, .58, 2.20, 3.8),
          (-1.1, .56, .60, 2.18, 3.6), (-1.9, .45, .72, 1.95, 3.0), (-2.9, .32, .88, 1.70, 2.6), (-4.2, .18, 1.06, 1.54, 2.3), (-5.35, .05, 1.26, 1.46, 2.0)]
    L = 8.0; yn = 2.6
    def pt(s, th, off=0):
        y, hw, z0, z1, q = s; c, h = (z0 + z1) / 2, (z1 - z0) / 2; sn, cs = math.sin(th), math.cos(th)
        k = (abs(sn) ** q + abs(cs) ** q) ** (-1 / q)
        return (-(hw + off) * sn * k, y, c - (h + off) * cs * k)
    def at(y):
        for a, b2 in zip(st, st[1:]):
            if a[0] >= y >= b2[0]:
                t = (a[0] - y) / (a[0] - b2[0]); return tuple(lerp(u, v, t) for u, v in zip(a, b2))
        return st[-1]
    def build(lod):
        b = Builder(); seg = 28 if lod == 0 else 10; ss = st if lod == 0 else st[::2]
        P = [[pt(s, 2 * math.pi * i / seg) for s in ss] for i in range(seg + 1)]
        b.grid(P, M["livery"], [[atlas(FUS, (yn - s[0]) / L, i / seg) for s in ss] for i in range(seg + 1)], flip=True)
        b.face([pt(st[0], 2 * math.pi * i / seg) for i in range(seg)], M["livery"], [atlas(FUS, .005, i / seg) for i in range(seg)])
        n = 7 if lod == 0 else 3
        for sx in (1, -1):
            secs = [dict(le=(sx * x, .62 - max(0, x - 2.6) * .055, 2.16 + x * .030), c=c, tc=.12, up=(0, 1), v=x / 5.5) for x, c in ((0, 1.63), (2.6, 1.63), (5.2, 1.13), (5.5, .8))]
            loft(b, secs, M["livery"], n, lambda *_: PLAIN, flip=sx > 0)
            b.tube((sx * .56, .25, .68), (sx * 2.55, .22, 2.17), .045, M["livery"], seg=6, caps=False)
            loft(b, [dict(le=(sx * x, -4.25 - x * .10, 1.42), c=c, tc=.08, up=(0, 1), v=0) for x, c in ((0, 1.35), (1.72, .85))], M["livery"], n, lambda *_: PLAIN, flip=sx > 0)
        loft(b, [dict(le=(0, y, z), c=c, tc=.08, up=(1, 0), v=v) for y, z, c, v in ((-3.1, 1.52, 2.1, 0), (-4.05, 1.78, 1.28, .2), (-4.75, 2.72, .72, 1))], M["livery"], n,
             lambda x, v, s: atlas(FIN, (-3.1 - (s["le"][1] - x * s["c"])) / 2.45, v), flip=True)
        if lod == 0:                                                # glazing
            def pane(ya, yb, a0, a1, a2, a3):
                for sx in (1, -1):
                    g = [[pt(at(lerp(ya, yb, i / 4)), math.pi - sx * math.radians(lerp(lerp(a0, a1, i / 4), lerp(a2, a3, i / 4), j / 4)), .006) for j in range(5)] for i in range(5)]
                    b.grid(g, M["glass"], flip=sx > 0)
            pane(1.02, .62, 1, 1, 62, 52); pane(.42, -.42, 42, 42, 80, 80); pane(-.52, -1.2, 42, 44, 80, 78); pane(-1.32, -1.85, 24, 26, 66, 60)
        b.revolve([(.34, 0), (.22, .09), (0, .16)], M["livery"], (0, 2.55, 1.16), "y", 12, uv=lambda *_: PLAIN, flip=True)
        return b
    lod0 = build(0).object("LOD0", root); lod1 = build(1).object("LOD1", root)
    for lod, par in ((0, lod0), (1, lod1)):
        g = Builder(); seg = 14 if lod == 0 else 7
        for x, y, r in ((-1.27, 0, .21), (1.27, 0, .21), (0, 1.65, .19)):
            g.tube((x - .08, y, r), (x + .08, y, r), r, M["rubber"], seg=seg)
            if lod == 0: g.revolve([(-.48, .01), (-.2, .13), (.12, .16), (.34, .02)], M["livery_plain"], (x, y - .02, r + .13), "y", 10)
        for s in (-1, 1): g.tube((s * 1.2, 0, .24), (s * .5, .05, .72), .035, M["steel"], seg=6)
        g.tube((0, 1.65, .24), (0, 1.75, .8), .035, M["steel"], seg=6); g.object("gear" if lod == 0 else "gear_lod1", par)
    p = Builder()                                                   # propeller, spun by the app about Y
    for s in (1, -1):
        q = [(s * .1, .02, -.05), (s * .5, .03, -.09), (s * .95, 0, -.05), (s * .95, -.01, .04), (s * .5, -.03, .08), (s * .1, -.02, .05)]
        p.face(q, M["dark"]); p.face(q[::-1], M["dark"])
    p.object("prop", lod0, (0, 2.62, 1.16))
    for nme, l in (("nav_l", (-5.5, .3, 2.33)), ("nav_r", (5.5, .3, 2.33)), ("strobe_l", (-5.5, .1, 2.33)), ("strobe_r", (5.5, .1, 2.33)), ("tail", (0, -5.4, 1.5)), ("beacon_top", (0, -4.9, 2.78)),
                   ("landing_l", (-2.9, .62, 2.2)), ("landing_r", (-2.7, .62, 2.2)), ("taxi", (-2.8, .62, 2.2))): empty("light_" + nme, l, root)
    export("c172")


if __name__ == "__main__":
    want = argv() or [*S, "c172"]
    for k in want: c172() if k == "c172" else airliner(k, S[k])
