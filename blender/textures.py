"""Procedural PBR texture sets, written as numpy arrays into packed Blender images."""
import math
import bpy
import numpy as np


def image(name, arr, srgb=True):
    """arr: HxWx3 in 0..1, row 0 = TOP of the picture."""
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(arr[::-1], 0, 1)
    img.pixels.foreach_set(px.ravel()); img.update(); img.pack()
    return img


def noise(w, h, cells=8, octaves=5, seed=0, gain=.5):
    """Tileable value-noise fBm in 0..1."""
    rng = np.random.default_rng(seed); out = np.zeros((h, w)); amp, tot = 1.0, 0.0
    for o in range(octaves):
        c = cells * 2 ** o
        if c > min(w, h): break
        g = rng.random((c, c))
        y, x = np.arange(h) * c / h, np.arange(w) * c / w
        yi, xi = y.astype(int), x.astype(int)
        fy, fx = (y - yi)[:, None], (x - xi)[None, :]
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a, b = g[yi % c][:, xi % c], g[yi % c][:, (xi + 1) % c]
        d, e = g[(yi + 1) % c][:, xi % c], g[(yi + 1) % c][:, (xi + 1) % c]
        out += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy)
        tot += amp; amp *= gain
    return out / tot


def normal_from(height, strength=2.0):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * .5 + .5


def rgb(h, w, c):
    return np.ones((h, w, 3)) * np.array(c)


def orm(rough, metal):
    return np.dstack([np.ones_like(rough), rough, metal])


def tex_set(name, col, rough, metal, height, emit=None, ns=2.0):
    out = {"base": image(name + "_col", col), "orm": image(name + "_orm", orm(rough, metal), False),
           "normal": image(name + "_nrm", normal_from(height, ns), False)}
    if emit is not None: out["emit_tex"] = image(name + "_emit", emit)
    return out


def board_concrete(name="pylon", tint=(.70, .62, .49)):
    """Sand-coloured slip-formed concrete: one tile = one 5.4 m pour with a joint and streaks."""
    h, w = 512, 1024
    n, fine = noise(w, h, 6, 6, 1), noise(w, h, 64, 3, 2)
    streak = np.repeat(noise(w, 8, 8, 1, 3)[:1], h, 0)
    streak = (streak + np.repeat(noise(w, 64, 32, 2, 4)[:1], h, 0)) / 2
    y = np.linspace(0, 1, h)[:, None]
    v = .80 + .22 * (n - .5) + .10 * (fine - .5) + .16 * (streak - .5) * (1 - .4 * y)
    joint = np.exp(-((y - .012) / .006) ** 2) * np.ones((1, w))
    v = v - .34 * joint - .07 * np.exp(-((y - .03) / .03) ** 2)
    col = rgb(h, w, tint) * v[..., None] * 1.18
    return tex_set(name, col, .82 + .1 * (fine - .5), np.zeros((h, w)), n * .3 + fine * .25 - joint * 1.2, ns=2.2)


def facade(name, kind, seed=0):
    """Full-height facade tile. Terminal: 12 m wide x building height; others noted inline."""
    h, w = 512, 512
    rng = np.random.default_rng(seed)
    n, f = noise(w, h, 5, 5, seed + 10), noise(w, h, 48, 3, seed + 11)
    X, Y = np.meshgrid(np.arange(w), np.arange(h))
    met = np.zeros((h, w)); rough = np.full((h, w), .6); hgt = n * .1; em = np.zeros((h, w, 3))

    def glass(m, cell, lit=.55):
        nonlocal col, rough, met, hgt
        cw, ch = cell
        r = rng.random((h // ch + 2, w // cw + 2))[Y // ch, X // cw]
        tone = np.array([.10, .15, .18]) * (.75 + .5 * r[..., None])
        col = np.where(m[..., None], tone, col)
        rough = np.where(m, .08, rough); met = np.where(m, .25, met); hgt = np.where(m, -.6, hgt)
        warm = np.array([1.0, .80, .55]) * (r[..., None] < lit) * (.35 + .65 * r[..., None] / lit)
        em[:] = np.where(m[..., None], warm, em)

    if kind == "terminal":
        col = rgb(h, w, (.74, .75, .75)) * (.94 + .12 * n)[..., None]
        base = Y > h * .68                                     # ramp level: concrete, doors, belt openings
        col = np.where(base[..., None], np.array([.46, .45, .43]) * (.8 + .4 * n)[..., None], col)
        door = base & (Y > h * .75) & ((X // 128) % 2 == 0) & (X % 128 > 18) & (X % 128 < 108)
        col = np.where(door[..., None], np.array([.13, .14, .15]), col); hgt = np.where(door, -.8, hgt)
        win = (Y > h * .16) & (Y < h * .60) & (X % 64 > 3) & (((Y - int(h * .16)) % 75) > 3)
        glass(win, (64, 75), .7)
        seam = (~win) & (~base) & ((X % 128 < 2) | (np.abs(Y - h * .08) < 1.2))
        col = np.where(seam[..., None], col * .6, col); hgt = np.where(seam, -.5, hgt)
        rough = np.where((~win) & (~base), .38, rough); met = np.where((~win) & (~base), .35, met)
        fascia = (Y > h * .62) & (Y < h * .68)
        col = np.where(fascia[..., None], np.array([.25, .27, .29]), col)
    elif kind == "parking":                                    # one 3.5 m deck x 9 m bay
        col = rgb(h, w, (.66, .63, .57)) * (.85 + .3 * n)[..., None]
        op = (Y < h * .56) & (X > 34)
        depth = np.clip(Y / (h * .56), 0, 1)
        col = np.where(op[..., None], np.array([.09, .085, .08]) * (.6 + 1.0 * depth[..., None]), col)
        hgt = np.where(op, -1, hgt); em = np.where(op[..., None], np.array([1, .82, .55]) * .16 * (1 - depth[..., None]), em)
        rough[:] = .85
    elif kind == "hangar":                                     # 8 m ribbed metal bay
        rib = .5 + .5 * np.sin(X / w * 2 * math.pi * 32)
        col = rgb(h, w, (.72, .74, .76)) * (.80 + .16 * rib + .12 * (n - .5))[..., None]
        band = Y < h * .1
        col = np.where(band[..., None], np.array([.12, .2, .36]), col)
        hgt = rib * .8; rough[:] = .45; met[:] = .4
    elif kind == "tower_office":                               # dark curtain strip, 1.45 m module
        col = rgb(h, w, (.10, .085, .08)); win = (X % 128 > 10) & (Y > 26) & (Y < h - 26)
        glass(win, (128, 512), .5)
        blind = win & (rng.random(8)[(X // 128) % 8] > .55) & (Y < h * .55)
        col = np.where(blind[..., None], np.array([.50, .47, .42]), col); rough = np.where(blind, .5, rough)
    else:                                                      # office / other: one 3.6 m floor x 7.2 m
        tints = [(.55, .33, .25), (.68, .64, .57), (.55, .56, .57)]
        col = rgb(h, w, tints[seed % 3]) * (.85 + .3 * n)[..., None]
        if seed % 3 == 0:
            mort = (Y % 16 < 2) | ((X + (Y // 16 % 2) * 16) % 32 < 2)
            col = np.where(mort[..., None], col * .8 + .1, col); hgt = np.where(mort, -.2, hgt)
        win = (X % 128 > 28) & (X % 128 < 104) & (Y > 110) & (Y < 390)
        glass(win, (128, 512), .4); rough = np.where(win, .1, .8)
    return tex_set(name, col, rough + .06 * (f - .5), met, hgt, em, 1.6)


def corrugated(name="jetbridge"):
    h, w = 256, 512
    X, Y = np.meshgrid(np.arange(w), np.arange(h))
    n = noise(w, h, 4, 5, 5); rib = np.clip(np.sin(X / w * 2 * math.pi * 24) * 2, -1, 1) * .5 + .5
    col = rgb(h, w, (.72, .73, .73)) * (.82 + .1 * rib + .2 * (n - .5))[..., None]
    return tex_set(name, col, .5 + .2 * (n - .5), np.full((h, w), .25), rib, ns=1.5)


def wing(name="wing"):
    """u across 0..1 = leading edge -> trailing edge, v = root -> tip. Same art for top and bottom."""
    h, w = 1024, 512
    X, Y = np.meshgrid(np.arange(w) / w, np.arange(h) / h)
    n, f = noise(w, h, 5, 5, 21), noise(w, h, 32, 3, 22)
    col = rgb(h, w, (.60, .62, .64)) * (.93 + .10 * n + .05 * f)[..., None]
    rough = .42 + .15 * (n - .5); met = np.full((h, w), .25); hgt = np.zeros((h, w))
    le = X < .085
    col = np.where(le[..., None], np.array([.80, .81, .82]), col); rough = np.where(le, .2, rough); met = np.where(le, .85, met)
    ln = np.abs(X - .085) < .0028
    span = 1 - Y                                               # row 0 is the tip
    flap = (X > .74) & (span < .70); ail = (X > .77) & (span > .73) & (span < .95)
    sp = (X > .60) & (X < .735) & (span > .12) & (span < .68)
    col = np.where((flap | ail)[..., None], col * .93, col); col = np.where(sp[..., None], col * 1.05, col)
    for edge in [np.abs(X - .74) < .003, (np.abs(span - .36) < .0015) & (X > .74), (np.abs(span - .70) < .0015) & (X > .6),
                 (np.abs(X - .60) < .0022) & (span > .12) & (span < .68), (np.abs(span - .95) < .0015) & (X > .77),
                 (np.abs(span - .73) < .0015) & (X > .77)] + [(np.abs(span - s) < .0012) & sp for s in (.12, .23, .34, .45, .57, .68)]:
        ln |= edge
    ln2 = (np.abs((span * 14) % 1 - .5) < .008) | (np.abs(X - .33) < .0018)
    col = np.where(ln[..., None], col * .38, col); col = np.where((ln2 & ~ln)[..., None], col * .85, col)
    return tex_set(name, col, rough, met, hgt - ln * 1.0 - ln2 * .3, ns=1.0)


def radar_screen(name="scope", seed=0):
    """Terminal radar style display: range rings, video map, data tags."""
    n = 512; rng = np.random.default_rng(seed)
    X, Y = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n)); R = np.hypot(X, Y)
    a = np.zeros((n, n, 3)); a[...] = (.004, .010, .018)
    for r in (.25, .5, .75, 1.0): a[np.abs(R - r) < .0022] = (.03, .13, .14)
    for ang in (19.7, 76.6, 135.2):
        t = math.radians(ang); d = np.abs(X * math.cos(t) + Y * math.sin(t)); s = X * math.sin(t) - Y * math.cos(t)
        a[(d < .004) & (np.abs(s) < .07)] = (.5, .55, .55)
        a[(d < .0018) & (np.abs(s) > .07) & (np.abs(s) < .6) & ((s * 25).astype(int) % 2 == 0)] = (.06, .22, .22)
    for _ in range(15):
        x, y = (rng.random(2) * 1.7 - .85); px, py = int((x + 1) / 2 * n), int((y + 1) / 2 * n)
        a[py - 3:py + 3, px - 3:px + 3] = (.2, 1, .45)
        for row in range(2):
            for c in range(7):
                if rng.random() > .2:
                    yy, xx = py - 16 + row * 8, px + 9 + c * 5
                    if 0 < yy < n - 6 and xx < n - 5: a[yy:yy + 5, xx:xx + 3] = (.15, .8, .35)
    return image(name, a)


def text_screen(name="wxscreen", seed=1):
    n = 256; rng = np.random.default_rng(seed); a = np.zeros((n, n, 3)); a[...] = (.01, .015, .03)
    a[:22] = (.05, .16, .34)
    for r in range(13):
        c = [(.9, .9, .85), (.3, .85, .5), (.95, .7, .2)][rng.integers(3)]
        x = 10
        while x < 236:
            w = int(rng.integers(8, 34)); a[34 + r * 17:41 + r * 17, x:x + w] = np.array(c) * .75; x += w + 7
            if rng.random() > .8: break
    return image(name, a)


def carpet(name="carpet"):
    n = noise(256, 256, 64, 2, 8)
    return tex_set(name, rgb(256, 256, (.13, .145, .17)) * (.7 + .6 * n)[..., None], np.full((256, 256), .95), np.zeros((256, 256)), n)
