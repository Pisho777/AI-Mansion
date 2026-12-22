"""Our own furniture, modelled by code in Blender from the ComfyUI reference images.

  blender -b --factory-startup -P blender_build.py -- <out_dir> [--tex 1024] [piece ...]

Every piece leaves as ONE mesh with ONE material: clean quads, unwrapped, and a baked colour
texture (painted wood, fabric and metal, soft occlusion) made here, with nothing from outside.
Units are metres, origin on the floor, front to -Y (+Z in Godot). Seat and table heights are
the ones of the furniture being replaced, so people and monitors keep fitting.
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

# --------------------------------------------------------------------------- materials
# name: (base colour sRGB hex, second colour, kind, scale)
MATS = {
    "wood": ("8a5636", "6b3f27", "wood", 1.0),
    "wood_dark": ("6a4029", "4f2e1e", "wood", 1.0),
    "wood_light": ("a86e45", "8a5636", "wood", 1.0),
    "green": ("2f8a58", "226b45", "cloth", 1.0),
    "red": ("93303f", "74222f", "cloth", 1.0),
    "leather": ("cf8243", "b46a32", "cloth", 0.6),
    "brass": ("d9a942", "b98527", "flat", 1.0),
    "cream": ("f1e4c8", "e2d0ac", "cloth", 0.5),
    "shade": ("fbe7b8", "f3d596", "cloth", 0.5),
    "copper": ("c9754a", "a85a35", "flat", 1.0),
    "metal": ("b9bcc2", "989ca4", "flat", 1.0),
    "black": ("3a3a42", "2b2b32", "flat", 1.0),
    "soil": ("5a3a28", "422919", "cloth", 1.0),
    "leaf": ("4f9e4a", "357c3f", "leaf", 1.0),
    "leaf_light": ("7cc256", "579f45", "leaf", 1.0),
    "stem": ("4a8a3f", "38702f", "flat", 1.0),
    "white": ("f7f4ec", "e6e1d4", "flat", 1.0),
    "page": ("f4e9cf", "dccda8", "flat", 1.0),
    "blue": ("3d6fa8", "2f5786", "flat", 1.0),
    "book_red": ("b8433f", "93322f", "flat", 1.0),
    "book_green": ("3f8558", "2f6a45", "flat", 1.0),
    "book_yellow": ("dfae45", "bf9030", "flat", 1.0),
    "book_purple": ("6f5590", "574173", "flat", 1.0),
    "glass": ("5b6470", "464e59", "flat", 1.0),
}


def lin(hexs):
    c = [int(hexs[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    a, b, kind, scale = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    new, ln = nt.nodes.new, nt.links.new
    out, em = new("ShaderNodeOutputMaterial"), new("ShaderNodeEmission")
    ln(em.outputs[0], out.inputs[0])
    mix = new("ShaderNodeMixRGB")
    mix.inputs[1].default_value, mix.inputs[2].default_value = lin(a), lin(b)
    grain = new("ShaderNodeAttribute")  # per part: grain space, so wood follows each board
    grain.attribute_name = "grain"
    if kind == "flat":
        mix.inputs[0].default_value = 0.15
    else:
        noise = new("ShaderNodeTexNoise")
        mp = new("ShaderNodeMapping")
        ln(grain.outputs["Vector"], mp.inputs[0])
        ln(mp.outputs[0], noise.inputs["Vector"])
        ramp = new("ShaderNodeValToRGB")
        if kind == "wood":
            mp.inputs["Scale"].default_value = (1.3, 16, 16)
            noise.inputs["Scale"].default_value = 1.6
            noise.inputs["Detail"].default_value = 2.5
            ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.44, 0.60
        else:
            mp.inputs["Scale"].default_value = (scale,) * 3
            noise.inputs["Scale"].default_value = 5
            noise.inputs["Detail"].default_value = 1.5
            ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.35, 0.75
        ln(noise.outputs[0], ramp.inputs[0])
        ln(ramp.outputs[0], mix.inputs[0])
    # painted shading: soft occlusion tinted warm, a little light from above
    ao = new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.16
    aor = new("ShaderNodeValToRGB")
    aor.color_ramp.elements[0].color = (0.34, 0.25, 0.27, 1)
    aor.color_ramp.elements[1].position = 0.85
    ln(ao.outputs["AO"], aor.inputs[0])
    m1 = new("ShaderNodeMixRGB")
    m1.blend_type = "MULTIPLY"
    m1.inputs[0].default_value = 0.9
    ln(mix.outputs[0], m1.inputs[1])
    ln(aor.outputs[0], m1.inputs[2])
    geo, sep, up = new("ShaderNodeNewGeometry"), new("ShaderNodeSeparateXYZ"), new("ShaderNodeMapRange")
    ln(geo.outputs["Normal"], sep.inputs[0])
    ln(sep.outputs[2], up.inputs[0])
    up.inputs[1].default_value, up.inputs[2].default_value = -1, 1
    up.inputs[3].default_value, up.inputs[4].default_value = 0.88, 1.10
    m2 = new("ShaderNodeVectorMath")
    m2.operation = "SCALE"
    ln(m1.outputs[0], m2.inputs[0])
    ln(up.outputs[0], m2.inputs["Scale"])
    ln(m2.outputs[0], em.inputs[0])
    return m


# --------------------------------------------------------------------------- parts
PARTS = []
_seed = random.Random(7)


def add(bm, mat, loc=(0, 0, 0), rot=(0, 0, 0), grain="x", smooth=True):
    """Close a part: keep its own grain space (long axis = grain), then place it."""
    for f in bm.faces:
        f.smooth = smooth
    me = bpy.data.meshes.new(mat)
    off = Vector([_seed.uniform(0, 40) for _ in range(3)])
    g = "xyz".index(grain)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    at = me.attributes.new("grain", "FLOAT_VECTOR", "CORNER")
    for f in me.polygons:
        # the ends of a board would show blotches: let the grain cross them instead
        a = (g + 1) % 3 if abs(f.normal[g]) > 0.75 else g
        for c in f.loop_indices:
            co = me.vertices[me.loops[c].vertex_index].co
            at.data[c].vector = Vector((co[a], co[(a + 1) % 3], co[(a + 2) % 3])) + off
    bm.free()
    r = Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    me.transform(Matrix.Translation(loc) @ r)
    me.materials.append(material(mat))
    o = bpy.data.objects.new(mat, me)
    bpy.context.scene.collection.objects.link(o)
    PARTS.append(o)
    return o


def box(size, loc, mat, r=0.015, seg=2, rot=(0, 0, 0), taper=1.0, grain=None):
    """Board with round edges. `taper` narrows the bottom (legs)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z < 0 else 1
        v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
    r = min(r, min(size) * 0.45 * min(1, taper))
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=0.5, affect="EDGES")
    grain = grain or "xyz"[max(range(3), key=lambda i: size[i])]
    return add(bm, mat, loc, rot, grain)


def cushion(size, loc, mat, r=0.06, puff=0.03, rot=(0, 0, 0), n=4, axis="z"):
    """Padded block: round box with a crown on the two broad faces."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=n + 1, use_grid_fill=True)
    h = Vector(size) / 2
    r = min(r, min(h) * 0.98)
    ax = "xyz".index(axis)
    u, w = [i for i in range(3) if i != ax]
    for v in bm.verts:
        # even spacing near the rim, so the round edge gets the loops
        c = Vector([math.sin(x * math.pi / 2) for x in v.co])
        p = Vector([c[i] * h[i] for i in range(3)])
        core = Vector([max(-(h[i] - r), min(h[i] - r, p[i])) for i in range(3)])
        d = p - core
        if d.length > 1e-6:
            d = d.normalized() * r if max(abs(c[i]) for i in range(3)) > 0.999 else d
        p = core + d
        crown = (1 - min(1, abs(p[u] / h[u])) ** 2.5) * (1 - min(1, abs(p[w] / h[w])) ** 2.5)
        p[ax] += math.copysign(puff * crown, c[ax]) if abs(c[ax]) > 0.5 else 0
        v.co = p
    return add(bm, mat, loc, rot)


def lathe(profile, loc, mat, seg=20, rot=(0, 0, 0), grain="z", scale=(1, 1)):
    """Turned piece from [(radius, height), ...]. Radius 0 closes an end."""
    bm = bmesh.new()
    rings = []
    for rad, z in profile:
        if rad <= 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((rad * math.cos(t) * scale[0], rad * math.sin(t) * scale[1], z))
                          for t in (2 * math.pi * i / seg for i in range(seg))])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    return add(bm, mat, loc, rot, grain)


def tube(path, rad, mat, seg=8, close=True):
    """Round bar through the given points; `rad` is one radius or one per point."""
    pts = [Vector(p) for p in path]
    rads = rad if isinstance(rad, (list, tuple)) else [rad] * len(pts)
    bm = bmesh.new()
    rings = []
    side = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if side is None:
            side = t.orthogonal().normalized()
        side = (side - t * side.dot(t)).normalized()
        up = t.cross(side)
        rings.append([bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * rads[i])
                      for a in (2 * math.pi * k / seg for k in range(seg))])
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if close:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return add(bm, mat)


def curve(points, n=8):
    """Smooth path through control points (Catmull-Rom)."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p[i]) + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t
                              + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return out + [p[-2]]


def leg(x, y, h, top=0.05, mat="wood", cap=True, splay=0.03, taper=0.68):
    """Tapered leg leaning outwards, with a brass shoe."""
    sx, sy = math.copysign(splay, x), math.copysign(splay, y)
    shoe = 0.05 if cap else 0
    def at(z):
        k = 1 - z / h
        return (x + sx * k, y + sy * k, z)
    rad = lambda z: top / 2 * 1.12 * (taper + (1 - taper) * z / h)
    if cap:
        tube([at(0.0), at(0.008), at(shoe)], [rad(0) * 1.0, rad(0) * 1.16, rad(shoe) * 1.16], "brass", 10)
    tube([at(shoe), at(h * 0.6), at(h)], [rad(shoe), rad(h * 0.6), rad(h)], mat, 10)


def handle(x, y, z, w=0.11):
    """Brass drawer pull on a face looking to -Y."""
    tube(curve([(x - w / 2, y + 0.004, z), (x - w / 2 * 0.86, y - 0.024, z - 0.004), (x, y - 0.030, z - 0.010),
                (x + w / 2 * 0.86, y - 0.024, z - 0.004), (x + w / 2, y + 0.004, z)], 3), 0.0085, "brass", 8)


# --------------------------------------------------------------------------- pieces
def dining_chair():
    for sx in (-1, 1):
        leg(sx * 0.205, -0.19, 0.42, 0.052)
        tube(curve([(sx * 0.205, 0.235, 0.05), (sx * 0.205, 0.195, 0.40), (sx * 0.200, 0.195, 0.62), (sx * 0.190, 0.235, 1.03)], 4),
             [0.019 + 0.011 * min(1, i / 5) - 0.006 * max(0, (i - 7) / 5) for i in range(13)], "wood", 10)
        tube([(sx * 0.205, 0.240, 0.0), (sx * 0.205, 0.239, 0.008), (sx * 0.205, 0.234, 0.055)], [0.020, 0.0235, 0.0245], "brass", 10)
    box((0.46, 0.44, 0.065), (0, 0, 0.415), "wood", 0.02)
    cushion((0.495, 0.47, 0.105), (0, -0.012, 0.475), "green", 0.045, 0.014)
    cushion((0.43, 0.075, 0.40), (0, 0.190, 0.85), "green", 0.036, 0.016, rot=(-0.10, 0, 0), axis="y")
    box((0.36, 0.032, 0.05), (0, 0.196, 0.60), "wood", 0.012)


def armchair():
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.36, sy * 0.29, 0.13, 0.085, splay=0.012)
        # arm: upright panel with a thick roll on top
        cushion((0.17, 0.68, 0.40), (sx * 0.375, -0.035, 0.32), "red", 0.05, 0.006, axis="x")
        prof = [(0, -0.365), (0.055, -0.365), (0.088, -0.352), (0.098, -0.32), (0.098, 0.20), (0.09, 0.28), (0.05, 0.31), (0, 0.312)]
        lathe(prof, (sx * 0.380, -0.03, 0.585), "red", 18, rot=(-math.pi / 2, 0, 0), grain="z")
        lathe([(0, -0.014), (0.040, -0.014), (0.052, -0.006), (0.052, 0.01)], (sx * 0.380, -0.396, 0.585), "wood", 18, rot=(-math.pi / 2, 0, 0))
    box((0.80, 0.70, 0.17), (0, 0.0, 0.205), "red", 0.03)
    box((0.86, 0.74, 0.05), (0, 0.0, 0.135), "wood", 0.018)
    cushion((0.585, 0.60, 0.19), (0, -0.075, 0.405), "red", 0.065, 0.014)
    # back: arched pad inside a carved wooden rim
    arch(0.76, 0.42, 1.04, 0.29, 0.16, "red", 0.30, rim="wood")
    for x, z in ((-0.13, 0.80), (0.13, 0.80), (0, 0.70), (-0.24, 0.70), (0.24, 0.70)):
        lathe([(0, -0.012), (0.012, -0.009), (0.017, 0.0), (0.017, 0.012)], (x, 0.180, z), "brass", 10, rot=(-math.pi / 2, 0, 0))


def arch(width, z0, z1, y, depth, mat, rise, rim=None, puff=0.02, n=10, rows=6):
    """Upholstered back with an arched top, crowned to the front."""
    bm = bmesh.new()
    front, back = [], []
    def top(x):
        return z1 - rise * (1 - math.sqrt(max(0, 1 - (2 * x / width) ** 2 * 0.86))) * 0.62
    for j in range(rows + 1):
        fr, bk = [], []
        for i in range(n + 1):
            u = math.sin((i / n * 2 - 1) * math.pi / 2)
            x = u * width / 2
            v = j / rows
            z = z0 + (top(x) - z0) * v
            edge = min(1, (1 - abs(u)) * 5) * min(1, (1 - v) * 5 + 0.0)
            d = math.sqrt(max(0, 1 - (1 - edge) ** 2))
            fr.append(bm.verts.new((x, y - depth / 2 * (0.35 + 0.65 * d) - puff * (1 - u * u), z)))
            bk.append(bm.verts.new((x, y + depth / 2 * (0.45 + 0.55 * d), z)))
        front.append(fr)
        back.append(bk)
    for j in range(rows):
        for i in range(n):
            bm.faces.new((front[j][i], front[j][i + 1], front[j + 1][i + 1], front[j + 1][i]))
            bm.faces.new((back[j][i + 1], back[j][i], back[j + 1][i], back[j + 1][i + 1]))
        for i in (0, n):
            bm.faces.new((front[j][i], front[j + 1][i], back[j + 1][i], back[j][i]))
    for i in range(n):
        bm.faces.new((front[rows][i], front[rows][i + 1], back[rows][i + 1], back[rows][i]))
        bm.faces.new((front[0][i + 1], front[0][i], back[0][i], back[0][i + 1]))
    add(bm, mat)
    if rim:
        path = [(-width / 2 - 0.004, y, z0 + 0.12)] + [(math.sin((i / 14 * 2 - 1) * math.pi / 2) * (width / 2 + 0.004), y,
                top(math.sin((i / 14 * 2 - 1) * math.pi / 2) * width / 2) + 0.006) for i in range(15)] + [(width / 2 + 0.004, y, z0 + 0.12)]
        tube(path, 0.026, rim, 8)


def sofa():
    for x in (-0.98, 0, 0.98):
        for sy in (-1, 1):
            leg(x if x else 0.0001, sy * 0.33, 0.12, 0.085, splay=0.01)
    box((2.10, 0.80, 0.05), (0, 0.0, 0.125), "wood", 0.018)
    box((2.06, 0.76, 0.18), (0, 0.0, 0.215), "green", 0.035)
    for sx in (-1, 1):
        cushion((0.19, 0.78, 0.40), (sx * 0.99, -0.01, 0.32), "green", 0.055, 0.006, axis="x")
        prof = [(0, -0.42), (0.06, -0.42), (0.10, -0.405), (0.112, -0.37), (0.112, 0.27), (0.10, 0.36), (0.05, 0.385), (0, 0.387)]
        lathe(prof, (sx * 1.0, 0.0, 0.575), "green", 18, rot=(-math.pi / 2, 0, 0))
        lathe([(0, -0.014), (0.046, -0.014), (0.060, -0.006), (0.060, 0.01)], (sx * 1.0, -0.421, 0.575), "brass", 18, rot=(-math.pi / 2, 0, 0))
    for x in (-0.596, 0, 0.596):
        cushion((0.592, 0.62, 0.20), (x, -0.105, 0.385), "green", 0.065, 0.012)
        cushion((0.592, 0.19, 0.47), (x, 0.245, 0.675), "green", 0.085, 0.03, rot=(-0.13, 0, 0), axis="y")
    box((1.98, 0.09, 0.62), (0, 0.375, 0.53), "green", 0.035)
    tube(curve([(-0.99, 0.385, 0.80), (-0.6, 0.385, 0.875), (0, 0.385, 0.900), (0.6, 0.385, 0.875), (0.99, 0.385, 0.80)], 4), 0.030, "wood", 10)


def drawer_block(cx, w, d, z0, z1, yf, n):
    box((w, d, z1 - z0), (cx, yf + d / 2, (z0 + z1) / 2), "wood", 0.018, grain="z")
    gap = 0.035
    h = (z1 - z0 - gap * (n + 1)) / n
    for i in range(n):
        z = z0 + gap + h / 2 + i * (h + gap)
        box((w - 0.07, 0.035, h), (cx, yf - 0.006, z), "wood_light", 0.012, grain="x")
        handle(cx, yf - 0.024, z + 0.01, min(0.16, w * 0.3))


def exec_desk():
    box((2.80, 1.08, 0.075), (0, 0, 0.8225), "wood", 0.032, 3)
    box((2.70, 0.98, 0.035), (0, 0, 0.772), "wood_dark", 0.012)
    for sx in (-1, 1):
        drawer_block(sx * 0.99, 0.62, 0.92, 0.10, 0.757, -0.46, 3)
        box((0.66, 0.96, 0.05), (sx * 0.99, 0, 0.10), "wood_dark", 0.016)
        for dx in (-0.25, 0.25):
            for sy in (-1, 1):
                leg(sx * 0.99 + dx, sy * 0.38, 0.09, 0.085, splay=0.0)
    box((1.38, 0.04, 0.50), (0, 0.36, 0.50), "wood", 0.012)
    box((1.38, 0.04, 0.11), (0, -0.42, 0.70), "wood_light", 0.014)
    handle(0, -0.442, 0.71, 0.18)


def office_chair():
    for i in range(5):
        a = math.radians(90 + 72 * i)
        c, s = math.cos(a), math.sin(a)
        tube([(c * 0.02, s * 0.02, 0.115), (c * 0.13, s * 0.13, 0.095), (c * 0.225, s * 0.225, 0.072)], [0.030, 0.024, 0.017], "black", 8)
        lathe([(0, -0.02), (0.020, -0.02), (0.029, -0.013), (0.029, 0.013), (0.020, 0.02), (0, 0.02)], (c * 0.225, s * 0.225, 0.029),
              "black", 12, rot=(math.pi / 2, 0, a))
    lathe([(0, 0.075), (0.042, 0.075), (0.045, 0.12), (0.028, 0.14), (0.028, 0.30), (0.040, 0.31), (0.040, 0.36), (0, 0.36)], (0, 0, 0), "metal", 14)
    box((0.26, 0.26, 0.04), (0, 0.01, 0.375), "black", 0.012)
    cushion((0.47, 0.47, 0.125), (0, -0.01, 0.450), "leather", 0.052, 0.014)
    cushion((0.44, 0.115, 0.50), (0, 0.205, 0.735), "leather", 0.052, 0.02, rot=(-0.10, 0, 0), axis="y")
    box((0.09, 0.03, 0.30), (0, 0.262, 0.50), "black", 0.012, rot=(-0.10, 0, 0))
    for sx in (-1, 1):
        tube(curve([(sx * 0.16, 0.0, 0.385), (sx * 0.262, 0.0, 0.40), (sx * 0.272, 0.0, 0.50), (sx * 0.268, 0.0, 0.625)], 4), 0.015, "black", 8)
        cushion((0.065, 0.29, 0.055), (sx * 0.262, -0.01, 0.645), "leather", 0.026, 0.004, n=3)
    for x in (-0.1, 0.1):
        for z in (0.66, 0.82):
            lathe([(0, -0.01), (0.008, -0.007), (0.012, 0), (0.012, 0.012)], (x, 0.132 + (z - 0.66) * 0.10, z), "wood", 8, rot=(-math.pi / 2, 0, 0))


def bookshelf():
    W, D, H = 2.06, 0.46, 2.72
    y = 0.02
    box((2.10, 0.54, 0.09), (0, 0, 0.045), "wood_dark", 0.02)
    box((2.10, 0.54, 0.10), (0, 0, H + 0.025), "wood_dark", 0.03, 3)
    box((2.02, 0.49, 0.05), (0, 0, H - 0.045), "brass", 0.012)
    for x in (-1, 1):
        box((0.075, D, H - 0.13), (x * (W / 2 - 0.0375), y, 0.08 + (H - 0.13) / 2), "wood", 0.016)
    box((0.055, D - 0.02, H - 0.75), (0, y + 0.01, 0.70 + (H - 0.75) / 2), "wood", 0.014)
    box((W - 0.1, 0.03, H - 0.13), (0, y + D / 2 - 0.02, 0.08 + (H - 0.13) / 2), "wood_dark", 0.006, 1, grain="z")
    # cabinet with doors
    box((W - 0.12, D - 0.03, 0.58), (0, y + 0.01, 0.37), "wood_dark", 0.01, 1)
    for i in range(4):
        cx = -0.7275 + i * 0.485
        box((0.455, 0.035, 0.54), (cx, y - D / 2 + 0.018, 0.37), "wood", 0.012, grain="z")
        box((0.335, 0.02, 0.42), (cx, y - D / 2 - 0.004, 0.37), "wood_light", 0.012, grain="z")
        kx = cx + (0.195 if i % 2 == 0 else -0.195)
        lathe([(0, -0.036), (0.014, -0.033), (0.021, -0.022), (0.014, -0.010), (0.009, 0.0)], (kx, y - D / 2, 0.42), "brass", 10, rot=(-math.pi / 2, 0, 0))
    levels = [0.69 + i * 0.50 for i in range(4)]
    for z in levels:
        box((W - 0.12, D - 0.03, 0.045), (0, y, z), "wood", 0.013)
    rnd = random.Random(11)
    cols = ["book_red", "book_green", "book_yellow", "blue", "book_purple", "cream"]
    for zi, z in enumerate(levels):
        for side in (-1, 1):
            x = -0.955 if side < 0 else 0.045
            end = x + 0.91
            special = (zi, side) in ((1, 1), (2, -1), (3, 1), (0, -1))
            stop = end - (0.34 if special else 0.05)
            last = None
            while x < stop:
                w = rnd.uniform(0.048, 0.085)
                h = rnd.uniform(0.29, 0.385)
                d = rnd.uniform(0.25, 0.30)
                c = rnd.choice([k for k in cols if k != last])
                last = c
                if x + w > stop:
                    break
                bz = z + 0.0225
                box((w, d, h), (x + w / 2, y - 0.03, bz + h / 2), c, 0.012, 2, grain="z")
                box((w * 0.70, d * 0.9, 0.006), (x + w / 2, y - 0.02, bz + h + 0.001), "page", 0.002, 1)
                if rnd.random() < 0.6:
                    box((w + 0.004, 0.012, 0.022), (x + w / 2, y - 0.03 - d / 2 + 0.002, bz + h * 0.78), "brass", 0.003, 1)
                x += w + 0.004
            cx, bz = end - 0.17, z + 0.0225
            if (zi, side) == (3, 1):  # little globe
                lathe([(0, 0), (0.075, 0), (0.075, 0.018), (0.018, 0.03), (0.014, 0.07), (0, 0.07)], (cx, y - 0.05, bz), "brass", 14)
                lathe([(0, 0.06)] + [(0.105 * math.sin(math.pi * k / 8), 0.165 - 0.105 * math.cos(math.pi * k / 8)) for k in range(1, 8)] + [(0, 0.27)],
                      (cx, y - 0.05, bz), "blue", 16)
            elif (zi, side) == (2, -1):  # potted plant
                lathe([(0, 0), (0.055, 0), (0.075, 0.10), (0.082, 0.10), (0.082, 0.125), (0.06, 0.125), (0.06, 0.11), (0, 0.11)], (cx, y - 0.05, bz), "cream", 14)
                for k in range(7):
                    leaf((cx, y - 0.05, bz + 0.10), math.radians(51 * k), 0.13, 0.075, 0.9 if k % 2 else 0.5, "leaf" if k % 2 else "leaf_light", 0.05)
            elif special:  # books lying down
                hz = bz
                for k in range(4):
                    t = rnd.uniform(0.045, 0.065)
                    box((0.27 - k * 0.015, 0.22, t), (cx, y - 0.05, hz + t / 2), cols[(k + zi) % 5], 0.012, 2, rot=(0, 0, rnd.uniform(-0.12, 0.12)))
                    hz += t


def leaf(base, yaw, length, width, lift, mat, stem=0.0, notches=False, thick=0.006):
    """One arched leaf leaving `base` towards `yaw`; notches cut it like a monstera."""
    bm = bmesh.new()
    n = 13 if notches else 5
    rows = []
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    s = Vector((-math.sin(yaw), math.cos(yaw), 0))
    start = Vector(base) + d * stem * 0.6 + Vector((0, 0, stem * lift * 1.6))
    for i in range(n + 1):
        t = i / n
        if notches:
            w = width / 2 * (0.62 + 0.38 * math.cos((t - 0.30) * 2.2)) * math.sqrt(max(0, 1 - max(0, (t - 0.42) / 0.58) ** 2.2))
        else:
            w = width / 2 * math.sin(math.pi * (0.12 + 0.88 * t) ** 0.8)
        w = max(w, 0.004)
        c = start + d * length * t * (1 - 0.18 * t) + Vector((0, 0, length * (lift * t - (0.55 + lift * 0.3) * t * t)))
        back = 0.10 * length if notches and i == 0 else 0
        cut = 0.58 if notches and i in (4, 7, 10) else 1.0
        rows.append([bm.verts.new(c + s * w * k * (cut if abs(k) == 1 else 1) - d * back * abs(k) + Vector((0, 0, abs(k) * w * 0.22)))
                     for k in (-1, -0.5, 0, 0.5, 1)])
    faces = [bm.faces.new((a[k], a[k + 1], b[k + 1], b[k])) for a, b in zip(rows, rows[1:]) for k in range(4)]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    bmesh.ops.solidify(bm, geom=faces, thickness=thick)
    if stem:
        tube(curve([Vector(base) - Vector((0, 0, 0.02)), Vector(base) + d * stem * 0.15 + Vector((0, 0, stem * lift * 0.9)), start + d * 0.01], 4),
             max(0.006, thick * 1.2), "stem", 6)
    return add(bm, mat)


def plant():
    lathe([(0, 0), (0.125, 0), (0.14, 0.012), (0.172, 0.20), (0.187, 0.205), (0.194, 0.225), (0.194, 0.265), (0.186, 0.28), (0.166, 0.28), (0.160, 0.262), (0.160, 0.24), (0, 0.247)],
          (0, 0, 0), "cream", 24)
    lathe([(0.163, 0.150), (0.173, 0.153), (0.177, 0.175), (0.171, 0.178)], (0, 0, 0), "brass", 24)
    lathe([(0.161, 0.244), (0.11, 0.262), (0, 0.270)], (0, 0, 0), "soil", 24)
    rnd = random.Random(5)
    for k in range(9):
        inner = k >= 6
        yaw = math.radians((k * 60 if not inner else k * 120 + 30) + rnd.uniform(-8, 8))
        L = rnd.uniform(0.225, 0.25) if not inner else rnd.uniform(0.20, 0.22)
        leaf((math.cos(yaw) * 0.03, math.sin(yaw) * 0.03, 0.262), yaw, L, L * 1.02, 0.75 if not inner else 1.0,
             "leaf_light" if k % 3 == 0 else "leaf", (0.10 + 0.05 * (k % 2)) if not inner else 0.20, True, 0.008)


def floor_lamp():
    lathe([(0, 0), (0.16, 0), (0.172, 0.012), (0.172, 0.042), (0.158, 0.058), (0.06, 0.066), (0, 0.066)], (0, 0, 0), "wood", 24)
    lathe([(0.055, 0.062), (0.058, 0.082), (0.03, 0.10), (0.036, 0.12), (0.019, 0.145), (0.017, 1.16), (0.034, 1.18), (0.048, 1.22), (0.034, 1.26),
           (0.018, 1.28), (0.018, 1.70), (0, 1.70)], (0, 0, 0), "brass", 16)
    lathe([(0.226, 1.345), (0.236, 1.335), (0.240, 1.350), (0.212, 1.42), (0.178, 1.54), (0.150, 1.70), (0.146, 1.722), (0.136, 1.722), (0.139, 1.70),
           (0.166, 1.54), (0.200, 1.42), (0.226, 1.345)], (0, 0, 0), "shade", 28)
    for z, r in ((1.345, 0.239), (1.712, 0.150)):
        lathe([(r - 0.004, z - 0.010), (r + 0.006, z - 0.006), (r + 0.006, z + 0.006), (r - 0.004, z + 0.010)], (0, 0, 0), "brass", 28)
    lathe([(0, 1.80), (0.012, 1.795), (0.018, 1.78), (0.010, 1.765), (0.008, 1.70)], (0, 0, 0), "brass", 10)
    for a in (0, math.pi / 2):
        c, s = math.cos(a), math.sin(a)
        tube([(-c * 0.142, -s * 0.142, 1.705), (c * 0.142, s * 0.142, 1.705)], 0.006, "brass", 6)


def coffee_machine():
    # counter: same footprint and 0.90 m top as the first model
    box((1.20, 0.60, 0.80), (0, 0.01, 0.45), "wood", 0.02)
    box((1.16, 0.56, 0.06), (0, 0.01, 0.03), "wood_dark", 0.012)
    box((1.26, 0.68, 0.055), (0, 0, 0.8725), "white", 0.02, 3)
    for sx in (-1, 1):
        box((0.53, 0.03, 0.66), (sx * 0.29, -0.295, 0.45), "wood_light", 0.014, grain="z")
        lathe([(0, -0.036), (0.016, -0.033), (0.023, -0.022), (0.015, -0.010), (0.010, 0)], (sx * 0.075, -0.308, 0.56), "brass", 10, rot=(-math.pi / 2, 0, 0))
    x, z = -0.10, 0.90
    for dx in (-0.2, 0.2):
        for dy in (-0.16, 0.18):
            lathe([(0, 0), (0.028, 0), (0.032, 0.03), (0, 0.03)], (x + dx, dy, z), "copper", 10)
    box((0.52, 0.46, 0.075), (x, 0.0, z + 0.06), "cream", 0.025, 3)
    box((0.42, 0.21, 0.012), (x, -0.10, z + 0.100), "metal", 0.005, 1)
    for i in range(6):
        box((0.018, 0.17, 0.008), (x - 0.16 + i * 0.064, -0.10, z + 0.107), "black", 0.003, 1)
    box((0.48, 0.20, 0.30), (x, 0.12, z + 0.22), "cream", 0.025, 3)
    box((0.53, 0.45, 0.185), (x, 0.005, z + 0.405), "cream", 0.04, 3)
    box((0.535, 0.455, 0.018), (x, 0.005, z + 0.335), "copper", 0.008)
    box((0.42, 0.34, 0.02), (x, 0.01, z + 0.503), "metal", 0.008)
    lathe([(0, -0.02), (0.045, -0.02), (0.058, -0.012), (0.060, 0.01)], (x, -0.222, z + 0.415), "copper", 18, rot=(-math.pi / 2, 0, 0))
    lathe([(0, -0.025), (0.042, -0.025), (0.042, -0.015)], (x, -0.222, z + 0.415), "white", 18, rot=(-math.pi / 2, 0, 0))
    box((0.006, 0.006, 0.034), (x + 0.008, -0.248, z + 0.425), "book_red", 0.002, 1, rot=(0, 0.6, 0))
    for sx in (-1, 1):
        lathe([(0, -0.045), (0.026, -0.045), (0.032, -0.038), (0.032, -0.012), (0.036, 0)], (x + sx * 0.165, -0.222, z + 0.415), "copper", 14, rot=(-math.pi / 2, 0, 0))
    lathe([(0, 0), (0.045, 0), (0.050, 0.012), (0.050, 0.05), (0.036, 0.075), (0, 0.075)], (x, -0.10, z + 0.255), "metal", 16)
    tube([(x, -0.13, z + 0.275), (x, -0.20, z + 0.268)], 0.012, "metal", 8)
    tube([(x, -0.19, z + 0.268), (x, -0.215, z + 0.266), (x, -0.30, z + 0.258), (x, -0.315, z + 0.257)], [0.014, 0.020, 0.022, 0.014], "wood_dark", 10)
    tube([(x, -0.10, z + 0.26), (x, -0.10, z + 0.225)], [0.016, 0.010], "metal", 8)
    tube(curve([(x + 0.19, -0.16, z + 0.33), (x + 0.20, -0.19, z + 0.27), (x + 0.215, -0.20, z + 0.16)], 4), 0.009, "metal", 8)
    cup(x, -0.10, z + 0.11)
    lathe([(0.05, 0), (0.075, 0.015), (0.082, 0.07), (0.075, 0.075)], (x - 0.12, 0.05, z + 0.512), "glass", 16)
    lathe([(0, 0.105), (0.02, 0.10), (0.075, 0.092), (0.088, 0.085), (0.088, 0.072), (0, 0.072)], (x - 0.12, 0.05, z + 0.512), "copper", 16)
    for k, (cx, cy) in enumerate(((0.36, -0.12), (0.47, 0.02), (0.34, 0.10))):
        cup(cx, cy, 0.90, k * 2.0)


def cup(x, y, z, turn=0.3):
    lathe([(0, 0), (0.026, 0), (0.040, 0.02), (0.046, 0.065), (0.041, 0.065), (0.035, 0.03), (0, 0.024)], (x, y, z), "white", 14)
    lathe([(0.040, 0.052), (0, 0.054)], (x, y, z), "soil", 14)
    c, s = math.cos(turn), math.sin(turn)
    tube(curve([(x + c * 0.040, y + s * 0.040, z + 0.052), (x + c * 0.066, y + s * 0.066, z + 0.046), (x + c * 0.062, y + s * 0.062, z + 0.024), (x + c * 0.036, y + s * 0.036, z + 0.018)], 3), 0.006, "white", 6)


def round_table():
    lathe([(0, 0), (0.29, 0), (0.31, 0.014), (0.31, 0.045), (0.285, 0.065), (0.12, 0.085), (0.085, 0.10), (0.10, 0.13), (0.10, 0.15), (0.062, 0.18), (0.060, 0.22),
           (0.088, 0.34), (0.092, 0.40), (0.070, 0.50), (0.056, 0.55), (0.085, 0.58), (0.085, 0.61), (0.062, 0.63), (0.11, 0.69), (0.20, 0.72), (0, 0.72)],
          (0, 0, 0), "wood", 24)
    lathe([(0, 0.715), (0.55, 0.715), (0.575, 0.725), (0.575, 0.78), (0.56, 0.788), (0, 0.79)], (0, 0, 0), "wood_light", 40, grain="x")
    lathe([(0.560, 0.722), (0.598, 0.724), (0.604, 0.735), (0.604, 0.775), (0.598, 0.788), (0.580, 0.796), (0.564, 0.788)], (0, 0, 0), "brass", 40)


PIECES = {f.__name__: f for f in (dining_chair, armchair, sofa, bookshelf, exec_desk, office_chair, plant, floor_lamp, coffee_machine, round_table)}


# --------------------------------------------------------------------------- bake and export
def finish(name, out, tex):
    sc = bpy.context.scene
    bpy.ops.object.select_all(action="DESELECT")
    for o in PARTS:
        o.select_set(True)
    bpy.context.view_layer.objects.active = PARTS[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    PARTS.clear()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, correct_aspect=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new(name + "_color", tex, tex)
    for m in o.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = img
        m.node_tree.nodes.active = n
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 12
    sc.render.bake.margin = 6
    # an invisible floor keeps the feet a little darker
    bpy.ops.object.bake(type="EMIT")
    img.pack()
    final = bpy.data.materials.new("furniture")
    final.use_nodes = True
    nt = final.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.72
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = img
    nt.links.new(t.outputs[0], b.inputs["Base Color"])
    for p in o.data.polygons:
        p.material_index = 0
    o.data.materials.clear()
    o.data.materials.append(final)
    o.data.attributes.remove(o.data.attributes["grain"])
    quads = sum(1 for p in o.data.polygons if len(p.vertices) == 4)
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + ".glb"), export_format="GLB", use_selection=True,
                              export_image_format="JPEG", export_jpeg_quality=92)
    print("BUILT " + json.dumps({"name": name, "faces": len(o.data.polygons), "quads_pct": round(100 * quads / len(o.data.polygons)), "tris": tris,
                                 "size": [round(o.dimensions.x, 3), round(o.dimensions.z, 3), round(o.dimensions.y, 3)]}))


argv = sys.argv[sys.argv.index("--") + 1:]
out_dir = os.path.abspath(argv[0])
tex_size = int(argv[argv.index("--tex") + 1]) if "--tex" in argv else 1024
names = [a for a in argv[1:] if a in PIECES] or list(PIECES)
os.makedirs(out_dir, exist_ok=True)
for piece in names:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PIECES[piece]()
    finish(piece, out_dir, tex_size)
