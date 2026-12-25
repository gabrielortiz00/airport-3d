"""Apron and airfield furniture: high-mast light, windsock, PAPI unit, edge light, GSE."""
import math, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from common import *


def light_pole():
    reset(); b = Builder()
    steel, lamp, conc = material("galvanised", (.42, .43, .44), .45, .8), material("flood_lens", (.9, .9, .85), .2, emit=(1, .86, .66), emit_strength=1), material("concrete", (.5, .49, .46), .9)
    b.tube((0, 0, 0), (0, 0, .9), .55, conc, seg=14); b.tube((0, 0, .9), (0, 0, 28), .28, steel, .13, seg=12, caps=False)
    b.revolve([(27.2, .15), (27.2, 1.25), (27.35, 1.25), (27.35, .15)], steel, seg=20)
    for i in range(8):
        t = 2 * math.pi * i / 8; x, y = 1.45 * math.cos(t), 1.45 * math.sin(t)
        b.box((x, y, 27.35), (.62, .5, .30), steel, rot=t - math.pi / 2, tilt=.5)
        c = (x + .10 * math.cos(t), y + .10 * math.sin(t), 27.18)
        b.box(c, (.52, .40, .05), lamp, rot=t - math.pi / 2, tilt=.5)
    b.tube((0, 0, 28), (0, 0, 29.6), .025, steel, seg=5)
    b.object("light_pole"); export("light_pole")


def windsock():
    reset(); b = Builder(); s = Builder()
    steel, sock = material("galvanised", (.5, .5, .5), .5, .7), material("sock_fabric", (.90, .22, .03), .8, double=True)
    white = material("sock_white", (.85, .85, .82), .8, double=True)
    b.tube((0, 0, 0), (0, 0, 6.1), .07, steel, .05, seg=10); b.box((0, 0, .1), (.8, .8, .2), steel)
    root = empty("windsock"); b.object("mast", root)
    pivot = empty("sock_pivot", (0, 0, 6.0), root)              # +Y = downwind; the app yaws this node
    s.tube((0, 0, -.05), (0, .35, 0), .02, steel, seg=6)
    n, L = 15, 3.6
    for k in range(5):
        P = []
        for i in range(21):
            t = 2 * math.pi * i / 20
            P.append([(math.cos(t) * (.46 - .24 * y / L), .3 + y, math.sin(t) * (.46 - .24 * y / L) - .05 * (y / L) ** 2 * 6) for y in [L * (k + j / 4) / 5 for j in range(5)]])
        s.grid(P, white if k % 2 else sock)
    s.object("sock", pivot); export("windsock")


def papi():
    reset(); b = Builder()
    body, lens, leg = material("papi_orange", (.80, .20, .03), .5), material("papi_lens", (.05, .05, .06), .08), material("steel", (.45, .45, .46), .5, .7)
    b.box((0, 0, .62), (.95, 1.25, .34), body); b.box((0, .66, .62), (.86, .10, .26), leg); b.box((0, .72, .62), (.78, .02, .16), lens)
    for x in (-.36, .36):
        for y in (-.45, .45): b.tube((x, y, 0), (x, y, .46), .028, leg, seg=8); b.tube((x, y, .10), (x, y, .16), .05, body, seg=8)
    b.box((0, 0, .03), (1.5, 1.7, .06), material("concrete", (.5, .49, .46), .9)); b.object("papi_unit"); export("papi")


def edge_light():
    reset(); b = Builder()
    y, g = material("fixture_yellow", (.62, .40, .05), .55, .2), material("fixture_glass", (.75, .78, .80), .08)
    b.tube((0, 0, 0), (0, 0, .05), .13, y, seg=8); b.tube((0, 0, .05), (0, 0, .27), .028, y, seg=6, caps=False); b.tube((0, 0, .27), (0, 0, .32), .07, y, seg=8)
    b.revolve([(.32, .06), (.40, .055), (.44, .03), (.45, 0)], g, seg=8); b.object("edge_light"); export("edge_light")


def gse():
    """Baggage tractor + two carts, belt loader and a pushback tug, as separate nodes."""
    reset()
    white, dark, glass = material("gse_white", (.74, .75, .75), .4), material("rubber", (.02, .02, .02), .9), material("gse_glass", (.03, .04, .05), .06)
    yel, steel, blue = material("gse_yellow", (.80, .50, .04), .45), material("steel", (.35, .35, .36), .5, .6), material("gse_blue", (.03, .08, .25), .4)
    def wheels(b, xs, ys, r=.33, w=.24):
        for x in xs:
            for y in ys: b.tube((x - w / 2, y, r), (x + w / 2, y, r), r, dark, seg=12)
    b = Builder()
    b.box((0, 0, .75), (1.5, 2.9, .6), white); b.box((0, -.2, 1.3), (1.4, .9, .5), dark); b.box((0, -.2, 1.95), (1.5, 1.3, .06), white)
    for x in (-.68, .68):
        for y in (-.8, .4): b.tube((x, y, 1.0), (x, y, 1.95), .03, dark, seg=5)
    wheels(b, (-.65, .65), (-1, 1))
    for k in (1, 2):
        y = -1.2 - k * 3.4
        b.box((0, y, .55), (1.6, 2.7, .12), steel); b.box((0, y, 2.0), (1.65, 2.75, .06), blue); b.box((0, y - 1.32, 1.3), (1.6, .05, 1.4), blue); b.box((0, y + 1.32, 1.3), (1.6, .05, 1.4), blue)
        b.box((0, y, 1.0), (1.3, 2.2, .8), dark); wheels(b, (-.65, .65), (y - .9, y + .9), .24, .16); b.tube((0, y + 1.35, .45), (0, y + 2.2, .45), .04, steel, seg=6)
    b.object("baggage_train")
    b = Builder(); b.box((0, 0, .7), (2.0, 5.6, .7), white); b.box((-.5, -1.2, 1.25), (.9, 1.3, .5), dark); wheels(b, (-.85, .85), (-1.9, 1.9), .4, .3)
    b.tube((.45, -3.2, 1.0), (.45, 3.6, 2.6), .1, steel, seg=6); b.box((.45, .2, 1.85), (.95, 7.2, .14), dark, tilt=.23); b.object("belt_loader")
    b = Builder(); b.box((0, 0, .85), (2.6, 5.4, .75), yel); b.box((0, 1.3, 1.65), (2.1, 1.5, .9), glass); b.box((0, 1.3, 2.13), (2.2, 1.6, .08), yel); wheels(b, (-1.1, 1.1), (-1.7, 1.7), .55, .42); b.object("pushback_tug")
    export("gse")


if __name__ == "__main__":
    light_pole(); windsock(); papi(); edge_light(); gse()
