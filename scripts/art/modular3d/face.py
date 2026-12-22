"""Head surface and the parametric face (eyes, lashes, brows, mouth).

The head is an analytic surface, so any 2D drawing (x, z) can be laid on the front of the
face. Every facial part is described by a few curves; an expression is the same part with
other curves, exported as a blendshape. Vertices also carry how far each blendshape moves
them in the 2D plane, so the eye/mouth shader keeps the iris and tongue undistorted
while the lids move over them:

  UV0 = rest (a, b)   UV1 = delta of shape 0   UV2 = shape 1   UV3 = shape 2 ...
  (scaled by FACE_UV_SCALE, offset 0.5)        COLOR.r = 1 left side, 0 right side
"""
from __future__ import annotations

import math

import bmesh
import bpy

from mathutils import Matrix

from common import SIDES, V, catmull, interp, join, link, loft, material, mesh_obj, rigid, set_mat, smoothstep

# The surface is traced from the reference sheet: contour pixels (row, half width without
# ears, front and back of the profile) of the front and side drawings, 752 px = 1.25 m.
PX = 1.25 / 752


def px_z(row):
    return (770 - row) * PX


HEAD_PX = [
    (17.5, 0, 800, 800), (19, 30, 782, 818), (22, 45, 763, 838), (30, 68, 738, 863), (42, 89, 715, 886),
    (54, 103, 699, 902), (66, 112.5, 687, 913), (78, 119.5, 678, 922), (90, 125.5, 671, 929), (102, 129, 666, 934),
    (114, 132, 662, 938), (126, 133, 659, 941), (138, 134, 657, 943), (150, 133, 657, 944), (162, 132, 658, 944),
    (174, 130, 660, 943), (186, 126, 663, 941), (198, 122, 666, 938), (210, 117, 668.5, 933), (222, 112, 672, 928),
    (234, 107.5, 673.5, 921), (246, 103, 675, 911), (258, 98, 677, 898), (266, 93, 681, 887), (274, 85, 684, 873),
    (282, 71, 689, 852), (288, 49, 694, 832), (292, 27, 706, 812), (294, 0, 762, 762),
]
SIDE_X0 = 797  # profile pixel column of y = 0
HC = V((0.0, 0.005, (px_z(17.5) + px_z(294)) / 2))  # head centre
HZ = (px_z(17.5) - px_z(294)) / 2
P = 2.15  # cross-section: a little squarer than a circle
FACE_UV_SCALE = 4.0

EYE_PX = (406.4, 212.9)  # reference pixel of the eye centre; the head axis is column 348
EYE_C = ((EYE_PX[0] - 348) * PX, px_z(EYE_PX[1]))
MOUTH_C = (0.0, px_z(263))
BROW_C = (0.098, px_z(147))


def _knots():
    ks = []
    for row, w, f, b in HEAD_PX:
        phi = math.acos(max(-1.0, min(1.0, (px_z(row) - HC.z) / HZ)))
        ks.append((phi, w * PX, (b - f) / 2 * PX, ((f + b) / 2 - SIDE_X0) * PX))
    first, last = ks[:4], ks[-4:]
    # mirrored over the poles, so the surface closes round instead of with a pinch
    return ([(-p, -w, -h, m) for p, w, h, m in reversed(first[1:])] + ks
            + [(2 * math.pi - p, -w, -h, m) for p, w, h, m in reversed(last[:-1])])


_K = _knots()
_W, _H, _M = ([(k[0], k[i]) for k in _K] for i in (1, 2, 3))
_CACHE = {}


def cross_p(t):
    """Cross-section exponent at height t: squarer at the cheeks, so they stay full in 3/4."""
    z = HC.z + t * HZ
    return P + 0.55 * smoothstep(px_z(225), px_z(258), z) * smoothstep(px_z(293), px_z(275), z)


def extents(t):
    """Half width, half depth and depth centre of the head at height t (-1 chin .. 1 crown)."""
    key = round(t, 5)
    if key not in _CACHE:
        phi = math.acos(max(-1.0, min(1.0, t)))
        _CACHE[key] = (max(1e-5, interp(_W, phi)), max(1e-5, interp(_H, phi)), interp(_M, phi))
    return _CACHE[key]


def nose(x, z):
    """Relief of the middle of the face: tip of the nose and the soft bridge between the eyes."""
    tip = 0.0085 * math.exp(-((x / 0.015) ** 2) - ((z - px_z(241)) / (0.013 if z > px_z(241) else 0.008)) ** 2)
    bridge = 0.0085 * math.exp(-((x / 0.040) ** 2) - ((z - px_z(222)) / 0.020) ** 2)
    return tip - bridge


# Depth of the eye plane at each distance from the middle. The three heads of the sheet do not
# agree in 3D (the profile alone would turn the eyes 40 degrees sideways and hide the far one
# in 3/4), so depth comes from the profile and the slope from the 3/4 head: there the far iris
# keeps 74% of its width and the near one 110% at about 31 degrees, a slope of 0.25 to 0.45.
EYE_PLANE = [(0.030, -0.180), (0.055, -0.172), (0.100, -0.158), (0.138, -0.140), (0.160, -0.122), (0.198, -0.086)]


def eye_plane(x):
    x = abs(x)
    pts = EYE_PLANE
    i = next((i for i in range(1, len(pts) - 1) if x < pts[i][0]), len(pts) - 1)
    (x0, y0), (x1, y1) = pts[i - 1], pts[i]
    return y0 + (y1 - y0) * (x - x0) / (x1 - x0)


def _pushed(x, z, y):
    k = smoothstep(px_z(98), px_z(204), z) * smoothstep(px_z(286), px_z(236), z) * min(1.0, x / 0.056)
    d = eye_plane(x) - y
    skin = y + 0.5 * (d + math.sqrt(d * d + 0.004 ** 2)) * k * (1 - smoothstep(0.150, 0.184, x))
    return skin, y + d * k


def relief(x, z, y, drawing=False):
    """Depth of the face at (x, z), from the depth y of the plain head."""
    ax = abs(x)
    skin, plane = _pushed(ax, z, y)
    w, h, m = extents((z - HC.z) / HZ)
    p = cross_p((z - HC.z) / HZ)
    # going outwards the face always turns further back: nothing folds over in a side view
    for i in range(1, 16):
        q = ax * i / 16
        if q < w:
            skin = max(skin, _pushed(q, z, m - h * (1 - (q / w) ** p) ** (1 / p))[0] + 0.20 * (ax - q))
    return (min(skin, plane) if drawing else skin) - nose(x, z)


def head_point(ang, t, off=0.0):
    """ang: 0 = front, +90 = left side (+X); t in -1..1 (chin..crown); off = metres outwards."""
    w, h, m = extents(t)
    s, c = math.sin(ang), math.cos(ang)
    e = cross_p(t)
    p = V((math.copysign(abs(s) ** (2 / e), s) * w, m - math.copysign(abs(c) ** (2 / e), c) * h, HC.z + t * HZ))
    n = head_normal(p) if off else None
    if c > 0:
        p.y = relief(p.x, p.z, p.y)
    return p + n * off if off else p


def head_normal(p):
    t = max(-0.9995, min(0.9995, (p.z - HC.z) / HZ))

    def f(u):
        w, h, m = extents(u)
        q = cross_p(u)
        return (abs(p.x) / w) ** q + (abs(p.y - m) / h) ** q

    w, h, m = extents(t)
    q = cross_p(t)
    e = 0.004
    n = V((math.copysign(q * (abs(p.x) / w) ** (q - 1) / w, p.x), math.copysign(q * (abs(p.y - m) / h) ** (q - 1) / h, p.y - m),
           (f(min(0.9999, t + e)) - f(max(-0.9999, t - e))) / (2 * e * HZ)))
    return n.normalized() if n.length > 1e-9 else V((0, 0, 1 if t > 0 else -1))


def on_face(x, z, off=0.0):
    """The point of the face front at (x, z), pushed `off` metres towards the viewer."""
    t = max(-0.999, min(0.999, (z - HC.z) / HZ))
    w, h, m = extents(t)
    # near the outline the drawing leaves the skin on a straight line (lash tips) instead of
    # being stretched round the side of the head
    edge = 0.84 * w
    q = cross_p(t)
    k = max(0.0, 1 - min(abs(x), edge) ** q / w ** q) ** (1 / q)
    p = V((math.copysign(min(abs(x), edge), x), m - h * k, z))
    n = head_normal(p)
    p.y += max(0.0, abs(x) - edge) * 0.75
    p.x = x
    p.y = relief(x, z, p.y, True)
    return p + (n * 0.5 + V((0, -0.5, 0))).normalized() * off


def build_head():
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=19, use_grid_fill=True)
    for v in bm.verts:
        c = v.co
        # equal-angle cube sphere: no poles, even quads
        q = V([math.tan(a * math.pi / 4) for a in c]).normalized()
        v.co = head_point(math.atan2(q.x, -q.y), q.z)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    head = mesh_obj("Head", bm)
    parts = [head]
    n_head = len(head.data.vertices)
    for _tag, s in SIDES:
        parts.append(build_ear(s))
    for ob in parts:
        me = ob.data
        uv = me.uv_layers.new(name="UVMap")
        for lp in me.loops:
            if ob is not head:
                q = ob["ear_uv"][lp.vertex_index * 2:lp.vertex_index * 2 + 2]
                uv.data[lp.index].uv = (0.5 + q[0] * 0.4, 0.5 + q[1] * 0.4)
                continue
            co = me.vertices[lp.vertex_index].co
            # planar front/back layout: makeup and blush are painted in face metres
            uv.data[lp.index].uv = (0.5 + co.x, co.z - 0.5)
        reg = me.uv_layers.new(name="Region")
        r = 14.5 if ob is head else 15.5
        for lp in me.loops:
            front = 0.0 if ob is head and me.vertices[lp.vertex_index].co.y > HC.y else 1.0
            reg.data[lp.index].uv = (r / 16.0, front)
        set_mat(ob, material("Skin", "ffe3d6"))
    ob = join(parts, "Head")
    # shade the face as one round volume: sockets, bridge and jaw would draw dirty bands
    normals = []
    for v, n in zip(ob.data.vertices, [v.normal.copy() for v in ob.data.vertices]):
        if v.index < n_head:
            q = v.co - V((0, HC.y, HC.z - 0.01))
            n = V((q.x / 0.222 ** 2, q.y / 0.238 ** 2, q.z / 0.25 ** 2)).normalized()
        normals.append(n)
    ob.data.normals_split_custom_set_from_vertices(normals)
    return rigid(ob, "head")


EAR_PX = (831, 235, 28.5, 33)  # centre and half size of the ear in the profile drawing


def build_ear(s):
    """A shell traced from the profile: the front edge runs into the cheek, the back edge
    stands out with a rolled rim. The folds inside are drawn by the skin shader (UV = -1..1
    of the ear, y towards the back)."""
    cx, cz, rx, rz = EAR_PX
    seg = 36
    # ear radius, height of the shell there (metres, outwards)
    prof = [(0.34, -0.075), (0.46, -0.034), (0.82, -0.014), (0.97, -0.007), (1.0, -0.001), (0.975, 0.004), (0.92, 0.005), (0.85, 0.003),
            (0.74, 0.0), (0.55, -0.002), (0.32, -0.003), (0.12, -0.003)]
    rings = []
    for r, h in prof:
        ring = []
        for k in range(seg):
            a = math.tau * k / seg
            y, z = math.cos(a), math.sin(a)
            # the lower half sweeps forwards into the lobe
            back = 1 - 0.20 * max(0.0, -z) ** 1.5
            # the rim melts into the cheek in front
            sink = 0.009 * smoothstep(0.15, -0.75, y) * smoothstep(0.5, 0.85, r)
            ring.append(V((s * (h - sink), (y * back - 0.16 * max(0.0, -z) ** 2) * r * rx * PX, z * r * rz * PX)))
        rings.append(ring)
    ob = loft("ear", rings, True, True, True)
    ob["ear_uv"] = [c for v in ob.data.vertices for c in (v.co.y / (rx * PX), v.co.z / (rz * PX))]
    # hinged on its front edge: flat on the head there, open towards the back
    hinge = Matrix.Translation(V((0, -rx * PX, 0)))
    ob.data.transform(hinge.inverted())
    ob.data.transform(Matrix.Rotation(s * math.radians(16), 4, "Y"))
    ob.data.transform(Matrix.Rotation(s * math.radians(-33), 4, "Z"))
    ob.data.transform(Matrix.Translation(V((s * EAR_X, (cx - SIDE_X0 - 25) * PX, px_z(cz)))))
    return ob


EAR_X = 0.171


# ------------------------------------------------------------------ curve parts
class Part:
    """A facial strip: `fn(shape) -> [[(a, b), ...] rows]` in the 2D plane of the part."""

    def __init__(self, name, mat, rows_fn, shapes, center, mirror=True, off=0.0012, a_scale=1.0):
        self.name, self.mat, self.fn, self.shapes = name, mat, rows_fn, shapes
        self.center, self.mirror, self.off = center, mirror, off

    def build(self):
        sides = SIDES if self.mirror else (("C", 1),)
        cx, cz = self.center
        rows = self.fn("basis")
        nr, nc = len(rows), len(rows[0])
        verts, faces, info = [], [], []
        for _tag, s in sides:
            base = len(verts)
            for i in range(nr):
                for j in range(nc):
                    a, b = rows[i][j]
                    verts.append(on_face(s * (cx + a), cz + b, self.off))
                    info.append((s, i, j))
            for i in range(nr - 1):
                for j in range(nc - 1):
                    q = [base + i * nc + j, base + i * nc + j + 1, base + (i + 1) * nc + j + 1, base + (i + 1) * nc + j]
                    faces.append(q if s == 1 else list(reversed(q)))
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(v) for v in verts], [], faces)
        # face the viewer
        me.update()
        if me.polygons[len(faces) // 4].normal.y > 0:
            me.flip_normals()
        ob = link(bpy.data.objects.new(self.name, me))
        me.materials.append(self.mat)
        for p in me.polygons:
            p.use_smooth = True
        shapes = {k: self.fn(k) for k in self.shapes}

        def layer(name, fn):
            lay = me.uv_layers.new(name=name)
            for lp in me.loops:
                a, b = fn(*info[lp.vertex_index])
                lay.data[lp.index].uv = (0.5 + a * FACE_UV_SCALE, 0.5 + b * FACE_UV_SCALE)

        layer("UVMap", lambda s, i, j: rows[i][j])
        for k in self.shapes:
            layer("d_" + k, lambda s, i, j, k=k: (shapes[k][i][j][0] - rows[i][j][0], shapes[k][i][j][1] - rows[i][j][1]))
        col = me.color_attributes.new("Side", "BYTE_COLOR", "CORNER")
        for lp in me.loops:
            s, i, j = info[lp.vertex_index]
            col.data[lp.index].color = (1.0 if s == 1 else 0.0, i / max(1, nr - 1), j / max(1, nc - 1), 1.0)
        ob.shape_key_add(name="Basis", from_mix=False)
        for k in self.shapes:
            for tag, s in sides:
                kb = ob.shape_key_add(name=k if tag == "C" else f"{k}_{tag}", from_mix=False)
                for vi, (vs, i, j) in enumerate(info):
                    if vs == s:
                        a, b = shapes[k][i][j]
                        kb.data[vi].co = on_face(s * (cx + a), cz + b, self.off)
        return rigid(ob, "head")


def curve(pts, n=21):
    return [(p.x, p.y) for p in catmull(pts, n)]


def ribbon(line, thick, up=1.0):
    """Two extra rows around a line: thickness grows to one side (up) of the curve."""
    out0, out1 = [], []
    n = len(line)
    for i, (a, b) in enumerate(line):
        a0, b0 = line[max(0, i - 1)]
        a1, b1 = line[min(n - 1, i + 1)]
        dx, dy = a1 - a0, b1 - b0
        ln = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / ln * up, dx / ln * up
        t0, t1 = thick(i / (n - 1))
        out0.append((a - nx * t0, b - ny * t0))
        out1.append((a + nx * t1, b + ny * t1))
    return [out0, out1]


# ------------------------------------------------------------------ eyes
EYE_SHAPES = ["blink", "smile", "wide", "angry", "sad"]
# Traced from the reference in its own pixels. The three lines have matching knots: upper lid,
# lower lid and the outer edge of the lash (with its spikes, which stay sharp).
LID_UP = [(382, 200), (388, 192.5), (396, 188), (405, 185.5), (416, 185.5), (427, 188.5), (434, 193), (439, 198), (442, 203),
          (444, 208), (445, 214), (444, 220), (441, 227)]
LID_LOW = [(382, 200), (383, 211), (386, 221), (389, 229), (393, 235), (399, 239.5), (406, 241.5), (414, 241.5), (421, 240.5),
           (428, 238.5), (434, 235), (438, 231.5), (441, 227)]
LASH_UP = [(379, 193), (389, 181), (401, 175.5), (414, 173), (428, 175.5), (439, 181), (451, 182.5), (446, 187.5), (455, 199),
           (467, 204.5), (455, 210), (450, 218), (441, 227)]
SPIKES = {6, 9}
KNOT = 3  # samples between knots
NCOL = 12 * KNOT + 1
EYES = {"round": lambda a, b: (a, b), "sharp": lambda a, b: (a * 1.03, b * 0.80 + a * 0.13 - 0.003)}


def eye_px(pts):
    return [((x - EYE_PX[0]) * PX, (EYE_PX[1] - y) * PX) for x, y in pts]


def smooth_line(pts, sharp=()):
    c = curve(pts, NCOL)
    for i in range(NCOL):
        k, r = divmod(i, KNOT)
        if r and (k in sharp or k + 1 in sharp):
            (a0, b0), (a1, b1) = pts[k], pts[k + 1]
            c[i] = (a0 + (a1 - a0) * r / KNOT, b0 + (b1 - b0) * r / KNOT)
    return c


def eye_curves(style, shape):
    """(upper lid, lower lid, lash edge) of one expression."""
    fit = EYES[style]
    up, lo, la = (([fit(a, b) for a, b in smooth_line(eye_px(p), k)]) for p, k in ((LID_UP, ()), (LID_LOW, ()), (LASH_UP, SPIKES)))
    edge = [(q[0] - p[0], q[1] - p[1]) for p, q in zip(up, la)]
    n = NCOL - 1
    if shape in ("blink", "smile"):
        knots = [(381, 219), (393, 229), (411, 233.5), (430, 230), (446, 217)] if shape == "blink" else \
                [(381, 225), (393, 212), (411, 206.5), (430, 211), (446, 222)]
        up = lo = [fit(a, b) for a, b in curve(eye_px(knots), NCOL)]
        edge = [(a, abs(b) * 0.80) for a, b in edge]
    elif shape == "wide":
        up = [(a * 1.03, b * 1.12 + 0.002) for a, b in up]
        lo = [(a * 1.03, b * 1.05) for a, b in lo]
    elif shape in ("angry", "sad"):
        out = []
        for i, (a, b) in enumerate(up):
            t = i / n
            drop = 0.027 * max(0.0, 1 - t / 0.75) if shape == "angry" else 0.020 * math.sin(math.pi * min(1.0, t * 0.80)) * t
            out.append((a, b - drop * min(1.0, t / 0.10)))
        up = out
    return up, lo, [(p[0] + e[0], p[1] + e[1]) for p, e in zip(up, edge)]


def build_eyes(style):
    """Eyeball patch (iris drawn by the shader) + upper lash, lower lash and fold."""

    def ball(shape):
        u, l, _ = eye_curves(style, shape)
        m = 10
        return [[(l[j][0] + (u[j][0] - l[j][0]) * i / m, l[j][1] + (u[j][1] - l[j][1]) * i / m) for j in range(len(u))]
                for i in range(m + 1)]

    def lash(shape):
        u, _, top = eye_curves(style, shape)
        low = [(a, b - 0.0012) for a, b in u]
        return [[(p[0] + (q[0] - p[0]) * i / 3, p[1] + (q[1] - p[1]) * i / 3) for p, q in zip(low, top)] for i in range(4)]

    def under(shape):
        l = eye_curves(style, shape)[1]
        k = 0.10 if shape in ("blink", "smile") else 1.0
        return ribbon(l, lambda t: (0.0006, 0.0030 * k * max(0.0, math.sin(math.pi * min(1.0, max(0.0, (t - 0.30) / 0.42)))) + 0.0001), -1.0)

    def fold(shape):
        drop = {"blink": 13, "smile": 11, "wide": -3}.get(shape, 0)
        c = curve(eye_px([(383, 180 + drop), (388, 173 + drop), (397, 169 + drop), (411, 168 + drop)]), 15)
        return ribbon([EYES[style](a, b) for a, b in c], lambda t: (0.0012 * math.sin(math.pi * (0.1 + 0.88 * t)),) * 2)

    parts = [
        Part("EyeBall", material("EyeBall", "ffffff"), ball, EYE_SHAPES, EYE_C, off=0.0016).build(),
        Part("Lash", material("Lash", "2b1b2e"), lash, EYE_SHAPES, EYE_C, off=0.0040).build(),
        Part("LashUnder", material("Lash"), under, EYE_SHAPES, EYE_C, off=0.0030).build(),
        Part("Fold", material("LidFold", "b98a86"), fold, EYE_SHAPES, EYE_C, off=0.0022).build(),
    ]
    return parts


# ------------------------------------------------------------------ brows and mouth
BROW_SHAPES = ["up", "angry", "sad"]


def brow_rows(shape):
    c = [(-0.032, -0.002), (-0.011, 0.0055), (0.012, 0.0060), (0.038, -0.002), (0.062, -0.0135)]
    if shape == "up":
        c = [(a, b + 0.016 + 0.004 * (1 - abs(a - 0.015) / 0.05)) for a, b in c]
    elif shape == "angry":
        c = [(-0.036, -0.032), (-0.016, -0.019), (0.006, -0.007), (0.030, 0.001), (0.052, 0.004)]
    elif shape == "sad":
        c = [(-0.032, 0.017), (-0.012, 0.013), (0.010, 0.005), (0.034, -0.007), (0.054, -0.021)]
    return ribbon(curve(c, 17), lambda t: (0.0027 * math.sin(math.pi * (0.08 + 0.90 * t ** 0.75)) ** 0.8,) * 2)


MOUTH_SHAPES = ["smile", "open", "frown", "round", "wavy"]
MOUTHS = {
    "basis": [[(-0.019, 0.0035), (-0.009, -0.0025), (0, 0.0012), (0.009, -0.0025), (0.019, 0.0035)]] * 2,
    "smile": [[(-0.030, 0.008), (-0.017, -0.003), (0, -0.007), (0.017, -0.003), (0.030, 0.008)]] * 2,
    "open": [[(-0.030, 0.008), (-0.015, 0.0045), (0, 0.0035), (0.015, 0.0045), (0.030, 0.008)],
             [(-0.030, 0.008), (-0.021, -0.017), (0, -0.030), (0.021, -0.017), (0.030, 0.008)]],
    "frown": [[(-0.020, -0.007), (-0.010, 0.002), (0, 0.0045), (0.010, 0.002), (0.020, -0.007)]] * 2,
    "round": [[(-0.016, -0.004), (-0.011, 0.010), (0, 0.015), (0.011, 0.010), (0.016, -0.004)],
              [(-0.016, -0.004), (-0.012, -0.019), (0, -0.025), (0.012, -0.019), (0.016, -0.004)]],
    "wavy": [[(-0.024, 0.000), (-0.012, 0.0055), (0, -0.0035), (0.012, 0.0050), (0.024, -0.003)]] * 2,
}


def mouth_curves(shape, n=17):
    u, l = MOUTHS[shape]
    return curve(u, n), curve(l, n)


def build_mouth():
    def inside(shape):
        u, l = mouth_curves(shape)
        m = 8
        return [[(l[j][0] + (u[j][0] - l[j][0]) * i / m, l[j][1] + (u[j][1] - l[j][1]) * i / m) for j in range(len(u))]
                for i in range(m + 1)]

    def lip(which):
        def rows(shape):
            c = mouth_curves(shape)[which]
            return ribbon(c, lambda t: (0.0017 * math.sin(math.pi * (0.10 + 0.80 * t)),) * 2)
        return rows

    return [
        Part("MouthInside", material("MouthInside", "7c2b34"), inside, MOUTH_SHAPES, MOUTH_C, False, 0.0014).build(),
        Part("LipUp", material("LipLine", "6b3238"), lip(0), MOUTH_SHAPES, MOUTH_C, False, 0.0026).build(),
        Part("LipLow", material("LipLine"), lip(1), MOUTH_SHAPES, MOUTH_C, False, 0.0026).build(),
    ]


def build_brows():
    return Part("Brows", material("Brow", "5a4152"), brow_rows, BROW_SHAPES, BROW_C, True, 0.0022).build()
