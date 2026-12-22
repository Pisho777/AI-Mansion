"""Turns the hand sculpted chibi_base2.blend into the official editable base.

  blender -b chibi_base2.blend -P finish_base.py -- <out.blend> <iris texture>

The sculpted shape stays. This cleans the topology (n-gons, the shade strip welded to the
lid, missing UVs), rebuilds every facial blendshape on the new surface (real eyelids over a
real eye socket) and binds the iris to the skeleton. hand_edit.py takes it to the game.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common as c  # noqa: E402
import face as F  # noqa: E402

V = Vector
OUT, TEX = (Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1:][:2])
O = bpy.data.objects
SKIN, WHITE, SHADE = 0, 1, 2
SHAPES = ("blink", "smile", "wide", "angry", "sad")
ss = c.smoothstep
rig = O["ChibiRig"]


def only(ob):
    for o in O:
        o.select_set(False)
    ob.hide_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def apply_transform(ob):
    m = ob.matrix_world.copy()
    ob.parent = None
    ob.matrix_world = m
    only(ob)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


# ------------------------------------------------------------------ head topology
head = O["Head"]
only(head)
bpy.ops.object.modifier_apply(modifier="Espelhar")


def fill(bm, loop_faces):
    """Replaces a patch of big n-gons by quads."""
    mat, layers = loop_faces[0].material_index, bm.loops.layers.uv.active
    inner = [e for e in {e for f in loop_faces for e in f.edges} if all(g in loop_faces for g in e.link_faces)]
    if inner:
        loop_faces = bmesh.ops.dissolve_faces(bm, faces=loop_faces, use_verts=True)["region"]
    f = loop_faces[0]
    ring = [lp.vert for lp in f.loops]
    n = len(ring)
    bmesh.ops.delete(bm, geom=[f], context="FACES_ONLY")
    new = []
    if n % 2:  # one triangle makes it even
        new.append(bm.faces.new((ring[0], ring[1], ring[2])))
        ring = [ring[0]] + ring[2:]
        n -= 1
    # start at the vertex that makes the patch widest along its rows
    a = max(1, round(n / 4 - 0.01))
    b = n // 2 - a
    best = min(range(n), key=lambda s: (ring[s].co - ring[(s + a) % n].co).length)
    r = ring[best:] + ring[:best]
    side0 = r[0:a + 1]                      # 0..a
    right = r[a:a + b + 1]
    side1 = list(reversed(r[a + b:2 * a + b + 1]))
    left = [r[0]] + list(reversed(r[2 * a + b:]))
    grid = [side0]
    for i in range(1, b):
        t = i / b
        row = [left[i]]
        for j in range(1, a):
            u = j / a
            p = (side0[j].co * (1 - t) + side1[j].co * t + left[i].co * (1 - u) + right[i].co * u
                 - (side0[0].co * (1 - u) * (1 - t) + side0[a].co * u * (1 - t) + side1[0].co * (1 - u) * t + side1[a].co * u * t))
            row.append(bm.verts.new(p))
        row.append(right[i])
        grid.append(row)
    grid.append(side1)
    for x, y in zip(grid, grid[1:]):
        for j in range(a):
            new.append(bm.faces.new((x[j], x[j + 1], y[j + 1], y[j])))
    for g in new:
        g.material_index, g.smooth = mat, True
    return new


bm = bmesh.new()
bm.from_mesh(head.data)
up, low = set(), set()
for e in bm.edges:
    m = {f.material_index for f in e.link_faces}
    if {SKIN, WHITE} <= m:
        (up if SHADE in m else low).add(tuple(sorted(tuple(round(x, 6) for x in (abs(v.co.x), v.co.z, v.co.y)) for v in e.verts)))
RIM_UP = sorted({p for e in up for p in e})
RIM_LOW = sorted({p for e in low for p in e})
INNER, OUTER = RIM_UP[0], RIM_UP[-1]
CORNER = (INNER[0] - 0.003, INNER[1], INNER[2])  # a corner wider than the steep lid edge beside it
RIM_LOW = [CORNER] + [p for p in RIM_LOW if p not in (INNER, OUTER)] + [OUTER]
RIM_UP[0] = INNER = CORNER

# the shade strip becomes its own object: three faces on one edge is not a surface
shade_bm = bm.copy()
bmesh.ops.delete(shade_bm, geom=[f for f in shade_bm.faces if f.material_index != SHADE], context="FACES")
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == SHADE], context="FACES")
big = [f for f in bm.faces if len(f.verts) > 4]
while big:
    patch = [big.pop()]
    for f in list(big):
        if any(f in e.link_faces for g in patch for e in g.edges):
            patch.append(f)
            big.remove(f)
    fill(bm, patch)
bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if abs(v.co.x) < 1e-4], dist=1e-4)

# sculpting marks of the forehead (not the outline of the head)
keep = {v: v.co.copy() for v in bm.verts}
for step in range(40):  # Taubin: alternate shrinking and growing, so the volume stays
    new = {}
    for v in bm.verts:
        k = ss(1.005, 1.045, v.co.z) * ss(0.06, 0.0, v.co.y) * (0.5 if step % 2 == 0 else -0.525)
        if k:
            new[v] = v.co + (sum((e.other_vert(v).co for e in v.link_edges), V()) / len(v.link_edges) - v.co) * k
    for v, p in new.items():
        v.co = p
shrink = sorted((keep[v] - v.co).length for v in bm.verts)
print("FOREHEAD max move mm", round(shrink[-1] * 1000, 2))

# the ears came with few faces and their outline looked chipped
todo, ears = set(bm.verts), []
while todo:
    grow, isl = [todo.pop()], []
    while grow:
        v = grow.pop()
        isl.append(v)
        for e in v.link_edges:
            w = e.other_vert(v)
            if w in todo:
                todo.discard(w)
                grow.append(w)
    if len(isl) < 600:
        ears += isl
bmesh.ops.subdivide_edges(bm, edges=list({e for v in ears for e in v.link_edges}), cuts=1, smooth=1.0, use_grid_fill=True)
bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f.material_index == SKIN])
bm.verts.ensure_lookup_table()

# connected parts: 0 = head, the others are the ears
part, stack = {}, []
for v in bm.verts:
    if v in part:
        continue
    n = len(set(part.values()))
    part[v], stack = n, [v]
    while stack:
        for e in stack.pop().link_edges:
            for w in e.verts:
                if w not in part:
                    part[w] = n
                    stack.append(w)
sizes = {i: sum(1 for x in part.values() if x == i) for i in set(part.values())}
head_part = max(sizes, key=sizes.get)
is_ear = [part[v] != head_part for v in bm.verts]

# inner ear: how deep a vertex lies under the convex hull of its ear
pink = [0.0] * len(bm.verts)
ear_line = [1.0] * len(bm.verts)  # outline on the outer rim only
for s in (1, -1):
    vs = [v for v in bm.verts if is_ear[v.index] and v.co.x * s > 0]
    hb = bmesh.new()
    for v in vs:
        hb.verts.new(v.co)
    bmesh.ops.convex_hull(hb, input=hb.verts)
    bmesh.ops.delete(hb, geom=[v for v in hb.verts if not v.link_faces], context="VERTS")
    tree = BVHTree.FromBMesh(hb)
    for v in vs:
        v.normal_update()
        deep = tree.find_nearest(v.co)[3]
        ear_line[v.index] = 1 - ss(0.0006, 0.0022, deep)
        pink[v.index] = ss(0.0025, 0.0075, deep) * ss(-0.2, 0.15, v.normal.x * s)
    hb.free()
bm.to_mesh(head.data)
print("HEAD faces", len(bm.faces), "ngons", sum(len(f.verts) > 4 for f in bm.faces), "tris", sum(len(f.verts) == 3 for f in bm.faces),
      "open", sum(e.is_boundary for e in bm.edges), "nonmanifold", sum(len(e.link_faces) > 2 for e in bm.edges))
bm.free()

me = head.data
index = [p.material_index for p in me.polygons]  # clear() resets them
me.materials.clear()
skin = bpy.data.materials["Skin"]
for m in (skin, c.material("EyeWhite", "fbf8ff")):
    me.materials.append(m)
for p, i in zip(me.polygons, index):
    p.material_index = i
uv, reg = me.uv_layers["UVMap"], me.uv_layers["Region"]
for lp in me.loops:
    p, i = me.vertices[lp.vertex_index].co, lp.vertex_index
    if is_ear[i]:
        uv.data[lp.index].uv = (pink[i], 0.5)
        reg.data[lp.index].uv = (15.5 / 16, 1.0)
    else:
        uv.data[lp.index].uv = (0.5 + p.x, p.z - 0.5)
        reg.data[lp.index].uv = (14.5 / 16, 1.0 if p.y < 0 else 0.0)
for p in me.polygons:
    p.use_smooth = True

# the shade under the upper lid
sh = bpy.data.objects.new("EyeShade", bpy.data.meshes.new("EyeShade"))
c.link(sh)
bmesh.ops.delete(shade_bm, geom=[v for v in shade_bm.verts if not v.link_faces], context="VERTS")
shade_bm.to_mesh(sh.data)
shade_bm.free()
c.set_mat(sh, bpy.data.materials["Sombra olho"])
sh.data.materials[0].name = "EyeShade"

# ------------------------------------------------------------------ eyelids


def at(T, x, k):
    if x <= T[0][0]:
        return T[0][k]
    for a, b in zip(T, T[1:]):
        if x <= b[0]:
            return a[k] + (b[k] - a[k]) * (x - a[0]) / max(1e-9, b[0] - a[0])
    return T[-1][k]


X0, X1 = INNER[0], OUTER[0]


def lid(shape, x):
    """Heights of the upper and lower lid edge at x."""
    u, lo, t = at(RIM_UP, x, 1), at(RIM_LOW, x, 1), (x - X0) / (X1 - X0)
    arch = math.sin(math.pi * max(0.0, min(1.0, t)))
    line = INNER[1] + (OUTER[1] - INNER[1]) * t
    if shape == "blink":
        return (line - 0.031 * arch ** 0.8,) * 2
    if shape == "smile":
        return (line + 0.021 * arch ** 0.9,) * 2
    if shape == "wide":
        return u + 0.007 * arch, lo - 0.002 * arch
    if shape == "angry":
        return u - (u - lo) * 0.42 * (1 - t) ** 0.8 * min(1.0, t / 0.10), lo + (u - lo) * 0.07
    return u - (u - lo) * 0.36 * t ** 1.3, lo


def lid_y(x, z):
    u, lo = at(RIM_UP, x, 1), at(RIM_LOW, x, 1)
    f = max(0.0, min(1.0, (u - z) / max(1e-6, u - lo)))
    return at(RIM_UP, x, 2) + (at(RIM_LOW, x, 2) - at(RIM_UP, x, 2)) * f - 0.013 * math.sin(math.pi * f)


def skin_move(shape, p):
    ax = abs(p.x)
    x = max(X0, min(X1, ax))
    u, lo = at(RIM_UP, x, 1), at(RIM_LOW, x, 1)
    tu, tl = lid(shape, x)
    side = 1 - ss(0, 0.028, abs(ax - x))
    if lo <= p.z <= u:
        z = tl + (p.z - lo) / max(1e-6, u - lo) * (tu - tl)
        return V((0, (lid_y(x, z) - lid_y(x, p.z)) * side, (z - p.z) * side))
    if p.z > u:
        k, d, b = 1 - ss(0, 0.052, p.z - u), tu - u, u
    else:
        k, d, b = 1 - ss(0, 0.045, lo - p.z), tl - lo, lo
    return V((0, (lid_y(x, b + d) - lid_y(x, b)) * k * side, d * k * side))


def curve(T):
    return [V((p.x, p.y)) for p in c.catmull([(a[0], a[1]) for a in T], 121)]


CURVES = {"up": curve(RIM_UP), "low": curve(RIM_LOW)}


def wrap(kind, shape, p):
    """Moves a lash with the lid edge it grows from, turning with the edge, never stretched."""
    s = 1 if p.x > 0 else -1
    q = V((abs(p.x), p.z))
    C = CURVES[kind]
    i = min(range(len(C)), key=lambda j: (C[j] - q).length_squared)

    def moved(j):
        x = max(X0, min(X1, C[j].x))
        a = lid(shape, x)[0 if kind == "up" else 1]
        return V((C[j].x, C[j].y + a - at(RIM_UP if kind == "up" else RIM_LOW, x, 1)))

    a, b = max(0, i - 9), min(len(C) - 1, i + 9)
    d0, d1 = C[b] - C[a], moved(b) - moved(a)
    turn = math.atan2(d1.y, d1.x) - math.atan2(d0.y, d0.x)
    t = i / (len(C) - 1)
    turn = max(-0.9, min(0.9, turn)) * (1 - 0.85 * ss(0.72, 1.0, t)) * (1 - 0.6 * ss(0.2, 0.0, t))
    o = q - C[i]
    o = V((o.x * math.cos(turn) - o.y * math.sin(turn), o.x * math.sin(turn) + o.y * math.cos(turn)))
    shut = shape in ("blink", "smile")
    if shut and kind == "low":  # one line is enough on a closed eye: this one hides in it
        o *= 0.0
    if shut and t > 0.9 and o.y < 0:
        o.y *= 0.3
    n = moved(i) + o
    x = max(X0, min(X1, C[i].x))
    return V((s * n.x, p.y + lid_y(x, moved(i).y) - lid_y(x, C[i].y), n.y))


def clear_keys(ob):
    if ob.data.shape_keys:
        only(ob)
        ob.active_shape_key_index = 0
        bpy.ops.object.shape_key_remove(all=True, apply_mix=False)


def add_keys(ob, names, fn):
    """fn(shape, side, co, index) -> new co"""
    clear_keys(ob)
    base = [v.co.copy() for v in ob.data.vertices]
    ob.shape_key_add(name="Basis", from_mix=False)
    for n in names:
        for tag, s in c.SIDES:
            k = ob.shape_key_add(name=f"{n}_{tag}", from_mix=False)
            k.value = 0.0
            for i, p in enumerate(base):
                if p.x * s > 0:
                    k.data[i].co = fn(n, p, i)
    ob.active_shape_key_index = 0


skin_v = {v for p in me.polygons if p.material_index == SKIN for v in p.vertices}
add_keys(head, SHAPES, lambda n, p, i: p + skin_move(n, p) if i in skin_v and not is_ear[i] and p.y < 0.03 else p)
# COLOR: R, G = how much smile and blink lift the skin here (0.5 = nothing, 0.1 m each way), so the
# blush stays painted in place; B = outline width (none on the lids, they fold there)
for a in list(me.color_attributes):
    me.color_attributes.remove(a)
col = me.color_attributes.new("Face", "FLOAT_COLOR", "POINT")
for i, v in enumerate(me.vertices):
    kb = me.shape_keys.key_blocks
    dz = [sum(kb[f"{n}_{t}"].data[i].co.z - v.co.z for t in "LR") for n in ("smile", "blink")]
    q = V((max(X0, min(X1, abs(v.co.x))), 0, 0))
    away = V((abs(v.co.x) - q.x, max(0.0, at(RIM_LOW, q.x, 1) - v.co.z, v.co.z - at(RIM_UP, q.x, 1)))).length
    line = ear_line[i] if is_ear[i] else 1.0 if v.co.y > -0.05 else ss(0.026, 0.044, away)
    col.data[i].color = (0.5 + dz[0] * 5, 0.5 + dz[1] * 5, line, 1.0)
me.color_attributes.active_color = col
me.color_attributes.render_color_index = 0
skin_faces = [tuple(p.vertices) for p in me.polygons if p.material_index == SKIN and not is_ear[p.vertices[0]]]


def surface(key):
    """Skin with both sides of a shape applied, for laying drawings on it."""
    kb = me.shape_keys.key_blocks
    if key is None:
        pts = [v.co.copy() for v in kb["Basis"].data]
    else:
        pts = [b.co + (l.co - b.co) + (r.co - b.co) for b, l, r in zip(kb["Basis"].data, kb[key + "_L"].data, kb[key + "_R"].data)]
    return BVHTree.FromPolygons(pts, skin_faces)


REST = surface(None)
LID = {n: surface(n) for n in SHAPES}


def lay(tree, p, off):
    h = tree.ray_cast(V((p.x, -1, p.z)), V((0, 1, 0)))[0]
    return V((p.x, h.y - off, p.z)) if h is not None else p.copy()


def front(tree, p, off):
    q = lay(tree, p, off)
    return q if q.y < p.y and abs(p.x) < X1 else p


for name, kind in (("Lash", "up"), ("LashUnder", "low")):
    ob = O[name]
    apply_transform(ob)
    add_keys(ob, SHAPES, lambda n, p, i, kind=kind: front(LID[n], wrap(kind, n, p), 0.0008 if kind == "low" else 0.0016))
fold = O["Fold"]
apply_transform(fold)
clear_keys(fold)
for v in fold.data.vertices:
    v.co = lay(REST, v.co, 0.0022)


def fold_move(n, p, _i):
    x = max(X0, min(X1, abs(p.x)))
    d = lid(n, x)[0] - at(RIM_UP, x, 1)
    return lay(LID[n], p + V((0, 0, d * (0.45 if d < 0 else 0.8))), 0.0022)


add_keys(fold, SHAPES, fold_move)
add_keys(sh, SHAPES, lambda n, p, i: V((p.x, p.y, p.z + max(lid(n, max(X0, min(X1, abs(p.x))))[0] - at(RIM_UP, max(X0, min(X1, abs(p.x))), 1),
                                                              min(0.0, at(RIM_LOW, abs(p.x), 1) - p.z)))))

# ------------------------------------------------------------------ brows and mouth on the new surface


def relay(ob, off):
    kb = ob.data.shape_keys.key_blocks
    for k in kb:
        for d in k.data:
            d.co = lay(REST, d.co, off)
    for v, d in zip(ob.data.vertices, kb["Basis"].data):
        v.co = d.co
    for k in kb:
        k.value = 0.0


for name, off in (("Brows", 0.0024), ("MouthInside", 0.0012), ("LipUp", 0.0022), ("LipLow", 0.0022)):
    ob = O[name]
    apply_transform(ob)
    b = bmesh.new()
    b.from_mesh(ob.data)
    bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context="VERTS")
    b.to_mesh(ob.data)
    b.free()
    relay(ob, off)

# ------------------------------------------------------------------ iris
iris = O["Eye"]
apply_transform(iris)
iris.name = iris.data.name = "Iris"
co = [v.co for v in iris.data.vertices]
mid = {s: sum((max(p.x * s for p in co if p.x * s > 0), min(p.x * s for p in co if p.x * s > 0))) / 2 for s in (1, -1)}
for v in iris.data.vertices:  # the two eyes sat 3 mm off centre
    s = 1 if v.co.x > 0 else -1
    v.co.x += s * ((mid[1] + mid[-1]) / 2 - mid[s])
img = bpy.data.images.load(str(TEX))
img.scale(512, 512)
img.name = "chibi_iris"
img.file_format = "PNG"
img.pack()
im = bpy.data.materials["Materiais"]
im.name = "Iris"
for n in im.node_tree.nodes:
    if n.type == "TEX_IMAGE":
        n.image = img
clear_keys(iris)
iris.shape_key_add(name="Basis", from_mix=False)
cx, cz = (mid[1] + mid[-1]) / 2, sum(p.z for p in co) / len(co)
for n, fn in (("tuck_L", lambda p: V((0, 0.03 if p.x > 0 else 0, 0))), ("tuck_R", lambda p: V((0, 0.03 if p.x < 0 else 0, 0))),
              ("look_x", lambda p: V((0.01, 0, 0))), ("look_y", lambda p: V((0, 0, 0.006))),
              ("small", lambda p: V((math.copysign(cx, p.x) - p.x, 0, cz - p.z)) * 0.5)):
    k = iris.shape_key_add(name=n, from_mix=False)
    k.value = 0.0
    k.slider_min = -1.5
    for d, v in zip(k.data, iris.data.vertices):
        d.co = v.co + fn(v.co)
iris.active_shape_key_index = 0

# ------------------------------------------------------------------ rig, normals, file
for ob in (iris, sh, fold, O["Lash"], O["LashUnder"], O["Brows"], O["MouthInside"], O["LipUp"], O["LipLow"], head):
    ob.modifiers.clear()
    c.rigid(ob, "head")
    c.bind(ob, rig)
    for p in ob.data.polygons:
        p.use_smooth = True
me.update()
real = [v.normal.copy() for v in me.vertices]


def round_normal(p):
    """The face is shaded as one round volume: lids, bridge and nose would draw dirty bands."""
    q = p - V((0, F.HC.y, F.HC.z - 0.01))
    return V((q.x / 0.222 ** 2, q.y / 0.238 ** 2, q.z / 0.25 ** 2)).normalized()


me.normals_split_custom_set_from_vertices([real[i] if is_ear[i] or i not in skin_v else round_normal(v.co) for i, v in enumerate(me.vertices)])
for m in list(bpy.data.materials):
    if not m.users:
        bpy.data.materials.remove(m)
for i in list(bpy.data.images):
    if i.source == "FILE" and not i.packed_file:
        bpy.data.images.remove(i)
body = O["Body"].data
bm = bmesh.new()
bm.from_mesh(body)
for f in [f for f in bm.faces if len(f.verts) > 4]:
    print("BODY ngon", len(f.verts), [round(x, 3) for x in f.calc_center_median()])
    t = bmesh.ops.triangulate(bm, faces=[f])["faces"]
    bmesh.ops.join_triangles(bm, faces=t, angle_face_threshold=3.1, angle_shape_threshold=3.1)
bm.to_mesh(body)
bm.free()
print("BODY ngons", sum(len(p.vertices) > 4 for p in body.polygons), "tris total", sum(c.tris(o) for o in O if o.type == "MESH"))
only(head)
rig.hide_set(True)
bpy.ops.wm.save_as_mainfile(filepath=str(OUT), compress=True)
print("SAVED", OUT)
