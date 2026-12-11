"""
Blender 4.2+ / 5.x headless asset generator for AI MANSION (Godot 4.7 3D Isometric).
Subagent C — Decor, Architecture & Garden:
Generates 12 high-detail aristocratic .glb models (1 Blender unit = 1 meter,
front facing -Y, origin at bottom center Z=0 except decor_chandelier_grand.glb
which has origin at top ceiling mount Z=0 hanging downward).

Run:
  "F:\\Games\\Steam2\\steamapps\\common\\Blender\\blender.exe" -b -P scripts/art/blender_build_decor_and_garden.py
"""

import math
import os
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "godot", "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Scene & Material Helpers
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(
    name,
    rgba,
    roughness=0.65,
    metallic=0.0,
    emission=None,
    emission_strength=1.8,
    coat=0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def palette():
    return {
        "ivory_stone": make_mat("IvoryStone", (0.88, 0.85, 0.78, 1.0), roughness=0.72),
        "cream_marble": make_mat("CreamMarble", (0.93, 0.90, 0.84, 1.0), roughness=0.28, coat=0.35),
        "marble_vein": make_mat("MarbleVein", (0.76, 0.72, 0.66, 1.0), roughness=0.35),
        "aged_gold": make_mat("AgedGold", (0.78, 0.60, 0.22, 1.0), roughness=0.30, metallic=0.88),
        "brass": make_mat("Brass", (0.72, 0.54, 0.18, 1.0), roughness=0.36, metallic=0.82),
        "crimson_velvet": make_mat("CrimsonVelvet", (0.50, 0.08, 0.12, 1.0), roughness=0.90),
        "walnut": make_mat("Walnut", (0.24, 0.13, 0.07, 1.0), roughness=0.52),
        "ebony": make_mat("EbonyPolished", (0.06, 0.05, 0.05, 1.0), roughness=0.14, coat=0.75),
        "iron": make_mat("CastIron", (0.12, 0.12, 0.14, 1.0), roughness=0.65, metallic=0.75),
        "hearth_dark": make_mat("HearthDark", (0.08, 0.07, 0.07, 1.0), roughness=0.92),
        "crystal": make_mat(
            "WarmCrystal",
            (0.95, 0.94, 0.88, 1.0),
            roughness=0.08,
            metallic=0.15,
            emission=(1.0, 0.92, 0.75, 1.0),
            emission_strength=0.45,
        ),
        "candle_wax": make_mat("CandleWax", (0.95, 0.91, 0.82, 1.0), roughness=0.65),
        "warm_bulb": make_mat(
            "WarmBulb",
            (1.0, 0.85, 0.50, 1.0),
            roughness=0.15,
            emission=(1.0, 0.78, 0.32, 1.0),
            emission_strength=3.2,
        ),
        "fire_glow": make_mat(
            "FireGlow",
            (1.0, 0.45, 0.10, 1.0),
            roughness=0.35,
            emission=(1.0, 0.42, 0.06, 1.0),
            emission_strength=3.8,
        ),
        "fire_core": make_mat(
            "FireCore",
            (1.0, 0.82, 0.28, 1.0),
            roughness=0.20,
            emission=(1.0, 0.80, 0.22, 1.0),
            emission_strength=4.5,
        ),
        "cyan_water": make_mat(
            "CyanWater",
            (0.14, 0.74, 0.88, 1.0),
            roughness=0.08,
            metallic=0.05,
            emission=(0.12, 0.75, 0.92, 1.0),
            emission_strength=1.4,
            coat=0.8,
        ),
        "ivory_key": make_mat("IvoryKey", (0.96, 0.94, 0.88, 1.0), roughness=0.25),
        "parchment": make_mat("Parchment", (0.86, 0.79, 0.62, 1.0), roughness=0.78),
        "ocean_map": make_mat("OceanMap", (0.76, 0.72, 0.58, 1.0), roughness=0.70),
        "land_map": make_mat("LandMap", (0.42, 0.48, 0.30, 1.0), roughness=0.75),
        "foliage_dark": make_mat("BoxwoodDark", (0.11, 0.28, 0.13, 1.0), roughness=0.85),
        "foliage_mid": make_mat("BoxwoodMid", (0.16, 0.38, 0.17, 1.0), roughness=0.82),
        "foliage_light": make_mat("BoxwoodLight", (0.24, 0.46, 0.20, 1.0), roughness=0.80),
        "rose_petal": make_mat("RosePetal", (0.72, 0.16, 0.22, 1.0), roughness=0.68),
        "cream_petal": make_mat("CreamPetal", (0.94, 0.88, 0.76, 1.0), roughness=0.68),
    }


def assign_mat(obj, mat):
    if mat is None:
        return
    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat


def shade_smooth(obj):
    if obj.type != "MESH":
        return
    for p in obj.data.polygons:
        p.use_smooth = True


def add_bevel(obj, width=0.008, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32.0)
    return mod


def add_box(name, size, loc, mat=None, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    assign_mat(obj, mat)
    if bevel > 0.0:
        add_bevel(obj, width=bevel, segments=2)
    return obj


def add_cyl(name, radius, depth, loc, mat=None, verts=20, rot=(0, 0, 0), smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    if smooth:
        shade_smooth(obj)
    return obj


def add_cone(name, r1, r2, depth, loc, mat=None, verts=20, rot=(0, 0, 0), smooth=True):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    if smooth:
        shade_smooth(obj)
    return obj


def add_sphere(name, radius, loc, mat=None, segs=20, rings=12, scale=(1, 1, 1), smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segs, ring_count=rings, radius=radius, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    assign_mat(obj, mat)
    if smooth:
        shade_smooth(obj)
    return obj


def add_torus(name, major_r, minor_r, loc, mat=None, major_segs=32, minor_segs=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_segs,
        minor_segments=minor_segs,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    assign_mat(obj, mat)
    shade_smooth(obj)
    return obj


def add_lathe(name, profile_rz, loc=(0, 0, 0), mat=None, steps=24, smooth=True, cap_ends=True):
    """Build a revolved (lathe) mesh around local Z from a list of (radius, z) tuples."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc

    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        if r <= 1e-5:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(steps):
                ang = (2.0 * math.pi * i) / steps
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)

    for idx in range(len(rings) - 1):
        r0 = rings[idx]
        r1 = rings[idx + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for i in range(steps):
                j = (i + 1) % steps
                bm.faces.new((c, r1[i], r1[j]))
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for i in range(steps):
                j = (i + 1) % steps
                bm.faces.new((r0[i], c, r0[j]))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(steps):
                j = (i + 1) % steps
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))

    if cap_ends:
        if len(rings[0]) > 2:
            bm.faces.new(list(reversed(rings[0])))
        if len(rings[-1]) > 2:
            bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    assign_mat(obj, mat)
    if smooth:
        shade_smooth(obj)
    return obj


def add_tube_curve(name, points, radius, mat=None, bevel_res=3, res_u=10):
    """Create a smooth 3D tube along control points."""
    curve_data = bpy.data.curves.new(name + "_curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = bevel_res
    curve_data.resolution_u = res_u
    curve_data.use_fill_caps = True

    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.points[i].co = (pt[0], pt[1], pt[2], 1.0)
    spline.use_endpoint_u = True

    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    assign_mat(obj, mat)
    return obj


def export_glb(filename):
    # Convert any remaining curves to meshes so export_apply handles everything cleanly
    for obj in list(bpy.context.scene.objects):
        if obj.type == "CURVE":
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.convert(target="MESH")

    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
    )
    print(f"Exported {filename} -> {path}")


# ---------------------------------------------------------------------------
# 1. decor_chandelier_grand.glb (~2.2m diameter x 1.8m drop, origin Z=0 top)
# ---------------------------------------------------------------------------

def build_chandelier_grand():
    clear_scene()
    p = palette()
    gold = p["aged_gold"]
    brass = p["brass"]
    crystal = p["crystal"]
    wax = p["candle_wax"]
    bulb = p["warm_bulb"]

    # Ceiling rose & canopy (Z=0 down to -0.14)
    add_lathe(
        "CeilingCanopy",
        [(0.22, 0.0), (0.20, -0.04), (0.12, -0.08), (0.07, -0.14), (0.0, -0.14)],
        mat=gold,
        steps=24,
    )

    # Chain links from Z=-0.14 down to Z=-0.52
    for i in range(6):
        zc = -0.17 - i * 0.06
        rot = (math.pi / 2, 0, (i % 2) * math.pi / 2)
        add_torus(f"ChainLink_{i}", 0.032, 0.008, (0, 0, zc), mat=brass, major_segs=16, minor_segs=8, rot=rot)

    # Central turned baluster stem (Z=-0.50 down to -1.55)
    stem_profile = [
        (0.0, -0.50),
        (0.08, -0.54),
        (0.11, -0.60),
        (0.06, -0.68),
        (0.14, -0.78),
        (0.06, -0.88),
        (0.09, -1.00),
        (0.18, -1.16),
        (0.14, -1.28),
        (0.07, -1.40),
        (0.10, -1.48),
        (0.04, -1.56),
        (0.0, -1.58),
    ]
    add_lathe("CentralStem", stem_profile, mat=gold, steps=24)

    # Bottom faceted crystal finial drop (Z=-1.56 down to -1.80)
    add_lathe(
        "BottomFinial",
        [(0.0, -1.56), (0.04, -1.60), (0.085, -1.68), (0.04, -1.76), (0.0, -1.80)],
        mat=crystal,
        steps=10,
        smooth=False,
    )

    # Structural gold rings
    add_torus("UpperRing", 0.52, 0.020, (0, 0, -0.66), mat=gold, major_segs=32, minor_segs=10)
    add_torus("MainRing", 1.02, 0.026, (0, 0, -1.18), mat=gold, major_segs=40, minor_segs=10)
    add_torus("InnerCrownRing", 0.34, 0.016, (0, 0, -0.56), mat=brass, major_segs=28, minor_segs=8)

    def add_candle_assembly(prefix, x, y, z_cup):
        # Scalloped gold bobeche cup
        add_lathe(
            f"{prefix}_Bobeche",
            [(0.0, z_cup - 0.03), (0.03, z_cup - 0.02), (0.075, z_cup + 0.015), (0.055, z_cup + 0.025)],
            loc=(x, y, 0),
            mat=gold,
            steps=14,
        )
        # Candle sleeve
        add_cyl(f"{prefix}_Candle", 0.022, 0.14, (x, y, z_cup + 0.09), mat=wax, verts=14)
        # Glowing crystal flame bulb
        add_sphere(
            f"{prefix}_Flame",
            0.024,
            (x, y, z_cup + 0.185),
            mat=bulb,
            segs=12,
            rings=8,
            scale=(0.85, 0.85, 1.55),
        )

    # Upper tier: 6 curved scroll arms + candles
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (0.08 * ca, 0.08 * sa, -0.62),
            (0.24 * ca, 0.24 * sa, -0.74),
            (0.45 * ca, 0.45 * sa, -0.76),
            (0.56 * ca, 0.56 * sa, -0.64),
        ]
        add_tube_curve(f"UpperArm_{i}", pts, 0.014, mat=gold)
        add_candle_assembly(f"Upper_{i}", 0.56 * ca, 0.56 * sa, -0.63)

    # Lower main tier: 10 grand curved scroll arms + candles (diameter ~2.2m)
    for i in range(10):
        ang = (2.0 * math.pi * i) / 10.0 + math.pi / 10.0
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (0.14 * ca, 0.14 * sa, -1.24),
            (0.42 * ca, 0.42 * sa, -1.42),
            (0.84 * ca, 0.84 * sa, -1.36),
            (1.06 * ca, 1.06 * sa, -1.16),
        ]
        add_tube_curve(f"MainArm_{i}", pts, 0.018, mat=gold)
        add_candle_assembly(f"Main_{i}", 1.06 * ca, 1.06 * sa, -1.15)
        # Hanging crystal prism beneath each main arm
        add_cone(
            f"ArmPrism_{i}",
            0.028,
            0.002,
            0.14,
            (0.96 * ca, 0.96 * sa, -1.34),
            mat=crystal,
            verts=6,
            smooth=False,
        )

    # Crystal festoon drops along main ring and upper ring
    for i in range(20):
        ang = (2.0 * math.pi * i) / 20.0
        r = 1.02 if i % 2 == 0 else 0.78
        z = -1.27 if i % 2 == 0 else -1.35
        add_cone(
            f"RingCrystal_{i}",
            0.022,
            0.002,
            0.11,
            (r * math.cos(ang), r * math.sin(ang), z),
            mat=crystal,
            verts=6,
            smooth=False,
        )

    for i in range(12):
        ang = (2.0 * math.pi * i) / 12.0
        add_cone(
            f"UpperCrystal_{i}",
            0.018,
            0.002,
            0.09,
            (0.52 * math.cos(ang), 0.52 * math.sin(ang), -0.74),
            mat=crystal,
            verts=6,
            smooth=False,
        )

    export_glb("decor_chandelier_grand.glb")


# ---------------------------------------------------------------------------
# 2. decor_fireplace_marble.glb (~1.9m W x 0.72m D x 1.65m H, front -Y)
# ---------------------------------------------------------------------------

def build_fireplace_marble():
    clear_scene()
    p = palette()
    marble = p["cream_marble"]
    vein = p["marble_vein"]
    gold = p["aged_gold"]
    hearth = p["hearth_dark"]
    iron = p["iron"]
    walnut = p["walnut"]
    fire = p["fire_glow"]
    core = p["fire_core"]

    # Stepped hearth base (Z=0..0.12)
    add_box("HearthBase", (1.90, 0.72, 0.08), (0, 0, 0.04), marble, bevel=0.01)
    add_box("HearthStep", (1.78, 0.64, 0.04), (0, 0.02, 0.10), vein, bevel=0.006)

    # Main back/surround masonry body
    add_box("BackWall", (1.58, 0.18, 1.32), (0, 0.24, 0.78), marble, bevel=0.01)
    add_box("SideCheekL", (0.28, 0.48, 1.28), (-0.65, 0.08, 0.76), marble, bevel=0.01)
    add_box("SideCheekR", (0.28, 0.48, 1.28), (0.65, 0.08, 0.76), marble, bevel=0.01)

    # Dark firebox recess & cast-iron fireback
    add_box("FireboxFloor", (0.98, 0.40, 0.03), (0, 0.04, 0.135), hearth)
    add_box("FireboxBack", (0.96, 0.05, 0.88), (0, 0.14, 0.58), hearth)
    add_box("FireboxSideL", (0.04, 0.36, 0.88), (-0.48, 0.02, 0.58), hearth)
    add_box("FireboxSideR", (0.04, 0.36, 0.88), (0.48, 0.02, 0.58), hearth)
    add_box("IronBackplate", (0.76, 0.03, 0.68), (0, 0.11, 0.50), iron, bevel=0.008)

    # Baroque flanking columns on -Y face
    for sx in (-0.66, 0.66):
        add_box(f"ColPlinth_{sx}", (0.26, 0.24, 0.16), (sx, -0.18, 0.20), marble, bevel=0.008)
        add_cyl(f"ColShaft_{sx}", 0.085, 0.86, (sx, -0.18, 0.71), mat=marble, verts=16)
        add_torus(f"ColBaseRing_{sx}", 0.095, 0.018, (sx, -0.18, 0.30), mat=gold)
        add_torus(f"ColCapRing_{sx}", 0.095, 0.018, (sx, -0.18, 1.12), mat=gold)
        add_box(f"ColCapital_{sx}", (0.25, 0.23, 0.10), (sx, -0.18, 1.19), marble, bevel=0.01)

    # Lintel frieze & baroque keystone cartouche
    add_box("LintelFrieze", (1.64, 0.42, 0.24), (0, -0.02, 1.32), marble, bevel=0.01)
    add_box("FriezePanel", (0.94, 0.04, 0.14), (0, -0.23, 1.32), vein, bevel=0.006)
    add_box("Keystone", (0.20, 0.08, 0.22), (0, -0.24, 1.32), marble, bevel=0.012)
    add_sphere("CartoucheMedallion", 0.07, (0, -0.28, 1.32), mat=gold, scale=(1.1, 0.4, 1.3))

    # Profiled Mantel Shelf (Z=1.44..1.65)
    add_box("MantelNeck", (1.76, 0.52, 0.07), (0, 0.0, 1.475), marble, bevel=0.01)
    add_box("MantelTrim", (1.84, 0.56, 0.05), (0, -0.01, 1.535), vein, bevel=0.008)
    add_box("MantelTop", (1.90, 0.60, 0.09), (0, -0.02, 1.605), marble, bevel=0.012)

    # Wrought-iron grate & andirons
    for ax in (-0.28, 0.28):
        add_box(f"AndironBar_{ax}", (0.035, 0.32, 0.035), (ax, -0.02, 0.22), iron)
        add_cyl(f"AndironPost_{ax}", 0.025, 0.22, (ax, -0.16, 0.26), mat=iron, verts=10)
        add_sphere(f"AndironFinial_{ax}", 0.038, (ax, -0.16, 0.38), mat=gold)
    for gz in (0.25, 0.31):
        add_box(f"GrateBar_{gz}", (0.64, 0.025, 0.025), (0, -0.10, gz), iron)

    # Stacked logs
    add_cyl("LogBack", 0.065, 0.62, (0, 0.02, 0.29), mat=walnut, verts=12, rot=(0, math.pi / 2, 0.08))
    add_cyl("LogFrontL", 0.058, 0.56, (-0.04, -0.05, 0.28), mat=walnut, verts=12, rot=(0, math.pi / 2, -0.14))
    add_cyl("LogTop", 0.052, 0.48, (0.03, -0.01, 0.37), mat=walnut, verts=12, rot=(0, math.pi / 2, 0.22))

    # Glowing firelight & ember bed
    add_sphere("EmberBed", 0.24, (0, -0.01, 0.22), mat=fire, scale=(1.2, 0.55, 0.32))
    flame_specs = [
        (0.0, -0.02, 0.44, 0.11, 0.24, core),
        (-0.14, 0.0, 0.40, 0.08, 0.18, fire),
        (0.14, -0.01, 0.41, 0.085, 0.19, fire),
        (-0.07, -0.03, 0.48, 0.07, 0.17, core),
        (0.08, -0.02, 0.46, 0.07, 0.16, fire),
    ]
    for i, (fx, fy, fz, fr, fh, fmat) in enumerate(flame_specs):
        add_cone(f"Flame_{i}", fr, 0.008, fh, (fx, fy, fz), mat=fmat, verts=10)

    export_glb("decor_fireplace_marble.glb")


# ---------------------------------------------------------------------------
# 3. decor_column_classical.glb (~0.62m W x 0.62m D x 3.5m H)
# ---------------------------------------------------------------------------

def build_column_classical():
    clear_scene()
    p = palette()
    marble = p["cream_marble"]
    stone = p["ivory_stone"]
    gold = p["aged_gold"]

    # Stepped plinth base (Z=0..0.28)
    add_box("PlinthLow", (0.62, 0.62, 0.16), (0, 0, 0.08), stone, bevel=0.01)
    add_box("PlinthHigh", (0.54, 0.54, 0.12), (0, 0, 0.22), marble, bevel=0.008)

    # Attic base molding (Z=0.28..0.46)
    add_lathe(
        "AtticBase",
        [(0.27, 0.28), (0.28, 0.32), (0.23, 0.37), (0.25, 0.42), (0.23, 0.46)],
        mat=marble,
        steps=28,
    )

    # Fluted column shaft (Z=0.46..3.00) with entasis & 16 vertical flutes
    mesh = bpy.data.meshes.new("FlutedShaft")
    obj = bpy.data.objects.new("FlutedShaft", mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()

    n_flutes = 16
    verts_per_ring = n_flutes * 4
    z_levels = [0.46 + (2.54 * k) / 14.0 for k in range(15)]
    rings = []
    for k, z in enumerate(z_levels):
        t = k / 14.0
        # Classical entasis taper
        base_r = 0.225 * (1.0 - 0.12 * (t ** 1.3))
        ring = []
        for i in range(verts_per_ring):
            ang = (2.0 * math.pi * i) / verts_per_ring
            phase = (i % 4)
            # Carve flutes between top & bottom collars
            flute_depth = 0.016 if (1 <= k <= 13 and phase in (1, 2)) else 0.0
            r = base_r - flute_depth
            ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
        rings.append(ring)

    for k in range(len(rings) - 1):
        for i in range(verts_per_ring):
            j = (i + 1) % verts_per_ring
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    assign_mat(obj, marble)
    shade_smooth(obj)

    # Astragal gold ring (Z=3.00)
    add_torus("Astragal", 0.205, 0.022, (0, 0, 3.00), mat=gold, major_segs=28, minor_segs=10)

    # Corinthian-style capital bell (Z=3.02..3.36)
    add_lathe(
        "CapitalBell",
        [(0.195, 3.02), (0.20, 3.12), (0.23, 3.26), (0.27, 3.36)],
        mat=marble,
        steps=24,
    )

    # 2 tiers of gilded acanthus leaves around bell
    for tier, (z_leaf, r_leaf, scale_z) in enumerate([(3.11, 0.215, 0.11), (3.24, 0.235, 0.12)]):
        count = 8
        offset = (math.pi / count) if tier == 1 else 0.0
        for i in range(count):
            ang = (2.0 * math.pi * i) / count + offset
            lx = r_leaf * math.cos(ang)
            ly = r_leaf * math.sin(ang)
            add_cone(
                f"Acanthus_{tier}_{i}",
                0.045,
                0.012,
                scale_z,
                (lx, ly, z_leaf),
                mat=gold,
                verts=8,
                rot=(0.35 * math.sin(ang), -0.35 * math.cos(ang), ang),
            )

    # 4 corner volute scrolls
    for i in range(4):
        ang = math.pi / 4.0 + i * (math.pi / 2.0)
        vx = 0.26 * math.cos(ang)
        vy = 0.26 * math.sin(ang)
        add_torus(
            f"Volute_{i}",
            0.042,
            0.016,
            (vx, vy, 3.33),
            mat=gold,
            major_segs=16,
            minor_segs=8,
            rot=(math.pi / 2, 0, ang),
        )

    # Top abacus slab (Z=3.36..3.50)
    add_box("AbacusLow", (0.56, 0.56, 0.06), (0, 0, 3.39), marble, bevel=0.008)
    add_box("AbacusTop", (0.62, 0.62, 0.08), (0, 0, 3.46), stone, bevel=0.01)

    export_glb("decor_column_classical.glb")


# ---------------------------------------------------------------------------
# 4. decor_statue_pedestal.glb (~0.80m W x 0.80m D x 2.1m H, front -Y)
# ---------------------------------------------------------------------------

def build_statue_pedestal():
    clear_scene()
    p = palette()
    marble = p["cream_marble"]
    stone = p["ivory_stone"]
    gold = p["aged_gold"]

    # Pedestal (Z=0..1.18)
    add_box("PedPlinth1", (0.80, 0.80, 0.10), (0, 0, 0.05), stone, bevel=0.01)
    add_box("PedPlinth2", (0.68, 0.68, 0.08), (0, 0, 0.14), marble, bevel=0.008)
    add_box("PedBaseMolding", (0.60, 0.60, 0.06), (0, 0, 0.21), marble, bevel=0.01)
    add_box("PedShaft", (0.52, 0.52, 0.72), (0, 0, 0.60), marble, bevel=0.008)

    # Gold-framed recessed panels on all 4 sides
    for rot_z in (0, math.pi / 2, math.pi, -math.pi / 2):
        cx = 0.265 * math.sin(rot_z)
        cy = -0.265 * math.cos(rot_z)
        add_box(f"GoldTrim_{rot_z:.1f}", (0.36, 0.025, 0.54), (cx, cy, 0.60), gold, rot=(0, 0, rot_z), bevel=0.004)
        cx2 = 0.272 * math.sin(rot_z)
        cy2 = -0.272 * math.cos(rot_z)
        add_box(f"PanelInset_{rot_z:.1f}", (0.30, 0.02, 0.48), (cx2, cy2, 0.60), stone, rot=(0, 0, rot_z))

    # Pedestal cornice cap (Z=0.96..1.18)
    add_box("PedNeck", (0.58, 0.58, 0.06), (0, 0, 0.99), marble, bevel=0.008)
    add_box("PedCornice", (0.68, 0.68, 0.08), (0, 0, 1.06), stone, bevel=0.01)
    add_box("PedTop", (0.74, 0.74, 0.08), (0, 0, 1.14), marble, bevel=0.01)

    # Classical marble bust/figure (Z=1.18..2.10), facing -Y
    add_lathe(
        "BustSocle",
        [(0.18, 1.18), (0.19, 1.21), (0.12, 1.25), (0.15, 1.30), (0.11, 1.33)],
        mat=marble,
        steps=24,
    )
    # Draped torso & shoulders
    add_sphere("Torso", 0.22, (0, 0.01, 1.50), mat=marble, segs=24, rings=14, scale=(1.18, 0.68, 1.05))
    add_torus(
        "TogaDrape",
        0.19,
        0.045,
        (0, -0.02, 1.48),
        mat=stone,
        major_segs=24,
        minor_segs=10,
        rot=(0.45, 0.40, 0),
    )
    add_torus(
        "ShoulderSash",
        0.16,
        0.032,
        (-0.04, -0.02, 1.56),
        mat=marble,
        major_segs=20,
        minor_segs=8,
        rot=(0.55, -0.45, 0.2),
    )
    # Neck & classical head
    add_cyl("Neck", 0.068, 0.14, (0, 0.0, 1.73), mat=marble, verts=16)
    add_sphere("Head", 0.125, (0, -0.01, 1.90), mat=marble, segs=22, rings=16, scale=(0.86, 0.98, 1.16))
    # Classical nose ridge & brow facing -Y
    add_box("NoseBridge", (0.026, 0.04, 0.065), (0, -0.125, 1.89), marble, rot=(0.22, 0, 0), bevel=0.006)
    add_sphere("BrowRidge", 0.045, (0, -0.105, 1.93), mat=marble, scale=(1.6, 0.45, 0.35))
    # Sculpted hair curls & golden laurel crown
    for i in range(9):
        ang = -0.3 + (math.pi + 0.6) * (i / 8.0)
        hx = 0.095 * math.cos(ang)
        hy = 0.105 * math.sin(ang) + 0.01
        add_sphere(f"HairCurl_{i}", 0.046, (hx, hy, 1.98), mat=stone, segs=12, rings=8)
    add_sphere("HairCrown", 0.115, (0, 0.02, 1.99), mat=stone, scale=(0.90, 0.95, 0.72))
    add_torus("LaurelWreath", 0.112, 0.015, (0, 0.0, 1.97), mat=gold, major_segs=24, minor_segs=8, rot=(0.25, 0, 0))

    export_glb("decor_statue_pedestal.glb")


# ---------------------------------------------------------------------------
# 5. decor_piano_grand.glb (~1.75m W x 2.05m D x 1.02m H, keyboard -Y)
# ---------------------------------------------------------------------------

def build_piano_grand():
    clear_scene()
    p = palette()
    ebony = p["ebony"]
    gold = p["aged_gold"]
    brass = p["brass"]
    ivory = p["ivory_key"]
    velvet = p["crimson_velvet"]
    parchment = p["parchment"]

    # Grand piano curved body outline (keyboard at Y=-0.75, tail at Y=+1.02)
    # 2D footprint points in counter-clockwise order
    outline = [
        (-0.78, -0.75),  # front-left cheek
        (0.78, -0.75),   # front-right cheek
        (0.78, -0.35),   # right straight cheek
        (0.68, -0.12),   # inward S-curve
        (0.46, 0.16),
        (0.36, 0.46),
        (0.28, 0.74),
        (0.10, 0.96),    # rounded tail
        (-0.18, 1.02),
        (-0.48, 0.95),
        (-0.68, 0.74),
        (-0.76, 0.44),
        (-0.78, 0.05),   # straight bass spine
    ]

    def make_extruded_body(name, pts, z0, z1, mat):
        mesh = bpy.data.meshes.new(name)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()
        bot = [bm.verts.new((x, y, z0)) for x, y in pts]
        top = [bm.verts.new((x, y, z1)) for x, y in pts]
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((bot[i], bot[j], top[j], top[i]))
        bm.faces.new(list(reversed(bot)))
        bm.faces.new(top)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        assign_mat(obj, mat)
        add_bevel(obj, width=0.012, segments=2)
        return obj

    # Soundboard / lower case (Z=0.66..0.90)
    make_extruded_body("PianoCase", outline, 0.66, 0.90, ebony)

    # Recessed gilded harp & strings inside open rim (visible at Z=0.89)
    harp_pts = [(x * 0.86, y * 0.88 + 0.04) for x, y in outline]
    make_extruded_body("GildedHarp", harp_pts, 0.88, 0.91, gold)
    for i in range(14):
        t = i / 13.0
        sx = -0.60 + t * 1.10
        ey = 0.84 - t * 0.65
        add_cyl(f"String_{i}", 0.003, max(0.35, ey + 0.48), (sx, (ey - 0.48) * 0.5, 0.918), mat=brass, verts=6, rot=(math.pi / 2, 0, -0.08))

    # Propped grand lid hinged along left bass edge (-0.78)
    lid = make_extruded_body("PianoLid", outline, 0.92, 0.955, ebony)
    # Pivot around (-0.76, 0, 0.92) by rotating around Y
    lid.location = (0, 0, 0)
    # Shift vertices or rotate around bass edge:
    angle = math.radians(-16.0)
    lid.rotation_euler = (0, angle, 0)
    lid.location = (-0.76 * (1 - math.cos(angle)) - 0.92 * math.sin(angle), 0, 0.92 * (1 - math.cos(angle)) - 0.76 * math.sin(angle) + 0.02)
    # Gold lid prop stick on right side
    add_cyl("LidProp", 0.014, 0.42, (0.58, -0.18, 1.09), mat=gold, verts=10, rot=(0, -0.25, 0))

    # Keybed & cheek blocks (Z=0.66..0.78, Y=-0.75..-0.96)
    add_box("Keybed", (1.56, 0.24, 0.07), (0, -0.84, 0.695), ebony, bevel=0.008)
    add_box("CheekL", (0.08, 0.24, 0.11), (-0.74, -0.84, 0.765), ebony, bevel=0.008)
    add_box("CheekR", (0.08, 0.24, 0.11), (0.74, -0.84, 0.765), ebony, bevel=0.008)
    add_box("Fallboard", (1.40, 0.04, 0.10), (0, -0.73, 0.79), ebony, bevel=0.006)

    # Ivory & Ebony keyboard (32 white keys + sharps)
    n_white = 32
    kw = 1.38 / n_white
    for i in range(n_white):
        kx = -0.69 + (i + 0.5) * kw
        add_box(f"WhiteKey_{i}", (kw * 0.90, 0.15, 0.022), (kx, -0.85, 0.742), ivory)
        if (i % 7) not in (2, 6) and i < n_white - 1:
            add_box(f"BlackKey_{i}", (kw * 0.55, 0.095, 0.024), (kx + kw * 0.5, -0.82, 0.756), ebony)

    # Music stand & sheet music
    add_box("MusicDesk", (0.72, 0.02, 0.22), (0, -0.64, 0.94), ebony, rot=(0.24, 0, 0), bevel=0.004)
    add_box("SheetMusic", (0.48, 0.012, 0.19), (0, -0.655, 0.95), parchment, rot=(0.24, 0, 0))

    # 3 turned legs with brass casters
    for lx, ly in [(-0.62, -0.68), (0.62, -0.68), (-0.18, 0.84)]:
        add_box(f"LegBlock_{lx}_{ly}", (0.14, 0.14, 0.08), (lx, ly, 0.62), ebony, bevel=0.006)
        add_cone(f"Leg_{lx}_{ly}", 0.038, 0.062, 0.54, (lx, ly, 0.31), mat=ebony, verts=12)
        add_cyl(f"Caster_{lx}_{ly}", 0.032, 0.04, (lx, ly, 0.02), mat=brass, verts=12)

    # Pedal lyre & 3 brass pedals
    add_box("LyreTop", (0.28, 0.06, 0.05), (0, -0.52, 0.64), ebony)
    add_cyl("LyrePostL", 0.018, 0.52, (-0.09, -0.52, 0.36), mat=ebony, verts=10)
    add_cyl("LyrePostR", 0.018, 0.52, (0.09, -0.52, 0.36), mat=ebony, verts=10)
    add_box("LyreBox", (0.30, 0.08, 0.07), (0, -0.52, 0.08), ebony, bevel=0.006)
    for px in (-0.07, 0.0, 0.07):
        add_box(f"Pedal_{px}", (0.028, 0.09, 0.016), (px, -0.58, 0.06), brass)

    # Tufted piano bench at -Y (within 2.05m total depth: Y=-1.03..+1.02)
    add_box("BenchFrame", (0.86, 0.36, 0.07), (0, -1.24, 0.45), ebony, bevel=0.008)
    add_box("BenchCushion", (0.84, 0.34, 0.06), (0, -1.24, 0.505), velvet, bevel=0.015)
    for bx in (-0.38, 0.38):
        for by in (-1.38, -1.10):
            add_cone(f"BenchLeg_{bx}_{by}", 0.022, 0.034, 0.42, (bx, by, 0.21), mat=ebony, verts=10)

    export_glb("decor_piano_grand.glb")


# ---------------------------------------------------------------------------
# 6. decor_painting_ornate.glb (~1.35m W x 0.10m D x 1.00m H, front -Y)
# ---------------------------------------------------------------------------

def build_painting_ornate():
    clear_scene()
    p = palette()
    gold = p["aged_gold"]
    brass = p["brass"]
    walnut = p["walnut"]

    sky_mat = make_mat("PaintSky", (0.58, 0.72, 0.85, 1.0), roughness=0.75)
    mtn_mat = make_mat("PaintMtn", (0.34, 0.42, 0.52, 1.0), roughness=0.80)
    hill_mat = make_mat("PaintHill", (0.24, 0.40, 0.22, 1.0), roughness=0.82)
    sun_mat = make_mat("PaintSun", (0.95, 0.82, 0.48, 1.0), roughness=0.60, emission=(0.95, 0.82, 0.48, 1.0), emission_strength=0.35)
    tree_mat = make_mat("PaintTree", (0.14, 0.26, 0.14, 1.0), roughness=0.85)

    # Backing board (Z=0..1.00)
    add_box("BackBoard", (1.28, 0.03, 0.93), (0, 0.025, 0.50), walnut)

    # Outer baroque frame rails (1.35m x 1.00m)
    add_box("FrameTop", (1.35, 0.09, 0.11), (0, 0.0, 0.945), gold, bevel=0.012)
    add_box("FrameBot", (1.35, 0.09, 0.11), (0, 0.0, 0.055), gold, bevel=0.012)
    add_box("FrameL", (0.11, 0.09, 0.80), (-0.62, 0.0, 0.50), gold, bevel=0.012)
    add_box("FrameR", (0.11, 0.09, 0.80), (0.62, 0.0, 0.50), gold, bevel=0.012)

    # Inner brass fillet molding
    add_box("FilletTop", (1.15, 0.05, 0.035), (0, -0.015, 0.875), brass, bevel=0.005)
    add_box("FilletBot", (1.15, 0.05, 0.035), (0, -0.015, 0.125), brass, bevel=0.005)
    add_box("FilletL", (0.035, 0.05, 0.73), (-0.555, -0.015, 0.50), brass, bevel=0.005)
    add_box("FilletR", (0.035, 0.05, 0.73), (0.555, -0.015, 0.50), brass, bevel=0.005)

    # Corner baroque rosettes & top crest
    for cx in (-0.61, 0.61):
        for cz in (0.06, 0.94):
            add_sphere(f"CornerRosette_{cx}_{cz}", 0.065, (cx, -0.035, cz), mat=gold, scale=(1.0, 0.45, 1.0))
    add_sphere("TopCrest", 0.08, (0, -0.04, 0.96), mat=gold, scale=(1.6, 0.45, 0.85))

    # Recessed painted landscape canvas
    add_box("CanvasSky", (1.08, 0.015, 0.72), (0, 0.005, 0.50), sky_mat)
    add_box("CanvasSun", (0.12, 0.016, 0.12), (0.24, 0.002, 0.68), sun_mat, bevel=0.04)
    add_box("CanvasMtn1", (0.62, 0.016, 0.26), (-0.18, 0.0, 0.44), mtn_mat, rot=(0, 0.25, 0))
    add_box("CanvasMtn2", (0.56, 0.016, 0.22), (0.20, 0.0, 0.41), mtn_mat, rot=(0, -0.20, 0))
    add_box("CanvasHills", (1.06, 0.018, 0.24), (0, -0.003, 0.26), hill_mat)
    add_cone("CanvasCypress1", 0.055, 0.008, 0.28, (-0.34, -0.008, 0.36), mat=tree_mat, verts=8)
    add_cone("CanvasCypress2", 0.045, 0.006, 0.22, (-0.24, -0.008, 0.33), mat=tree_mat, verts=8)

    export_glb("decor_painting_ornate.glb")


# ---------------------------------------------------------------------------
# 7. decor_curtain_drape.glb (~1.70m W x 0.25m D x 2.40m H, front -Y)
# ---------------------------------------------------------------------------

def build_curtain_drape():
    clear_scene()
    p = palette()
    velvet = p["crimson_velvet"]
    gold = p["aged_gold"]
    brass = p["brass"]

    # Brass curtain rod & turned finials at Z=2.34
    add_cyl("CurtainRod", 0.022, 1.62, (0, 0, 2.34), mat=brass, verts=16, rot=(0, math.pi / 2, 0))
    for sx in (-0.83, 0.83):
        add_sphere(f"RodFinial_{sx}", 0.048, (sx, 0, 2.34), mat=gold, scale=(1.35, 1.0, 1.0))

    # Build pleated curtain panel using bmesh grid with tieback pinch at Z=0.95
    def make_drape_panel(name, x_center, sign):
        mesh = bpy.data.meshes.new(name)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()

        nx, nz = 20, 20
        base_w = 0.62
        grid = []
        for iz in range(nz):
            tz = iz / (nz - 1)
            z = tz * 2.32
            # Pinch inward around Z=0.95 (tz ~ 0.41)
            pinch = math.exp(-((tz - 0.41) / 0.16) ** 2)
            width = base_w * (1.0 - 0.48 * pinch) + (0.08 * (1.0 - tz))
            # Pull center slightly toward outer side at tieback
            cx = x_center + sign * 0.12 * pinch
            row = []
            for ix in range(nx):
                tx = ix / (nx - 1) - 0.5
                x = cx + tx * width
                # Pleat waves
                pleat = 0.042 * math.sin(tx * math.pi * 7.0) * (1.0 - 0.35 * pinch)
                y = pleat - 0.02 * (1.0 - tz)
                row.append(bm.verts.new((x, y, z)))
            grid.append(row)

        for iz in range(nz - 1):
            for ix in range(nx - 1):
                bm.faces.new((grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix]))

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        assign_mat(obj, velvet)
        shade_smooth(obj)
        # Solidify slightly so both sides render cleanly in Godot
        sol = obj.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = 0.018
        return obj

    make_drape_panel("CurtainLeft", -0.46, -1.0)
    make_drape_panel("CurtainRight", 0.46, 1.0)

    # Gold tiebacks around pinched waists at Z=0.95
    for sx in (-0.58, 0.58):
        add_torus(f"Tieback_{sx}", 0.17, 0.018, (sx, 0.0, 0.95), mat=gold, major_segs=20, minor_segs=8, rot=(0.15, 0, 0))
        add_cone(f"Tassel_{sx}", 0.032, 0.006, 0.14, (sx + (0.14 if sx < 0 else -0.14), -0.05, 0.85), mat=gold, verts=10)

    # Scalloped crimson valance across top (Z=2.08..2.36)
    for i in range(5):
        vx = -0.58 + i * 0.29
        add_sphere(f"ValanceSwag_{i}", 0.19, (vx, -0.06, 2.24), mat=velvet, segs=16, rings=10, scale=(1.1, 0.38, 0.75))
        add_torus(f"ValanceGoldTrim_{i}", 0.17, 0.010, (vx, -0.07, 2.16), mat=gold, major_segs=18, minor_segs=6, rot=(math.pi / 2, 0, 0))

    add_box("ValanceHeader", (1.56, 0.14, 0.08), (0, -0.02, 2.34), velvet, bevel=0.01)

    export_glb("decor_curtain_drape.glb")


# ---------------------------------------------------------------------------
# 8. decor_globe_stand.glb (~0.60m W x 0.60m D x 1.08m H, front -Y)
# ---------------------------------------------------------------------------

def build_globe_stand():
    clear_scene()
    p = palette()
    walnut = p["walnut"]
    brass = p["brass"]
    gold = p["aged_gold"]
    ocean = p["ocean_map"]
    land = p["land_map"]

    # Turned central walnut spindle & lower hub (Z=0.16..0.52)
    add_lathe(
        "CentralSpindle",
        [(0.0, 0.16), (0.06, 0.18), (0.04, 0.25), (0.055, 0.34), (0.032, 0.44), (0.048, 0.50), (0.0, 0.52)],
        mat=walnut,
        steps=18,
    )

    # 3 splayed tripod legs with brass feet
    for i in range(3):
        ang = (2.0 * math.pi * i) / 3.0 + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (0.04 * ca, 0.04 * sa, 0.26),
            (0.16 * ca, 0.16 * sa, 0.16),
            (0.25 * ca, 0.25 * sa, 0.04),
        ]
        add_tube_curve(f"TripodLeg_{i}", pts, 0.022, mat=walnut)
        add_sphere(f"BrassFoot_{i}", 0.028, (0.255 * ca, 0.255 * sa, 0.026), mat=brass)
        # Upper cradle arms supporting the horizon ring
        arm_pts = [
            (0.035 * ca, 0.035 * sa, 0.48),
            (0.18 * ca, 0.18 * sa, 0.56),
            (0.27 * ca, 0.27 * sa, 0.72),
        ]
        add_tube_curve(f"CradleArm_{i}", arm_pts, 0.016, mat=walnut)

    # Horizon ring at Z=0.74 (0.60m diameter)
    add_torus("HorizonRing", 0.28, 0.024, (0, 0, 0.74), mat=walnut, major_segs=36, minor_segs=10)
    add_torus("HorizonBrassTrim", 0.28, 0.012, (0, 0, 0.765), mat=brass, major_segs=36, minor_segs=8)

    # Tilted brass meridian ring (23.5 deg) & globe sphere (r=0.205, center Z=0.77)
    tilt = math.radians(23.5)
    add_torus(
        "MeridianRing",
        0.235,
        0.014,
        (0, 0, 0.77),
        mat=brass,
        major_segs=36,
        minor_segs=10,
        rot=(math.pi / 2, tilt, 0),
    )

    # Polar finials
    for s in (-1, 1):
        pz = 0.77 + s * 0.25 * math.cos(tilt)
        px = -s * 0.25 * math.sin(tilt)
        add_sphere(f"PoleFinial_{s}", 0.020, (px, 0, pz), mat=gold)

    # Globe sphere + continent relief patches
    add_sphere("GlobeOcean", 0.205, (0, 0, 0.77), mat=ocean, segs=28, rings=18)
    continents = [
        (0.04, -0.17, 0.84, 0.075),
        (-0.08, -0.15, 0.69, 0.065),
        (0.15, -0.06, 0.82, 0.080),
        (0.13, 0.12, 0.79, 0.085),
        (-0.14, 0.11, 0.70, 0.060),
    ]
    for i, (cx, cy, cz, cr) in enumerate(continents):
        add_sphere(f"Continent_{i}", cr, (cx, cy, cz), mat=land, segs=12, rings=8, scale=(1.1, 0.9, 0.85))

    export_glb("decor_globe_stand.glb")


# ---------------------------------------------------------------------------
# 9. garden_fountain_grand.glb (~3.8m diameter x 2.4m H)
# ---------------------------------------------------------------------------

def build_fountain_grand():
    clear_scene()
    p = palette()
    stone = p["ivory_stone"]
    marble = p["cream_marble"]
    gold = p["aged_gold"]
    water = p["cyan_water"]

    # Octagonal stepped outer basin (3.8m diameter, Z=0..0.48)
    add_cyl("BasinFloor", 1.88, 0.14, (0, 0, 0.07), mat=stone, verts=8, smooth=False)
    add_lathe(
        "OctagonalBasinWall",
        [(1.72, 0.12), (1.72, 0.40), (1.88, 0.42), (1.90, 0.48), (1.64, 0.48), (1.64, 0.14)],
        mat=marble,
        steps=8,
        smooth=False,
    )
    # Corner bollards on the 8 vertices
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        bx = 1.78 * math.cos(ang)
        by = 1.78 * math.sin(ang)
        add_box(f"BasinPost_{i}", (0.22, 0.22, 0.54), (bx, by, 0.27), stone, rot=(0, 0, ang), bevel=0.01)

    # Glowing cyan water in main basin (Z=0.36)
    add_cyl("MainWaterSurface", 1.65, 0.05, (0, 0, 0.36), mat=water, verts=8, smooth=False)

    # Central pedestal + 2 scalloped tier bowls + spire (Z=0.14..2.40)
    add_lathe(
        "FountainPedestal",
        [
            (0.48, 0.14), (0.46, 0.30), (0.32, 0.46), (0.28, 0.95),
            (0.36, 1.05), (0.88, 1.18), (0.94, 1.26), (0.84, 1.28),
            (0.24, 1.18), (0.20, 1.72), (0.46, 1.82), (0.50, 1.90),
            (0.42, 1.92), (0.14, 1.84), (0.12, 2.15), (0.04, 2.35), (0.0, 2.40),
        ],
        mat=marble,
        steps=24,
    )
    add_sphere("SpireFinial", 0.08, (0, 0, 2.34), mat=gold)

    # Cyan water pools in upper bowls & cascading water jets
    add_cyl("MidBowlWater", 0.82, 0.03, (0, 0, 1.24), mat=water, verts=24)
    add_cyl("TopBowlWater", 0.40, 0.03, (0, 0, 1.88), mat=water, verts=20)
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        add_tube_curve(
            f"WaterJet_{i}",
            [(0.84 * ca, 0.84 * sa, 1.24), (1.12 * ca, 1.12 * sa, 0.95), (1.28 * ca, 1.28 * sa, 0.36)],
            0.022,
            mat=water,
        )
    add_cone("TopJetPlume", 0.08, 0.02, 0.34, (0, 0, 2.02), mat=water, verts=12)

    export_glb("garden_fountain_grand.glb")


# ---------------------------------------------------------------------------
# 10. garden_gazebo.glb (~3.8m diameter x 3.4m H)
# ---------------------------------------------------------------------------

def build_gazebo():
    clear_scene()
    p = palette()
    stone = p["ivory_stone"]
    marble = p["cream_marble"]
    gold = p["aged_gold"]
    leaf = p["foliage_mid"]
    rose = p["rose_petal"]
    cream_fl = p["cream_petal"]

    # Octagonal stepped stone platform (3.8m diameter, Z=0..0.28)
    add_cyl("StepLower", 1.90, 0.14, (0, 0, 0.07), mat=stone, verts=8, smooth=False)
    add_cyl("StepUpper", 1.74, 0.14, (0, 0, 0.21), mat=marble, verts=8, smooth=False)

    col_r = 1.56
    col_coords = []
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + math.pi / 8.0
        cx, cy = col_r * math.cos(ang), col_r * math.sin(ang)
        col_coords.append((cx, cy, ang))
        add_box(f"ColPlinth_{i}", (0.24, 0.24, 0.16), (cx, cy, 0.36), stone, rot=(0, 0, ang), bevel=0.008)
        add_cyl(f"Column_{i}", 0.085, 1.76, (cx, cy, 1.32), mat=marble, verts=16)
        add_box(f"ColCap_{i}", (0.24, 0.24, 0.10), (cx, cy, 2.25), stone, rot=(0, 0, ang), bevel=0.008)

    # Low stone balustrade between 6 of the 8 sides (leave front -Y and back +Y open)
    for i in range(8):
        # Sides 1,2,3, 5,6,7 get railings; sides 1->2? Let's check Y midpoint
        p0 = col_coords[i]
        p1 = col_coords[(i + 1) % 8]
        mx, my = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
        # Leave front (-Y) and back (+Y) entryways open
        if abs(mx) < 0.35:
            continue
        seg_ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        seg_len = math.hypot(p1[0] - p0[0], p1[1] - p0[1]) - 0.22
        add_box(f"RailBot_{i}", (seg_len, 0.16, 0.08), (mx, my, 0.32), stone, rot=(0, 0, seg_ang), bevel=0.006)
        add_box(f"RailTop_{i}", (seg_len, 0.18, 0.08), (mx, my, 0.96), stone, rot=(0, 0, seg_ang), bevel=0.006)
        for b in range(4):
            t = (b + 0.5) / 4.0 - 0.5
            bx = mx + t * seg_len * math.cos(seg_ang)
            by = my + t * seg_len * math.sin(seg_ang)
            add_cyl(f"Baluster_{i}_{b}", 0.038, 0.56, (bx, by, 0.64), mat=marble, verts=10)

    # Octagonal entablature ring (Z=2.30..2.48)
    add_lathe(
        "EntablatureRing",
        [(1.42, 2.30), (1.72, 2.30), (1.78, 2.46), (1.42, 2.46)],
        mat=stone,
        steps=8,
        smooth=False,
    )

    # Ornate ribbed dome roof (Z=2.46..3.18) + gold finial (Z=3.18..3.40)
    add_lathe(
        "GazeboDome",
        [
            (1.66, 2.46), (1.56, 2.66), (1.32, 2.86),
            (0.95, 3.04), (0.50, 3.15), (0.16, 3.20), (0.0, 3.22),
        ],
        mat=marble,
        steps=16,
    )
    for i, (cx, cy, ang) in enumerate(col_coords):
        pts = [
            (1.68 * math.cos(ang), 1.68 * math.sin(ang), 2.46),
            (1.22 * math.cos(ang), 1.22 * math.sin(ang), 2.94),
            (0.18 * math.cos(ang), 0.18 * math.sin(ang), 3.20),
        ]
        add_tube_curve(f"RoofRib_{i}", pts, 0.028, mat=gold)

    add_lathe(
        "RoofFinial",
        [(0.0, 3.18), (0.12, 3.22), (0.05, 3.28), (0.08, 3.33), (0.0, 3.40)],
        mat=gold,
        steps=14,
    )

    # Floral vine garlands around upper columns & entablature
    for i, (cx, cy, ang) in enumerate(col_coords):
        for k in range(4):
            z = 1.65 + k * 0.16
            a2 = ang + k * 0.9
            lx = cx + 0.105 * math.cos(a2)
            ly = cy + 0.105 * math.sin(a2)
            add_sphere(f"VineLeaf_{i}_{k}", 0.048, (lx, ly, z), mat=leaf, segs=8, rings=6)
            if k % 2 == 0:
                fmat = rose if (i + k) % 2 == 0 else cream_fl
                add_sphere(f"VineFlower_{i}_{k}", 0.032, (lx + 0.02 * math.cos(a2), ly + 0.02 * math.sin(a2), z), mat=fmat, segs=8, rings=6)

    export_glb("garden_gazebo.glb")


# ---------------------------------------------------------------------------
# 11. garden_balustrade.glb (~2.0m W x 0.34m D x 1.05m H)
# ---------------------------------------------------------------------------

def build_balustrade():
    clear_scene()
    p = palette()
    stone = p["ivory_stone"]
    marble = p["cream_marble"]

    # End pillar at X=-0.83 (0.34m x 0.34m x 1.05m)
    add_box("PillarBase", (0.34, 0.34, 0.16), (-0.83, 0, 0.08), stone, bevel=0.01)
    add_box("PillarShaft", (0.28, 0.28, 0.72), (-0.83, 0, 0.52), marble, bevel=0.008)
    add_box("PillarCap", (0.34, 0.34, 0.10), (-0.83, 0, 0.93), stone, bevel=0.01)
    add_sphere("PillarFinial", 0.075, (-0.83, 0, 1.01), mat=marble, scale=(1.0, 1.0, 0.85))

    # Bottom plinth rail & top handrail spanning up to X=+1.00 (2.0m total width)
    add_box("BotRail", (1.66, 0.28, 0.14), (0.17, 0, 0.07), stone, bevel=0.008)
    add_box("TopRail", (1.66, 0.30, 0.12), (0.17, 0, 0.90), stone, bevel=0.01)

    # 6 turned vase-shaped balusters
    bal_profile = [
        (0.068, 0.14), (0.068, 0.19), (0.042, 0.24),
        (0.082, 0.38), (0.062, 0.54), (0.036, 0.68),
        (0.056, 0.76), (0.068, 0.84),
    ]
    for i in range(6):
        bx = -0.52 + i * 0.28
        add_lathe(f"Baluster_{i}", bal_profile, loc=(bx, 0, 0), mat=marble, steps=14)

    export_glb("garden_balustrade.glb")


# ---------------------------------------------------------------------------
# 12. garden_topiary.glb (~0.95m diameter x 2.1m H)
# ---------------------------------------------------------------------------

def build_topiary():
    clear_scene()
    p = palette()
    stone = p["ivory_stone"]
    marble = p["cream_marble"]
    walnut = p["walnut"]
    f_dark = p["foliage_dark"]
    f_mid = p["foliage_mid"]
    f_light = p["foliage_light"]

    # Ornate ivory stone urn (Z=0..0.72)
    add_box("UrnPlinth", (0.56, 0.56, 0.12), (0, 0, 0.06), stone, bevel=0.01)
    add_lathe(
        "UrnBody",
        [
            (0.24, 0.12), (0.25, 0.18), (0.13, 0.28), (0.11, 0.36),
            (0.26, 0.46), (0.36, 0.60), (0.39, 0.68), (0.42, 0.72),
            (0.34, 0.72), (0.30, 0.62), (0.0, 0.62),
        ],
        mat=marble,
        steps=24,
    )

    # Central woody trunk
    add_cyl("Trunk", 0.048, 1.25, (0, 0, 1.24), mat=walnut, verts=10)

    # 3 sculpted boxwood/cypress foliage tiers + pointed crown (total height 2.10m)
    tiers = [
        (1.02, 0.44, 0.32, f_dark, 14),
        (1.46, 0.34, 0.28, f_mid, 12),
        (1.80, 0.24, 0.22, f_light, 10),
    ]
    for idx, (tz, tr, th, mat, bumps) in enumerate(tiers):
        add_sphere(f"TierCore_{idx}", tr, (0, 0, tz), mat=mat, segs=18, rings=12, scale=(1.0, 1.0, th / tr))
        for b in range(bumps):
            ang = (2.0 * math.pi * b) / bumps + idx * 0.4
            elev = ((b % 3) - 1) * 0.28
            bx = tr * 0.78 * math.cos(ang) * math.cos(elev)
            by = tr * 0.78 * math.sin(ang) * math.cos(elev)
            bz = tz + th * 0.65 * math.sin(elev)
            add_sphere(f"TierBump_{idx}_{b}", tr * 0.34, (bx, by, bz), mat=mat, segs=10, rings=8)

    add_cone("TopiaryTip", 0.15, 0.015, 0.28, (0, 0, 1.97), mat=f_light, verts=12)

    export_glb("garden_topiary.glb")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    build_chandelier_grand()
    build_fireplace_marble()
    build_column_classical()
    build_statue_pedestal()
    build_piano_grand()
    build_painting_ornate()
    build_curtain_drape()
    build_globe_stand()
    build_fountain_grand()
    build_gazebo()
    build_balustrade()
    build_topiary()
    print("All 12 decor & garden .glb assets exported successfully.")


if __name__ == "__main__":
    main()
