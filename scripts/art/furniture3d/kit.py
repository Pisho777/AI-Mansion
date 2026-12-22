"""Toolkit for our furniture: painted materials, rounded parts, bake and export."""
import json
import math
import os
import random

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
    "marble": ("f3ede1", "ddd3c4", "cloth", 0.5),
    "marble_dark": ("dcd2c2", "c4b8a7", "cloth", 0.5),
    "lilac": ("9a86cc", "7f6bb4", "cloth", 0.8),
    "linen": ("faf6ee", "e8e0d2", "cloth", 0.6),
    "mint": ("6fbf9f", "58a688", "cloth", 1.0),
    "gold_cloth": ("e9bd55", "cf9f3c", "cloth", 1.0),
    "mirror": ("cfe3ea", "b4d0dc", "cloth", 0.4),
    "iron": ("4a4d5a", "393c48", "flat", 1.0),
    "sea": ("5a9bc0", "3f7da6", "cloth", 1.0),
    "sky": ("a9d4e8", "cfe8f0", "cloth", 0.7),
    "hill": ("6da55a", "558c48", "cloth", 1.2),
    "mount": ("7d93b5", "667ca0", "cloth", 1.2),
    "sun": ("ffe9a8", "ffdd86", "flat", 1.0),
    "sand": ("e8d3a2", "d8be87", "cloth", 1.0),
    "pink": ("ee8fae", "d97396", "cloth", 2.0),
    "soot": ("3b3233", "2a2425", "cloth", 1.0),
    "flame": ("ffd782", "ffc55c", "glow", 1.0),
    "ember": ("ff8a3a", "f0602a", "glow", 1.0),
    "lantern": ("ffe9b0", "ffdc90", "glow", 1.0),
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
    if kind in ("flat", "glow"):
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
    ln((mix if kind == "glow" else m2).outputs[0], em.inputs[0])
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


# --------------------------------------------------------------------------- bake and export
def finish(name, out, tex, glow_strength=1.6):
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
    glows = any(MATS[m.name][2] == "glow" for m in o.data.materials)
    img = bpy.data.images.new(name + "_color", tex, tex)
    light = bpy.data.images.new(name + "_glow", tex // 2, tex // 2) if glows else None

    def bake(target):
        for m in o.data.materials:
            n = m.node_tree.nodes.new("ShaderNodeTexImage")
            n.image = target
            m.node_tree.nodes.active = n
        bpy.ops.object.bake(type="EMIT")
        target.pack()

    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 12
    sc.render.bake.margin = 6
    # an invisible floor keeps the feet a little darker
    bake(img)
    if light:  # flames and lamps: a second picture, black everywhere else
        for m in o.data.materials:
            if MATS[m.name][2] != "glow":
                next(n for n in m.node_tree.nodes if n.type == "EMISSION").inputs["Strength"].default_value = 0
        bake(light)
    final = bpy.data.materials.new("furniture")
    final.use_nodes = True
    nt = final.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.72
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = img
    nt.links.new(t.outputs[0], b.inputs["Base Color"])
    if light:
        t2 = nt.nodes.new("ShaderNodeTexImage")
        t2.image = light
        nt.links.new(t2.outputs[0], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = glow_strength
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
