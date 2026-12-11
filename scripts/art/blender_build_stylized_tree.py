#!/usr/bin/env python3
"""
Reconstructs the stylized fantasy tree from the multi-view reference sheet
in Blender headless, saving an editable .blend, exporting a Godot-ready .glb,
and rendering Front, Side, and 3/4 Perspective inspection views.
"""

from __future__ import annotations

import math
import os
import random
import sys

if "--textures" not in sys.argv:
    import bpy
    import bmesh
    import mathutils

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_BLEND = os.path.join(ROOT, "godot", "assets", "models", "stylized_oak_tree.blend")
OUT_GLB = os.path.join(ROOT, "godot", "assets", "models", "stylized_oak_tree.glb")
TEX_DIR = os.path.join(ROOT, "godot", "assets", "textures")
BARK_TEX = os.path.join(TEX_DIR, "stylized_tree_bark.png")
LEAF_TEX = os.path.join(TEX_DIR, "stylized_tree_leaf.png")
INSPECT_DIR = os.environ.get("TREE_INSPECT_DIR", os.path.join(ROOT, "art-production"))


def generate_painterly_textures() -> None:
    os.makedirs(TEX_DIR, exist_ok=True)
    rng = random.Random(42)

    # 1. Painterly bark texture (512x512): smooth organic umber & warm ochre brushstrokes
    bark = Image.new("RGBA", (512, 512), (88, 63, 46, 255))
    bd = ImageDraw.Draw(bark)
    for _ in range(380):
        x = rng.randrange(512)
        w = rng.randint(6, 20)
        tone = rng.choice([(72, 50, 36, 255), (104, 76, 56, 255), (122, 90, 66, 255), (82, 59, 43, 255)])
        y0 = rng.randrange(512)
        h = rng.randint(50, 170)
        bd.ellipse([x, y0, x + w, min(511, y0 + h)], fill=tone)
    bark.save(BARK_TEX)

    # 2. Painterly leaf blade texture (256x256, RGBA, rich sage-emerald painted leaf, no black outline)
    leaf = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    ld = ImageDraw.Draw(leaf)
    pts = [
        (128, 244), (92, 212), (54, 166), (44, 118), (68, 72), (102, 34),
        (128, 14),
        (154, 34), (188, 72), (212, 118), (202, 166), (164, 212),
    ]
    ld.polygon(pts, fill=(72, 122, 64, 255))
    ld.polygon([(128, 232), (82, 162), (76, 108), (128, 32), (180, 108), (174, 162)], fill=(108, 162, 86, 255))
    ld.polygon([(128, 160), (98, 112), (128, 28), (158, 112)], fill=(144, 194, 108, 255))
    ld.line([(128, 242), (128, 26)], fill=(178, 216, 132, 255), width=5)
    for vy, dx in [(190, 34), (150, 48), (110, 42), (72, 28)]:
        ld.line([(128, vy), (128 - dx, vy - 26)], fill=(156, 202, 116, 255), width=3)
        ld.line([(128, vy), (128 + dx, vy - 26)], fill=(156, 202, 116, 255), width=3)
    leaf.save(LEAF_TEX)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def eval_catmull_rom(pts: list[mathutils.Vector], t: float) -> mathutils.Vector:
    n = len(pts) - 1
    scaled = max(0.0, min(float(n), t * n))
    idx = min(n - 1, int(scaled))
    u = scaled - idx
    p0 = pts[max(0, idx - 1)]
    p1 = pts[idx]
    p2 = pts[min(n, idx + 1)]
    p3 = pts[min(n, idx + 2)]
    u2 = u * u
    u3 = u2 * u
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * u
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * u2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * u3
    )


def add_organic_branch(
    bm: bmesh.types.BMesh,
    pts: list[mathutils.Vector],
    radii: list[float],
    segments: int = 18,
    rings: int = 12,
    ridge_amp: float = 0.08,
    twist_turns: float = 0.65,
    moss_base: bool = False,
) -> None:
    vcol_layer = bm.loops.layers.color.get("Col")
    if vcol_layer is None:
        vcol_layer = bm.loops.layers.color.new("Col")
    uv_layer = bm.loops.layers.uv.get("UVMap")
    if uv_layer is None:
        uv_layer = bm.loops.layers.uv.new("UVMap")

    ring_verts: list[list[bmesh.types.BMVert]] = []
    for i in range(segments + 1):
        t = float(i) / float(segments)
        center = eval_catmull_rom(pts, t)
        t_next = min(1.0, t + 0.02)
        t_prev = max(0.0, t - 0.02)
        tangent = (eval_catmull_rom(pts, t_next) - eval_catmull_rom(pts, t_prev)).normalized()
        if tangent.length < 1e-4:
            tangent = mathutils.Vector((0.0, 0.0, 1.0))

        up_ref = mathutils.Vector((0.0, 1.0, 0.0)) if abs(tangent.y) < 0.9 else mathutils.Vector((1.0, 0.0, 0.0))
        binorm = tangent.cross(up_ref).normalized()
        norm = binorm.cross(tangent).normalized()

        # Interpolate radius
        r_idx = t * (len(radii) - 1)
        ri0 = min(len(radii) - 2, int(r_idx))
        rf = r_idx - ri0
        base_r = radii[ri0] * (1.0 - rf) + radii[ri0 + 1] * rf

        verts_row: list[bmesh.types.BMVert] = []
        for j in range(rings):
            ang = (float(j) / float(rings)) * math.tau
            ridge = 1.0 + ridge_amp * math.sin(ang * 5.0 + t * math.tau * twist_turns)
            r = base_r * ridge
            offset = (binorm * math.cos(ang) + norm * math.sin(ang)) * r
            v = bm.verts.new(center + offset)
            verts_row.append(v)
        ring_verts.append(verts_row)

    for i in range(segments):
        t0 = float(i) / float(segments)
        t1 = float(i + 1) / float(segments)
        for j in range(rings):
            jn = (j + 1) % rings
            v00 = ring_verts[i][j]
            v01 = ring_verts[i][jn]
            v11 = ring_verts[i + 1][jn]
            v10 = ring_verts[i + 1][j]
            face = bm.faces.new((v00, v01, v11, v10))
            face.smooth = True

            u0 = float(j) / float(rings) * 2.0
            u1 = float(j + 1) / float(rings) * 2.0
            uvs = [(u0, t0 * 3.0), (u1, t0 * 3.0), (u1, t1 * 3.0), (u0, t1 * 3.0)]
            for k, loop in enumerate(face.loops):
                loop[uv_layer].uv = uvs[k]
                z_h = loop.vert.co.z
                if moss_base and z_h < 0.55:
                    m = max(0.0, 1.0 - z_h / 0.55)
                    loop[vcol_layer] = (1.0 - 0.35 * m, 1.0 - 0.12 * m, 1.0 - 0.45 * m, 1.0)
                else:
                    # Subtle warm highlight along upper-facing side
                    lit = 0.85 + 0.15 * max(0.0, loop.vert.co.x * 0.3 + 0.5)
                    loop[vcol_layer] = (lit, lit * 0.96, lit * 0.92, 1.0)

    # Cap tip
    tip_c = eval_catmull_rom(pts, 1.0)
    tip_v = bm.verts.new(tip_c)
    last_row = ring_verts[-1]
    for j in range(rings):
        jn = (j + 1) % rings
        f = bm.faces.new((last_row[j], last_row[jn], tip_v))
        f.smooth = True


def build_trunk_and_roots() -> bpy.types.Object:
    bm = bmesh.new()

    # Main S-curved trunk matching VISTA FRONTAL, LATERAL & 3/4 (flared root collar at base)
    trunk_pts = [
        mathutils.Vector((0.02, 0.00, 0.00)),
        mathutils.Vector((-0.14, -0.03, 0.35)),
        mathutils.Vector((-0.34, -0.06, 0.78)),
        mathutils.Vector((-0.44, -0.08, 1.22)),
        mathutils.Vector((-0.06, 0.02, 1.82)),
        mathutils.Vector((0.26, 0.06, 2.38)),
        mathutils.Vector((0.12, 0.02, 2.98)),
        mathutils.Vector((-0.05, 0.00, 3.58)),
    ]
    trunk_radii = [0.52, 0.38, 0.31, 0.27, 0.22, 0.17, 0.11, 0.05]
    add_organic_branch(bm, trunk_pts, trunk_radii, segments=36, rings=16, ridge_amp=0.09, twist_turns=0.75, moss_base=True)

    # 6 Gnarled flared surface roots gripping Z=0.0 cleanly
    roots_spec = [
        ([(-0.06, -0.03, 0.38), (-0.40, -0.10, 0.18), (-0.80, -0.14, 0.05), (-1.10, -0.16, 0.00)], [0.24, 0.15, 0.07, 0.02]),
        ([(0.05, -0.06, 0.36), (0.36, -0.26, 0.16), (0.68, -0.44, 0.05), (0.94, -0.56, 0.00)], [0.22, 0.14, 0.07, 0.02]),
        ([(0.06, 0.04, 0.35), (0.44, 0.14, 0.15), (0.76, 0.22, 0.04), (1.00, 0.28, 0.00)], [0.21, 0.13, 0.06, 0.02]),
        ([(-0.05, 0.08, 0.35), (-0.34, 0.36, 0.15), (-0.60, 0.58, 0.04), (-0.82, 0.72, 0.00)], [0.20, 0.12, 0.06, 0.02]),
        ([(-0.08, -0.08, 0.32), (-0.30, -0.42, 0.14), (-0.48, -0.70, 0.04), (-0.64, -0.88, 0.00)], [0.18, 0.11, 0.05, 0.02]),
        ([(0.02, 0.10, 0.32), (0.14, 0.44, 0.13), (0.24, 0.72, 0.04), (0.32, 0.90, 0.00)], [0.17, 0.10, 0.05, 0.02]),
    ]
    for pts, rads in roots_spec:
        add_organic_branch(bm, [mathutils.Vector(p) for p in pts], rads, segments=14, rings=10, ridge_amp=0.08, twist_turns=0.35, moss_base=True)

    # 4 Major Limbs + Secondary Forks flowing out from trunk spine
    limbs_spec = [
        # Lower-left limb (Z ~ 1.62 -> 2.38)
        ([(-0.14, -0.01, 1.60), (-0.54, -0.10, 1.92), (-0.95, -0.16, 2.24), (-1.18, -0.18, 2.38)], [0.18, 0.11, 0.065, 0.03]),
        # Lower-right limb (Z ~ 1.85 -> 2.28)
        ([(0.08, 0.02, 1.84), (0.55, -0.06, 2.02), (0.92, -0.14, 2.18), (1.14, -0.18, 2.28)], [0.16, 0.10, 0.055, 0.025]),
        # Mid-left upper limb (Z ~ 2.40 -> 3.14)
        ([(0.16, 0.04, 2.38), (-0.28, 0.02, 2.75), (-0.72, -0.04, 2.98), (-1.02, -0.06, 3.14)], [0.14, 0.09, 0.055, 0.025]),
        # Upper-right limb (Z ~ 2.74 -> 3.36)
        ([(0.12, 0.03, 2.74), (0.52, 0.12, 3.02), (0.82, 0.18, 3.24), (1.02, 0.22, 3.36)], [0.12, 0.075, 0.045, 0.02]),
        # Back-depth limb for 3D fullness in lateral/top views
        ([(0.04, 0.05, 2.58), (-0.08, 0.48, 2.86), (-0.18, 0.84, 3.08)], [0.11, 0.07, 0.03]),
    ]
    for pts, rads in limbs_spec:
        add_organic_branch(bm, [mathutils.Vector(p) for p in pts], rads, segments=14, rings=10, ridge_amp=0.06, twist_turns=0.4)

    mesh = bpy.data.meshes.new("Trunk_And_Branches_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Trunk_And_Branches", mesh)
    return obj


def add_leaf_blade(
    bm: bmesh.types.BMesh,
    pos: mathutils.Vector,
    rot_mat: mathutils.Matrix,
    length: float,
    width: float,
    color: tuple[float, float, float, float],
) -> None:
    vcol_layer = bm.loops.layers.color.get("Col")
    if vcol_layer is None:
        vcol_layer = bm.loops.layers.color.new("Col")
    uv_layer = bm.loops.layers.uv.get("UVMap")
    if uv_layer is None:
        uv_layer = bm.loops.layers.uv.new("UVMap")

    # 6-vertex cupped leaf blade (base, mid-L, mid-C, mid-R, tip)
    cup = length * 0.10
    local_pts = [
        mathutils.Vector((0.0, 0.0, 0.0)),
        mathutils.Vector((-width * 0.5, length * 0.45, -cup)),
        mathutils.Vector((0.0, length * 0.50, cup * 0.5)),
        mathutils.Vector((width * 0.5, length * 0.45, -cup)),
        mathutils.Vector((0.0, length, -cup * 1.4)),
    ]
    uvs = [
        (0.5, 0.04),
        (0.08, 0.48),
        (0.5, 0.50),
        (0.92, 0.48),
        (0.5, 0.96),
    ]
    bverts = [bm.verts.new(pos + rot_mat @ lp) for lp in local_pts]

    tris = [(0, 1, 2), (0, 2, 3), (1, 4, 2), (2, 4, 3)]
    for i0, i1, i2 in tris:
        f = bm.faces.new((bverts[i0], bverts[i1], bverts[i2]))
        f.smooth = True
        tri_idx = (i0, i1, i2)
        for k, loop in enumerate(f.loops):
            loop[uv_layer].uv = uvs[tri_idx[k]]
            loop[vcol_layer] = color


def build_foliage_cluster(
    name: str,
    center: mathutils.Vector,
    radii: mathutils.Vector,
    rosette_count: int,
    seed: int,
) -> bpy.types.Object:
    rng = random.Random(seed)
    bm = bmesh.new()

    # Subtle AO/sunlight multipliers (texture itself carries the rich green palette for glTF/Godot)
    col_shadow = (0.48, 0.56, 0.48, 1.0)
    col_mid = (0.78, 0.88, 0.74, 1.0)
    col_top = (1.00, 1.00, 0.86, 1.0)

    # Distribute layered rosettes over volumetric ellipsoid shell + inner core
    for r_idx in range(rosette_count):
        # Fibonacci-like + jittered distributionbiased toward upper dome & rim
        phi = math.acos(1.0 - 2.0 * ((r_idx + 0.5) / float(rosette_count)))
        theta = r_idx * 2.399963 + rng.uniform(-0.25, 0.25)
        shell_r = rng.uniform(0.62, 1.02)

        dir_v = mathutils.Vector((
            math.sin(phi) * math.cos(theta),
            math.sin(phi) * math.sin(theta),
            math.cos(phi) * 0.82,
        ))
        ros_pos = center + mathutils.Vector((
            dir_v.x * radii.x * shell_r,
            dir_v.y * radii.y * shell_r,
            dir_v.z * radii.z * shell_r,
        ))

        # Height factor within cluster [-1 .. +1] drives painterly shading
        h_norm = clamp_val((dir_v.z + 0.7) / 1.6, 0.0, 1.0)
        if h_norm < 0.38:
            t_col = h_norm / 0.38
            base_col = lerp_col(col_shadow, col_mid, t_col)
        else:
            t_col = (h_norm - 0.38) / 0.62
            base_col = lerp_col(col_mid, col_top, t_col)

        # Each rosette has 6-8 layered leaf blades fanning outward
        blades = rng.randint(6, 8)
        yaw_base = math.atan2(dir_v.y, dir_v.x) - math.pi * 0.5 + rng.uniform(-0.3, 0.3)
        pitch_base = rng.uniform(-0.48, 0.12) - (1.0 - h_norm) * 0.28
        for b in range(blades):
            ang_off = (float(b) / float(blades)) * math.tau + rng.uniform(-0.18, 0.18)
            pitch = pitch_base + rng.uniform(-0.18, 0.18)
            roll = rng.uniform(-0.22, 0.22)
            rot = mathutils.Euler((pitch, roll, yaw_base + ang_off), "XYZ").to_matrix()
            leaf_len = rng.uniform(0.28, 0.42) * (0.9 + 0.2 * h_norm)
            leaf_w = leaf_len * rng.uniform(0.66, 0.80)
            jitter = rng.uniform(0.93, 1.07)
            c_final = (
                min(1.0, base_col[0] * jitter),
                min(1.0, base_col[1] * jitter),
                min(1.0, base_col[2] * jitter),
                1.0,
            )
            add_leaf_blade(bm, ros_pos, rot, leaf_len, leaf_w, c_final)

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    return obj


def clamp_val(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def lerp_col(a: tuple[float, float, float, float], b: tuple[float, float, float, float], t: float) -> tuple[float, float, float, float]:
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        1.0,
    )


def create_bark_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("StylizedTree_Bark")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.88

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(BARK_TEX)

    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Col"

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0

    nt.links.new(tex.outputs["Color"], mix.inputs["A"])
    nt.links.new(vcol.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_foliage_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("StylizedTree_Foliage")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.86
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.12

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(LEAF_TEX)

    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
        mat.alpha_threshold = 0.45
    return mat


def render_inspection_views(tree_root: bpy.types.Object) -> None:
    os.makedirs(INSPECT_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 768
    scene.render.resolution_y = 768
    scene.world = bpy.data.worlds.new("InspectWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.78, 0.78, 0.76, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    sun = bpy.data.lights.new("InspectSun", type="SUN")
    sun.energy = 2.6
    sun_obj = bpy.data.objects.new("InspectSun", sun)
    sun_obj.rotation_euler = (math.radians(48), math.radians(15), math.radians(-35))
    scene.collection.objects.link(sun_obj)

    cam_data = bpy.data.cameras.new("InspectCam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("InspectCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    views = [
        ("tree_inspect_front.png", mathutils.Vector((0.0, -7.2, 2.25)), mathutils.Vector((0.0, 0.0, 2.05))),
        ("tree_inspect_side.png", mathutils.Vector((7.2, 0.0, 2.25)), mathutils.Vector((0.0, 0.0, 2.05))),
        ("tree_inspect_3_4.png", mathutils.Vector((5.2, -5.2, 2.75)), mathutils.Vector((0.0, 0.0, 2.05))),
    ]
    for fname, cam_pos, target in views:
        cam_obj.location = cam_pos
        direction = target - cam_pos
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(INSPECT_DIR, fname)
        bpy.ops.render.render(write_still=True)
        print("Rendered:", scene.render.filepath)


def main() -> None:
    clear_scene()

    scene = bpy.context.scene
    tree_col = bpy.data.collections.new("StylizedOakTree")
    scene.collection.children.link(tree_col)

    fol_col = bpy.data.collections.new("FoliageClusters")
    tree_col.children.link(fol_col)

    bark_mat = create_bark_material()
    fol_mat = create_foliage_material()

    root_empty = bpy.data.objects.new("StylizedOakTree_Root", None)
    tree_col.objects.link(root_empty)

    trunk_obj = build_trunk_and_roots()
    trunk_obj.data.materials.append(bark_mat)
    trunk_obj.parent = root_empty
    tree_col.objects.link(trunk_obj)

    # 6 Independent volumetric foliage clusters matching VISTA FRONTAL, LATERAL & SUPERIOR
    clusters = [
        ("Foliage_LowerLeft",  mathutils.Vector((-1.15, -0.18, 2.44)), mathutils.Vector((0.78, 0.64, 0.48)), 42, 101),
        ("Foliage_LowerRight", mathutils.Vector((1.12, -0.18, 2.36)),  mathutils.Vector((0.70, 0.58, 0.44)), 38, 202),
        ("Foliage_MidLeft",    mathutils.Vector((-0.88, -0.04, 3.20)), mathutils.Vector((0.86, 0.70, 0.52)), 46, 303),
        ("Foliage_UpperRight", mathutils.Vector((0.88, 0.16, 3.42)),   mathutils.Vector((0.78, 0.66, 0.50)), 44, 404),
        ("Foliage_Back",       mathutils.Vector((-0.18, 0.78, 3.18)),  mathutils.Vector((0.76, 0.62, 0.48)), 38, 505),
        ("Foliage_ApexCrown",  mathutils.Vector((-0.04, 0.02, 3.88)),  mathutils.Vector((0.96, 0.78, 0.56)), 54, 606),
    ]
    export_objs = [root_empty, trunk_obj]
    for cname, cpos, cradii, rcount, seed in clusters:
        cobj = build_foliage_cluster(cname, cpos, cradii, rcount, seed)
        cobj.data.materials.append(fol_mat)
        cobj.parent = root_empty
        fol_col.objects.link(cobj)
        export_objs.append(cobj)

    # Save editable .blend
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("Saved editable .blend:", OUT_BLEND)

    # Export .glb for Godot 4.7
    for o in bpy.context.scene.objects:
        o.select_set(o in export_objs)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
    )
    print("Exported Godot .glb:", OUT_GLB)

    render_inspection_views(root_empty)


if __name__ == "__main__":
    if "--textures" in sys.argv:
        from PIL import Image, ImageDraw
        generate_painterly_textures()
        print("Textures generated.")
    else:
        main()
