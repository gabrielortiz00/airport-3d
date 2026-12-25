"""Shared helpers for the headless Blender asset pipeline.

Blender axes used everywhere: +X east/right, +Y north/forward, +Z up, 1 unit = 1 m.
The glTF exporter maps that to the app's axes: x = X, y = Z, z = -Y.
"""
import math, pathlib, sys
import bpy
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS = ROOT / "public/models"
DATA = ROOT / "public/data/kbos.json"


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color=(.8, .8, .8), rough=.6, metal=0.0, alpha=1.0, emit=None, emit_strength=1.0,
             base=None, orm=None, normal=None, emit_tex=None, normal_strength=1.0, double=False):
    """Principled material; `base`, `orm` (G=roughness, B=metal), `normal`, `emit_tex` are images."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m.use_backface_culling = not double

    def tex(img, data=False):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        if data: img.colorspace_settings.name = "Non-Color"
        return n
    if base: nt.links.new(tex(base).outputs["Color"], b.inputs["Base Color"])
    if orm:
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex(orm, True).outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    if normal:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex(normal, True).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if emit or emit_tex:
        b.inputs["Emission Color"].default_value = (*(emit or (1, 1, 1)), 1)
        b.inputs["Emission Strength"].default_value = emit_strength
        if emit_tex: nt.links.new(tex(emit_tex).outputs["Color"], b.inputs["Emission Color"])
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    return m


class Builder:
    """Accumulates faces per material and emits one mesh object with one slot per material."""

    def __init__(self):
        self.v, self.f, self.uv, self.mi, self.smooth, self.mats = [], [], [], [], [], []

    def slot(self, mat):
        if mat not in self.mats: self.mats.append(mat)
        return self.mats.index(mat)

    def face(self, pts, mat, uvs=None, smooth=False):
        i = len(self.v)
        self.v += [tuple(p) for p in pts]
        self.f.append(tuple(range(i, i + len(pts))))
        self.uv.append(uvs or [(0, 0)] * len(pts))
        self.mi.append(self.slot(mat)); self.smooth.append(smooth)

    def grid(self, P, mat, uv=None, smooth=True, flip=False, close_u=False):
        """P[i][j] -> points; shares vertices so smooth normals work. uv[i][j] optional."""
        n, m = len(P), len(P[0])
        base = len(self.v)
        for row in P: self.v += [tuple(p) for p in row]
        s = self.slot(mat)
        for i in range(n if close_u else n - 1):
            for j in range(m - 1):
                a, b = (i, j), ((i + 1) % n, j)
                c, d = ((i + 1) % n, j + 1), (i, j + 1)
                q = [a, b, c, d]
                if flip: q.reverse()
                self.f.append(tuple(base + x * m + y for x, y in q))
                self.uv.append([uv[x][y] if uv else (0, 0) for x, y in q])
                self.mi.append(s); self.smooth.append(smooth)

    def box(self, c, size, mat, rot=0.0, uvscale=1.0, tilt=0.0, skip=()):
        """Box centred at c; rot = yaw about Z (radians), tilt about local X."""
        x, y, z = (s / 2 for s in size)
        cr, sr, ct, st = math.cos(rot), math.sin(rot), math.cos(tilt), math.sin(tilt)
        def T(p):
            py, pz = p[1] * ct - p[2] * st, p[1] * st + p[2] * ct
            return (c[0] + p[0] * cr - py * sr, c[1] + p[0] * sr + py * cr, c[2] + pz)
        F = {
            "-y": [(-x, -y, -z), (x, -y, -z), (x, -y, z), (-x, -y, z)], "+x": [(x, -y, -z), (x, y, -z), (x, y, z), (x, -y, z)],
            "+y": [(x, y, -z), (-x, y, -z), (-x, y, z), (x, y, z)], "-x": [(-x, y, -z), (-x, -y, -z), (-x, -y, z), (-x, y, z)],
            "+z": [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)], "-z": [(-x, y, -z), (x, y, -z), (x, -y, -z), (-x, -y, -z)]}
        for k, q in F.items():
            if k in skip: continue
            w, h = math.dist(q[0], q[1]) * uvscale, math.dist(q[1], q[2]) * uvscale
            self.face([T(p) for p in q], mat, [(0, 0), (w, 0), (w, h), (0, h)])

    def tube(self, a, b, r0, mat, r1=None, seg=10, caps=True):
        a, b = np.array(a, float), np.array(b, float)
        r1 = r0 if r1 is None else r1
        d = b - a; L = np.linalg.norm(d); d = d / L
        u = np.cross(d, (0, 0, 1) if abs(d[2]) < .9 else (1, 0, 0)); u /= np.linalg.norm(u); w = np.cross(d, u)
        ang = [2 * math.pi * i / seg for i in range(seg + 1)]
        ring = lambda c, r: [c + (u * math.cos(t) + w * math.sin(t)) * r for t in ang]
        A, B = ring(a, r0), ring(b, r1)
        uv = [[(i / seg, 0), (i / seg, L)] for i in range(seg + 1)]
        self.grid([[A[i], B[i]] for i in range(seg + 1)], mat, uv)
        if caps:
            self.face(A[:-1][::-1], mat); self.face(B[:-1], mat)

    def revolve(self, prof, mat, c=(0, 0, 0), axis="z", seg=24, uv=None, flip=False, sx=1.0, sy=1.0):
        """prof: [(axial, radius)], revolved about z (or y, pointing +Y)."""
        P, U = [], []
        for i in range(seg + 1):
            t = 2 * math.pi * i / seg
            row = []
            for h, r in prof:
                x, y = math.cos(t) * r * sx, math.sin(t) * r * sy
                row.append((c[0] + x, c[1] + y, c[2] + h) if axis == "z" else (c[0] - x, c[1] + h, c[2] + y))
            P.append(row)
            U.append([uv(i / seg, j, h) if uv else (i / seg, h) for j, (h, r) in enumerate(prof)])
        self.grid(P, mat, U, flip=flip)

    def object(self, name, parent=None, loc=None, merge=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        for m in self.mats: me.materials.append(m)
        me.polygons.foreach_set("material_index", self.mi)
        me.polygons.foreach_set("use_smooth", self.smooth)
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", [c for f in self.uv for uv in f for c in uv])
        me.validate(); me.update()
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        if parent: o.parent = parent
        if loc: o.location = loc
        return o


def empty(name, loc=(0, 0, 0), parent=None, rot=0.0):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (0, 0, rot)
    if parent: o.parent = parent
    return o


def export(name):
    MODELS.mkdir(parents=True, exist_ok=True)
    path = MODELS / f"{name}.glb"
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_yup=True, export_apply=True,
                              export_image_format="JPEG", export_jpeg_quality=86, export_animations=False,
                              export_cameras=False, export_lights=False)
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
    print(f"[model] {name}.glb {path.stat().st_size / 1024:.0f} KB, {tris} tris")


def argv():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
