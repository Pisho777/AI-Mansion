#!/usr/bin/env python3
"""
Builds the 6-piece Modular Hedge Family (Cerca Viva Modular) for AI MANSION:
1. hedge_straight.glb       (1.00 x 0.50 x 1.00 m)
2. hedge_corner_square.glb  (0.75 x 0.75 x 1.00 m, 90-deg L-bend)
3. hedge_corner_round.glb   (0.75 x 0.75 x 1.00 m, curved L-bend)
4. hedge_end_cap.glb        (0.75 x 0.50 x 1.00 m, rounded bush terminal)
5. hedge_t_junction.glb     (1.00 x 0.75 x 1.00 m, 3-way T)
6. hedge_cross.glb          (1.00 x 1.00 x 1.00 m, 4-way cross)

Saves editable modular_hedges.blend, exports individual GLBs, and renders
assembly test views (3/4 perspective and top-down).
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
MODELS_DIR = os.path.join(ROOT, "godot", "assets", "models")
TEX_DIR = os.path.join(ROOT, "godot", "assets", "textures")
OUT_BLEND = os.path.join(MODELS_DIR, "modular_hedges.blend")
CORE_TEX = os.path.join(TEX_DIR, "hedge_painterly.png")
LEAF_TEX = os.path.join(TEX_DIR, "hedge_leaf.png")
INSPECT_DIR = os.environ.get("HEDGE_INSPECT_DIR", os.path.join(ROOT, "art-production"))

HALF_W = 0.25   # 0.50 m total hedge thickness
HEIGHT = 1.00   # 1.00 m hedge height


def generate_textures() -> None:
    from PIL import Image, ImageDraw
    os.makedirs(TEX_DIR, exist_ok=True)
    rng = random.Random(77)

    # 1. Painterly dense boxwood core texture (512x512) - Arcane-inspired brushstrokes
    core = Image.new("RGBA", (512, 512), (62, 102, 52, 255))
    cd = ImageDraw.Draw(core)
    palette = [
        (44, 76, 38, 255),
        (54, 92, 46, 255),
        (74, 118, 58, 255),
        (92, 138, 68, 255),
        (110, 154, 78, 255),
    ]
    for _ in range(1600):
        cx = rng.randrange(512)
        cy = rng.randrange(512)
        rx = rng.randint(10, 26)
        ry = rng.randint(7, 18)
        col = rng.choice(palette)
        cd.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=col)
    core.save(CORE_TEX)

    # 2. Painterly boxwood leaf cluster card (256x256 RGBA, no black outline)
    leaf = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    ld = ImageDraw.Draw(leaf)
    # 3-leaf sprig cluster for natural dense boxwood look
    sprigs = [
        [(128, 236), (92, 178), (88, 108), (128, 24), (168, 108), (164, 178)],
        [(112, 210), (54, 168), (34, 112), (56, 62), (104, 106), (122, 172)],
        [(144, 210), (202, 168), (222, 112), (200, 62), (152, 106), (134, 172)],
    ]
    fills = [(76, 124, 58, 255), (96, 148, 70, 255), (118, 170, 82, 255)]
    for idx, poly in enumerate(sprigs):
        ld.polygon(poly, fill=fills[idx % len(fills)])
    # Soft center highlight
    ld.polygon([(128, 210), (104, 146), (128, 44), (152, 146)], fill=(136, 184, 92, 255))
    ld.line([(128, 224), (128, 52)], fill=(154, 198, 108, 255), width=4)
    leaf.save(LEAF_TEX)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_core_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("Hedge_Core_Painterly")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.88
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.14

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(CORE_TEX)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_leaf_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("Hedge_Leaves_Painterly")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.84
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.15

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(LEAF_TEX)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
        mat.alpha_threshold = 0.45
    return mat


def _apply_box_uvs_and_organic_bevel(bm: bmesh.types.BMesh, seed: int, connector_planes: list[tuple[str, float]]) -> None:
    """
    Subdivides & slightly undulates non-connector surfaces for an organic
    hand-trimmed bush silhouette while keeping connector faces flush at ±0.50m.
    """
    rng = random.Random(seed)
    uv_layer = bm.loops.layers.uv.get("UVMap")
    if uv_layer is None:
        uv_layer = bm.loops.layers.uv.new("UVMap")

    # Gentle organic displacement on interior/top/side verts (never move connector edge X/Y!)
    for v in bm.verts:
        on_conn = False
        for axis, val in connector_planes:
            coord = v.co.x if axis == "x" else v.co.y
            if abs(coord - val) < 0.015:
                on_conn = True
                break
        if v.co.z < 0.02:
            v.co.z = 0.0
            continue
        # Soft top crown arch + organic undulation
        if v.co.z > HEIGHT - 0.12:
            v.co.z += rng.uniform(-0.025, 0.035)
        if not on_conn:
            v.co.x += rng.uniform(-0.018, 0.018)
            v.co.y += rng.uniform(-0.018, 0.018)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
        n = f.normal
        for loop in f.loops:
            co = loop.vert.co
            if abs(n.z) > 0.6:
                loop[uv_layer].uv = (co.x * 1.2 + 0.5, co.y * 1.2 + 0.5)
            elif abs(n.x) > abs(n.y):
                loop[uv_layer].uv = (co.y * 1.2 + 0.5, co.z * 1.0)
            else:
                loop[uv_layer].uv = (co.x * 1.2 + 0.5, co.z * 1.0)


def _add_prism_arm(bm: bmesh.types.BMesh, x0: float, x1: float, y0: float, y1: float, nx: int, ny: int, nz: int) -> None:
    """Adds a subdivided, softly beveled rectangular bush arm from [x0..x1] x [y0..y1] x [0..HEIGHT]."""
    grid = []
    for ix in range(nx + 1):
        tx = float(ix) / float(nx)
        x = x0 + (x1 - x0) * tx
        col_y = []
        for iy in range(ny + 1):
            ty = float(iy) / float(ny)
            y = y0 + (y1 - y0) * ty
            col_z = []
            for iz in range(nz + 1):
                tz = float(iz) / float(nz)
                z = HEIGHT * tz
                # Slight top chamfer
                inset = 0.04 if iz == nz else 0.0
                vx = x
                vy = y
                if inset > 0.0:
                    if ix == 0 and abs(x) < 0.49: vx += inset
                    if ix == nx and abs(x) < 0.49: vx -= inset
                    if iy == 0 and abs(y) < 0.49: vy += inset
                    if iy == ny and abs(y) < 0.49: vy -= inset
                col_z.append((vx, vy, z))
            col_y.append(col_z)
        grid.append(col_y)

    # Use bmesh cube + subdivide cleanly for manifold watertight geometry
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    sx, sy, sz = (x1 - x0), (y1 - y0), HEIGHT
    cx, cy, cz = (x0 + x1) * 0.5, (y0 + y1) * 0.5, HEIGHT * 0.5
    for v in verts:
        v.co.x = cx + v.co.x * sx
        v.co.y = cy + v.co.y * sy
        v.co.z = cz + v.co.z * sz
    # Subdivide edges of this cube
    edges = list({e for v in verts for e in v.link_edges})
    bmesh.ops.subdivide_edges(bm, edges=edges, cuts=3, use_grid_fill=True)


def _scatter_foliage_cards(bm_leaves: bmesh.types.BMesh, core_bm: bmesh.types.BMesh, seed: int, count: int, connector_planes: list[tuple[str, float]]) -> None:
    """Scatters protruding 3D leaf-cluster sprigs on the exterior of core_bm, keeping connector planes clean."""
    rng = random.Random(seed)
    uv_layer = bm_leaves.loops.layers.uv.get("UVMap")
    if uv_layer is None:
        uv_layer = bm_leaves.loops.layers.uv.new("UVMap")

    core_bm.faces.ensure_lookup_table()
    # Filter candidate faces (exclude bottom Z=0 and flat connector end faces)
    cand_faces = []
    for f in core_bm.faces:
        c = f.calc_center_median()
        if c.z < 0.14 or f.normal.z < -0.5:
            continue
        near_conn = False
        for axis, val in connector_planes:
            coord = c.x if axis == "x" else c.y
            if abs(coord - val) < 0.08:
                near_conn = True
                break
        if not near_conn:
            cand_faces.append(f)

    if not cand_faces:
        return

    for _ in range(count):
        f = rng.choice(cand_faces)
        c = f.calc_center_median()
        n = f.normal.normalized()
        # Slight jitter inside face
        v_rand = rng.choice(f.verts).co
        pos = c.lerp(v_rand, rng.uniform(0.0, 0.55)) - n * 0.02

        # Orient leaf sprig outward + tilted upward/outward naturally
        up_ref = mathutils.Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else mathutils.Vector((1.0, 0.0, 0.0))
        tan = n.cross(up_ref).normalized()
        bitan = n.cross(tan).normalized()
        rot_ang = rng.uniform(0.0, math.tau)
        tilt = rng.uniform(0.10, 0.28)
        w_sz = rng.uniform(0.15, 0.23)
        h_sz = w_sz * rng.uniform(0.92, 1.10)

        dir_u = (tan * math.cos(rot_ang) + bitan * math.sin(rot_ang)) * (w_sz * 0.5)
        dir_v = ((-tan * math.sin(rot_ang) + bitan * math.cos(rot_ang)) * (1.0 - tilt * 0.3) + n * tilt).normalized() * h_sz

        p0 = pos - dir_u
        p1 = pos + dir_u
        p2 = pos + dir_u * 0.85 + dir_v + n * 0.03
        p3 = pos - dir_u * 0.85 + dir_v + n * 0.03
        bv = [bm_leaves.verts.new(p) for p in (p0, p1, p2, p3)]
        lf = bm_leaves.faces.new(bv)
        lf.smooth = True
        uvs = [(0.04, 0.04), (0.96, 0.04), (0.96, 0.96), (0.04, 0.96)]
        for k, loop in enumerate(lf.loops):
            loop[uv_layer].uv = uvs[k]


def build_curved_corner_core(bm: bmesh.types.BMesh) -> None:
    """
    Builds a smooth 90-degree curved L-hedge sweeping between East (+0.50, 0)
    and South (0, -0.50) with exact [-0.25, +0.25] connector cross-sections.
    """
    # Arc center at (+0.50, -0.50), centerline radius R = 0.50 -> inner R = 0.25, outer R = 0.75
    arc_cx, arc_cy = 0.50, -0.50
    steps = 12
    z_rings = [0.0, 0.32, 0.68, 0.94, HEIGHT]
    ring_verts = []
    for i in range(steps + 1):
        # theta from pi (X=0, Y=-0.50) to pi/2 (X=0.50, Y=0)
        theta = math.pi - (float(i) / float(steps)) * (math.pi * 0.5)
        ct, st = math.cos(theta), math.sin(theta)
        sec = []
        # Cross-section loop around the arc: inner wall (bottom->top), top, outer wall (top->bottom)
        for z in z_rings:
            r_in = 0.25 + (0.03 if z >= HEIGHT - 0.01 else 0.0)
            sec.append(bm.verts.new((arc_cx + ct * r_in, arc_cy + st * r_in, z)))
        for z in reversed(z_rings):
            r_out = 0.75 - (0.03 if z >= HEIGHT - 0.01 else 0.0)
            sec.append(bm.verts.new((arc_cx + ct * r_out, arc_cy + st * r_out, z)))
        ring_verts.append(sec)

    m = len(ring_verts[0])
    for i in range(steps):
        for j in range(m):
            jn = (j + 1) % m
            bm.faces.new((ring_verts[i][j], ring_verts[i + 1][j], ring_verts[i + 1][jn], ring_verts[i][jn]))
    # Cap both connector ends
    bm.faces.new(ring_verts[0][::-1])
    bm.faces.new(ring_verts[-1])


def build_end_cap_core(bm: bmesh.types.BMesh) -> None:
    """
    Connector face at X = -0.50 (Y in [-0.25, +0.25]), extending to X = 0.00
    and rounding smoothly to a hemispherical bush tip at X = +0.25.
    """
    steps_x = 8
    z_rings = [0.0, 0.32, 0.68, 0.94, HEIGHT]
    sections = []
    for i in range(steps_x + 1):
        t = float(i) / float(steps_x)
        x = -0.50 + t * 0.75 # -0.50 -> +0.25
        # Half-width stays 0.25 from -0.50 to 0.00, then tapers spherically from 0.00 to +0.25
        if x <= 0.0:
            hw = HALF_W
            z_scale = 1.0
        else:
            u = x / 0.25
            hw = max(0.03, HALF_W * math.sqrt(max(0.0, 1.0 - u * u * 0.92)))
            z_scale = max(0.25, math.sqrt(max(0.0, 1.0 - u * u * 0.45)))
        sec = []
        for z in z_rings:
            top_in = 0.03 if z >= HEIGHT - 0.01 else 0.0
            sec.append(bm.verts.new((x, -(hw - top_in), z * z_scale)))
        for z in reversed(z_rings):
            top_in = 0.03 if z >= HEIGHT - 0.01 else 0.0
            sec.append(bm.verts.new((x, (hw - top_in), z * z_scale)))
        sections.append(sec)

    m = len(sections[0])
    for i in range(steps_x):
        for j in range(m):
            jn = (j + 1) % m
            bm.faces.new((sections[i][j], sections[i + 1][j], sections[i + 1][jn], sections[i][jn]))
    bm.faces.new(sections[0][::-1])
    bm.faces.new(sections[-1])


def create_hedge_module(
    name: str,
    kind: str,
    seed: int,
    core_mat: bpy.types.Material,
    leaf_mat: bpy.types.Material,
    collection: bpy.types.Collection,
) -> bpy.types.Object:
    root = bpy.data.objects.new(name, None)
    collection.objects.link(root)

    bm_core = bmesh.new()
    bm_leaves = bmesh.new()
    conns: list[tuple[str, float]] = []

    if kind == "straight":
        _add_prism_arm(bm_core, -0.50, 0.50, -HALF_W, HALF_W, 8, 4, 6)
        conns = [("x", -0.50), ("x", 0.50)]
        leaf_count = 200
    elif kind == "corner_square":
        _add_prism_arm(bm_core, -HALF_W, 0.50, -HALF_W, HALF_W, 6, 4, 6)
        _add_prism_arm(bm_core, -HALF_W, HALF_W, -0.50, -HALF_W, 4, 3, 6)
        bmesh.ops.remove_doubles(bm_core, verts=bm_core.verts, dist=0.002)
        conns = [("x", 0.50), ("y", -0.50)]
        leaf_count = 220
    elif kind == "corner_round":
        build_curved_corner_core(bm_core)
        conns = [("x", 0.50), ("y", -0.50)]
        leaf_count = 220
    elif kind == "end_cap":
        build_end_cap_core(bm_core)
        conns = [("x", -0.50)]
        leaf_count = 180
    elif kind == "t_junction":
        _add_prism_arm(bm_core, -0.50, 0.50, -HALF_W, HALF_W, 8, 4, 6)
        _add_prism_arm(bm_core, -HALF_W, HALF_W, -0.50, -HALF_W, 4, 3, 6)
        bmesh.ops.remove_doubles(bm_core, verts=bm_core.verts, dist=0.002)
        conns = [("x", -0.50), ("x", 0.50), ("y", -0.50)]
        leaf_count = 240
    else:  # cross
        _add_prism_arm(bm_core, -0.50, 0.50, -HALF_W, HALF_W, 8, 4, 6)
        _add_prism_arm(bm_core, -HALF_W, HALF_W, -0.50, -HALF_W, 4, 3, 6)
        _add_prism_arm(bm_core, -HALF_W, HALF_W, HALF_W, 0.50, 4, 3, 6)
        bmesh.ops.remove_doubles(bm_core, verts=bm_core.verts, dist=0.002)
        conns = [("x", -0.50), ("x", 0.50), ("y", -0.50), ("y", 0.50)]
        leaf_count = 270

    _apply_box_uvs_and_organic_bevel(bm_core, seed, conns)
    _scatter_foliage_cards(bm_leaves, bm_core, seed + 50, leaf_count, conns)

    core_mesh = bpy.data.meshes.new(name + "_Core_Mesh")
    bm_core.to_mesh(core_mesh)
    bm_core.free()
    core_obj = bpy.data.objects.new(name + "_Core", core_mesh)
    core_obj.data.materials.append(core_mat)
    core_obj.parent = root
    collection.objects.link(core_obj)

    leaf_mesh = bpy.data.meshes.new(name + "_Leaves_Mesh")
    bm_leaves.to_mesh(leaf_mesh)
    bm_leaves.free()
    leaf_obj = bpy.data.objects.new(name + "_Leaves", leaf_mesh)
    leaf_obj.data.materials.append(leaf_mat)
    leaf_obj.parent = root
    collection.objects.link(leaf_obj)

    return root


def export_module_glb(root_obj: bpy.types.Object, out_path: str) -> None:
    objs = [root_obj] + list(root_obj.children_recursive)
    for o in bpy.context.scene.objects:
        o.select_set(o in objs)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
    )
    print("Exported GLB:", out_path)


def build_assembly_demo_and_render(modules: dict[str, bpy.types.Object], demo_col: bpy.types.Collection) -> None:
    def place_inst(kind: str, loc: tuple[float, float, float], yaw_deg: float) -> None:
        src = modules[kind]
        for child in src.children:
            dup = child.copy()
            dup.data = child.data
            dup.parent = None
            dup.location = loc
            dup.rotation_euler = (0.0, 0.0, math.radians(yaw_deg))
            demo_col.objects.link(dup)

    # 1. Closed rectangular enclosure with 4 square corners (at X: [-4..0], Y: [0..3])
    place_inst("corner_square", (-4.0, 3.0, 0.0), 0.0)
    place_inst("straight", (-3.0, 3.0, 0.0), 0.0)
    place_inst("straight", (-2.0, 3.0, 0.0), 0.0)
    place_inst("t_junction", (-1.0, 3.0, 0.0), 0.0) # internal divider!
    place_inst("straight", (0.0, 3.0, 0.0), 0.0)
    place_inst("corner_square", (1.0, 3.0, 0.0), -90.0)
    place_inst("straight", (1.0, 2.0, 0.0), 90.0)
    place_inst("straight", (1.0, 1.0, 0.0), 90.0)
    place_inst("corner_square", (1.0, 0.0, 0.0), 180.0)
    place_inst("straight", (0.0, 0.0, 0.0), 0.0)
    place_inst("straight", (-1.0, 0.0, 0.0), 0.0)
    place_inst("straight", (-2.0, 0.0, 0.0), 0.0)
    place_inst("straight", (-3.0, 0.0, 0.0), 0.0)
    place_inst("corner_square", (-4.0, 0.0, 0.0), 90.0)
    place_inst("straight", (-4.0, 1.0, 0.0), 90.0)
    place_inst("straight", (-4.0, 2.0, 0.0), 90.0)
    # T-junction internal divider ending in an End Cap!
    place_inst("straight", (-1.0, 2.0, 0.0), 90.0)
    place_inst("end_cap", (-1.0, 1.0, 0.0), -90.0)

    # 2. Rounded-corner enclosure + Cross junction structure (at X: [3..6], Y: [0..3])
    place_inst("corner_round", (3.0, 3.0, 0.0), 0.0)
    place_inst("straight", (4.0, 3.0, 0.0), 0.0)
    place_inst("corner_round", (5.0, 3.0, 0.0), -90.0)
    place_inst("straight", (5.0, 2.0, 0.0), 90.0)
    place_inst("corner_round", (5.0, 1.0, 0.0), 180.0)
    place_inst("end_cap", (4.0, 1.0, 0.0), 180.0)

    # 3. Cross junction + 4 terminals (at X: [0, -2.5])
    place_inst("cross", (0.0, -2.5, 0.0), 0.0)
    place_inst("end_cap", (1.0, -2.5, 0.0), 0.0)
    place_inst("end_cap", (-1.0, -2.5, 0.0), 180.0)
    place_inst("end_cap", (0.0, -1.5, 0.0), 90.0)
    place_inst("end_cap", (0.0, -3.5, 0.0), -90.0)

    # Hide source prototype objects during assembly render
    for src in modules.values():
        src.hide_render = True
        for c in src.children:
            c.hide_render = True

    os.makedirs(INSPECT_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 768
    scene.world = bpy.data.worlds.new("HedgeInspectWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.76, 0.76, 0.74, 1.0)
        bg.inputs["Strength"].default_value = 0.9

    sun = bpy.data.lights.new("HedgeSun", type="SUN")
    sun.energy = 2.6
    sun_obj = bpy.data.objects.new("HedgeSun", sun)
    sun_obj.rotation_euler = (math.radians(46), math.radians(18), math.radians(-35))
    scene.collection.objects.link(sun_obj)

    cam_data = bpy.data.cameras.new("HedgeCam")
    cam_data.lens = 45.0
    cam_obj = bpy.data.objects.new("HedgeCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    views = [
        ("hedge_assembly_3_4.png", mathutils.Vector((6.8, -8.5, 7.2)), mathutils.Vector((0.5, 0.6, 0.4))),
        ("hedge_assembly_top.png", mathutils.Vector((0.5, 0.2, 13.5)), mathutils.Vector((0.5, 0.21, 0.0))),
    ]
    for fname, cpos, target in views:
        cam_obj.location = cpos
        cam_obj.rotation_euler = (target - cpos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(INSPECT_DIR, fname)
        bpy.ops.render.render(write_still=True)
        print("Rendered:", scene.render.filepath)


def main() -> None:
    clear_scene()
    scene = bpy.context.scene
    proto_col = bpy.data.collections.new("HedgeModules")
    demo_col = bpy.data.collections.new("AssemblyDemo")
    scene.collection.children.link(proto_col)
    scene.collection.children.link(demo_col)

    core_mat = create_core_material()
    leaf_mat = create_leaf_material()

    specs = [
        ("Hedge_Straight",      "straight",      "hedge_straight.glb",      11),
        ("Hedge_Corner_Square", "corner_square", "hedge_corner_square.glb", 22),
        ("Hedge_Corner_Round",  "corner_round",  "hedge_corner_round.glb",  33),
        ("Hedge_End_Cap",       "end_cap",       "hedge_end_cap.glb",       44),
        ("Hedge_T_Junction",    "t_junction",    "hedge_t_junction.glb",    55),
        ("Hedge_Cross",         "cross",         "hedge_cross.glb",         66),
    ]
    modules: dict[str, bpy.types.Object] = {}
    for idx, (mname, kind, glb_name, seed) in enumerate(specs):
        obj = create_hedge_module(mname, kind, seed, core_mat, leaf_mat, proto_col)
        obj.location = (float(idx) * 2.0, -6.0, 0.0)
        modules[kind] = obj
        # Export centered at world origin (0, 0, 0)
        saved_loc = obj.location.copy()
        obj.location = (0.0, 0.0, 0.0)
        export_module_glb(obj, os.path.join(MODELS_DIR, glb_name))
        obj.location = saved_loc

    build_assembly_demo_and_render(modules, demo_col)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print("Saved editable .blend:", OUT_BLEND)


if __name__ == "__main__":
    if "--textures" in sys.argv:
        generate_textures()
        print("Hedge textures generated.")
    else:
        main()
