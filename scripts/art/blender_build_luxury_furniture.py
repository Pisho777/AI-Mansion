"""
Blender 4.2+ headless luxury furniture generator for AI MANSION (Godot 4.7 3D Isometric).
Generates 10 aristocratic .glb models (1 Blender unit = 1 meter, origin at bottom-center Z=0,
front facing -Y, export_apply=True, export_yup=True).

Run:
  "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" -b -P scripts/art/blender_build_luxury_furniture.py
"""

import math
import os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "godot", "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.7, metallic=0.0, emission=None, emission_strength=1.5):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def palette():
    return {
        "mahogany": make_mat("Mahogany", (0.24, 0.08, 0.05, 1.0), roughness=0.38, metallic=0.02),
        "walnut": make_mat("Walnut", (0.18, 0.10, 0.06, 1.0), roughness=0.45, metallic=0.02),
        "walnut_dark": make_mat("WalnutDark", (0.12, 0.07, 0.04, 1.0), roughness=0.48, metallic=0.02),
        "gold": make_mat("AgedGold", (0.82, 0.64, 0.22, 1.0), roughness=0.28, metallic=0.88),
        "brass": make_mat("AgedBrass", (0.72, 0.56, 0.24, 1.0), roughness=0.34, metallic=0.85),
        "silver": make_mat("Silver", (0.84, 0.85, 0.88, 1.0), roughness=0.22, metallic=0.92),
        "copper": make_mat("Copper", (0.78, 0.40, 0.22, 1.0), roughness=0.26, metallic=0.90),
        "marble": make_mat("CreamMarble", (0.90, 0.87, 0.81, 1.0), roughness=0.22, metallic=0.0),
        "emerald": make_mat("EmeraldVelvet", (0.05, 0.28, 0.16, 1.0), roughness=0.88, metallic=0.0),
        "emerald_deep": make_mat("EmeraldDeep", (0.03, 0.20, 0.11, 1.0), roughness=0.90, metallic=0.0),
        "burgundy": make_mat("BurgundyVelvet", (0.36, 0.05, 0.09, 1.0), roughness=0.86, metallic=0.0),
        "camel": make_mat("CamelVelvet", (0.58, 0.40, 0.24, 1.0), roughness=0.85, metallic=0.0),
        "ivory": make_mat("IvoryFabric", (0.90, 0.86, 0.78, 1.0), roughness=0.82, metallic=0.0),
        "ivory_lacquer": make_mat("IvoryLacquer", (0.88, 0.84, 0.76, 1.0), roughness=0.32, metallic=0.0),
        "cyan_glow": make_mat(
            "CyanHolo",
            (0.18, 0.82, 0.96, 1.0),
            roughness=0.15,
            metallic=0.0,
            emission=(0.18, 0.85, 1.0, 1.0),
            emission_strength=1.8,
        ),
        "dark_metal": make_mat("DarkMetal", (0.10, 0.11, 0.14, 1.0), roughness=0.35, metallic=0.75),
        "mirror": make_mat("MirrorGlass", (0.78, 0.83, 0.86, 1.0), roughness=0.04, metallic=0.96),
        "ceramic": make_mat("Porcelain", (0.93, 0.92, 0.89, 1.0), roughness=0.18, metallic=0.0),
        "flame": make_mat(
            "CandleFlame",
            (1.0, 0.78, 0.30, 1.0),
            roughness=0.2,
            emission=(1.0, 0.72, 0.25, 1.0),
            emission_strength=2.2,
        ),
    }


def apply_bevel(obj, width=0.008, segments=2):
    if width <= 0:
        return obj
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(30)
    return obj


def add_box(name, size, loc, mat=None, rot=(0.0, 0.0, 0.0), bevel=0.006):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    if mat:
        obj.data.materials.append(mat)
    if bevel > 0:
        apply_bevel(obj, bevel, 2)
    return obj


def add_cyl(name, radius, depth, loc, mat=None, verts=16, rot=(0.0, 0.0, 0.0), bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    if bevel > 0:
        apply_bevel(obj, bevel, 2)
    return obj


def add_cone(name, r1, r2, depth, loc, mat=None, verts=16, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cone_add(
        vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_sphere(name, radius, loc, mat=None, scale=(1.0, 1.0, 1.0), segs=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segs, ring_count=rings, radius=radius, location=loc
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_torus(name, major_r, minor_r, loc, mat=None, rot=(0.0, 0.0, 0.0), major_seg=24, minor_seg=8):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_seg,
        minor_segments=minor_seg,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_turned_leg(prefix, x, y, z_bottom, height, base_r, mat_wood, mat_accent=None):
    """Creates a carved/turned aristocratic leg from z_bottom to z_bottom + height."""
    h1 = height * 0.14
    h2 = height * 0.22
    h3 = height * 0.42
    h4 = height * 0.22
    add_sphere(f"{prefix}_Foot", base_r * 0.95, (x, y, z_bottom + h1 * 0.5), mat_wood, (1, 1, 0.7))
    add_cyl(f"{prefix}_Ring", base_r * 0.65, h2, (x, y, z_bottom + h1 + h2 * 0.5), mat_accent or mat_wood, verts=12)
    add_cone(f"{prefix}_Shaft", base_r * 0.72, base_r * 1.05, h3, (x, y, z_bottom + h1 + h2 + h3 * 0.5), mat_wood, verts=14)
    add_box(f"{prefix}_Block", (base_r * 2.1, base_r * 2.1, h4), (x, y, z_bottom + height - h4 * 0.5), mat_wood, bevel=0.004)


def export_glb(filename):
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
# 1. furniture_bed_canopy.glb (~1.8m W x 2.3m D x 2.4m H)
# ---------------------------------------------------------------------------
def build_bed_canopy():
    clear_scene()
    p = palette()
    mah = p["mahogany"]
    gold = p["gold"]
    burg = p["burgundy"]
    ivory = p["ivory"]

    # Base frame & mattress
    add_box("BedPlinth", (1.76, 2.24, 0.26), (0.0, 0.0, 0.27), mah, bevel=0.012)
    add_box("BedGoldTrim", (1.79, 2.27, 0.03), (0.0, 0.0, 0.38), gold, bevel=0.004)
    add_box("Mattress", (1.66, 2.12, 0.24), (0.0, 0.0, 0.51), ivory, bevel=0.03)
    add_box("Bedspread", (1.70, 1.56, 0.25), (0.0, -0.27, 0.52), burg, bevel=0.035)
    add_box("BedspreadGoldBand", (1.72, 0.14, 0.26), (0.0, -0.82, 0.52), gold, bevel=0.01)

    # Headboard (at +Y) & Footboard (at -Y)
    add_box("Headboard", (1.72, 0.08, 1.05), (0.0, 1.08, 0.86), mah, bevel=0.015)
    add_box("HeadboardPanel", (1.46, 0.05, 0.72), (0.0, 1.05, 0.90), burg, bevel=0.02)
    add_box("HeadboardCrown", (1.56, 0.10, 0.08), (0.0, 1.08, 1.41), gold, bevel=0.008)
    add_box("Footboard", (1.72, 0.07, 0.42), (0.0, -1.08, 0.46), mah, bevel=0.01)

    # Pillows
    for px in (-0.42, 0.42):
        add_box("Pillow", (0.64, 0.38, 0.14), (px, 0.76, 0.69), ivory, rot=(math.radians(14), 0, 0), bevel=0.035)
    add_box("BolsterPillow", (1.10, 0.18, 0.13), (0.0, 0.54, 0.67), burg, bevel=0.03)

    # Four carved posts
    for px in (-0.85, 0.85):
        for py in (-1.09, 1.09):
            add_turned_leg(f"PostBase_{px}_{py}", px, py, 0.0, 0.45, 0.055, mah, gold)
            add_cyl(f"PostShaft_{px}_{py}", 0.042, 1.85, (px, py, 1.36), mah, verts=16)
            add_sphere(f"PostMidCarve_{px}_{py}", 0.062, (px, py, 1.15), gold, (1.0, 1.0, 1.3))
            add_sphere(f"PostFinial_{px}_{py}", 0.055, (px, py, 2.36), gold, (1.0, 1.0, 1.4))

    # Top canopy frame
    add_box("CanopyBeamFront", (1.80, 0.08, 0.10), (0.0, -1.09, 2.30), mah, bevel=0.01)
    add_box("CanopyBeamBack", (1.80, 0.08, 0.10), (0.0, 1.09, 2.30), mah, bevel=0.01)
    add_box("CanopyBeamLeft", (0.08, 2.26, 0.10), (-0.85, 0.0, 2.30), mah, bevel=0.01)
    add_box("CanopyBeamRight", (0.08, 2.26, 0.10), (0.85, 0.0, 2.30), mah, bevel=0.01)
    add_box("CanopyGoldTrim", (1.82, 2.28, 0.03), (0.0, 0.0, 2.36), gold, bevel=0.004)
    add_box("CanopyValance", (1.74, 2.20, 0.02), (0.0, 0.0, 2.26), ivory, bevel=0.002)

    # Draped cream curtains at each corner
    for px in (-0.79, 0.79):
        for py in (-1.03, 1.03):
            add_cyl(f"CurtainUpper_{px}_{py}", 0.09, 1.15, (px, py, 1.68), ivory, verts=14)
            add_torus(f"CurtainTie_{px}_{py}", 0.085, 0.018, (px, py, 1.12), gold)
            add_cone(f"CurtainLower_{px}_{py}", 0.13, 0.075, 1.02, (px, py, 0.62), ivory, verts=14)

    export_glb("furniture_bed_canopy.glb")


# ---------------------------------------------------------------------------
# 2. furniture_sofa_emerald.glb (~2.2m W x 0.95m D x 0.92m H)
# ---------------------------------------------------------------------------
def build_sofa_emerald():
    clear_scene()
    p = palette()
    em = p["emerald"]
    em_d = p["emerald_deep"]
    mah = p["mahogany"]
    gold = p["gold"]
    ivory = p["ivory"]

    # Turned mahogany legs
    for lx in (-0.98, 0.0, 0.98):
        for ly in (-0.38, 0.38):
            add_turned_leg(f"Leg_{lx}_{ly}", lx, ly, 0.0, 0.16, 0.038, mah, gold)

    # Lower wooden apron & gold piping
    add_box("BaseApron", (2.06, 0.84, 0.08), (0.0, 0.0, 0.19), mah, bevel=0.01)
    add_box("GoldPipingBase", (2.08, 0.86, 0.02), (0.0, 0.0, 0.24), gold, bevel=0.004)
    add_box("SeatDeck", (1.98, 0.80, 0.16), (0.0, -0.01, 0.31), em_d, bevel=0.025)

    # Three plush tufted seat cushions
    for cx in (-0.56, 0.0, 0.56):
        add_box(f"SeatCushion_{cx}", (0.55, 0.72, 0.13), (cx, -0.05, 0.43), em, bevel=0.035)

    # Chesterfield tufted backrest
    add_box("BackRest", (1.96, 0.22, 0.58), (0.0, 0.34, 0.61), em, bevel=0.04)
    add_box("BackTopRail", (2.04, 0.18, 0.10), (0.0, 0.36, 0.87), em_d, bevel=0.035)
    # Tufted buttons
    for bx in (-0.70, -0.35, 0.0, 0.35, 0.70):
        for bz in (0.54, 0.70):
            add_sphere(f"Tuft_{bx}_{bz}", 0.016, (bx, 0.22, bz), gold, (1.0, 0.5, 1.0), segs=10, rings=8)

    # Rolled arms
    for side in (-1.0, 1.0):
        add_box(f"ArmBase_{side}", (0.24, 0.84, 0.38), (side * 0.98, 0.0, 0.42), em, bevel=0.03)
        add_cyl(
            f"ArmRoll_{side}",
            0.13,
            0.86,
            (side * 0.99, 0.0, 0.62),
            em,
            verts=18,
            rot=(math.radians(90), 0.0, 0.0),
        )
        add_cyl(
            f"ArmGoldTrim_{side}",
            0.125,
            0.02,
            (side * 0.99, -0.43, 0.62),
            gold,
            verts=18,
            rot=(math.radians(90), 0.0, 0.0),
        )

    # Accent cushions
    add_box("AccentPillowL", (0.34, 0.12, 0.32), (-0.72, -0.02, 0.59), ivory, rot=(math.radians(-12), math.radians(18), 0), bevel=0.03)
    add_box("AccentPillowR", (0.34, 0.12, 0.32), (0.72, -0.02, 0.59), gold, rot=(math.radians(-12), math.radians(-18), 0), bevel=0.03)

    export_glb("furniture_sofa_emerald.glb")


# ---------------------------------------------------------------------------
# 3. furniture_armchair_velvet.glb (~0.92m W x 0.90m D x 1.05m H)
# ---------------------------------------------------------------------------
def build_armchair_velvet():
    clear_scene()
    p = palette()
    burg = p["burgundy"]
    camel = p["camel"]
    walnut = p["walnut"]
    gold = p["gold"]

    # Walnut legs
    for lx in (-0.36, 0.36):
        for ly in (-0.35, 0.35):
            add_turned_leg(f"Leg_{lx}_{ly}", lx, ly, 0.0, 0.22, 0.034, walnut, gold)

    # Frame & seat
    add_box("FrameApron", (0.80, 0.78, 0.08), (0.0, 0.0, 0.25), walnut, bevel=0.01)
    add_box("SeatBase", (0.76, 0.74, 0.14), (0.0, -0.02, 0.34), burg, bevel=0.025)
    add_box("SeatCushion", (0.64, 0.66, 0.12), (0.0, -0.05, 0.45), camel, bevel=0.035)

    # High wingback backrest
    add_box("BackRest", (0.76, 0.16, 0.68), (0.0, 0.33, 0.69), burg, bevel=0.035)
    add_box("BackCrest", (0.62, 0.14, 0.10), (0.0, 0.34, 1.01), burg, bevel=0.035)

    # Side wings & scrolled arms
    for side in (-1.0, 1.0):
        add_box(f"Wing_{side}", (0.10, 0.28, 0.44), (side * 0.38, 0.18, 0.79), burg, rot=(0, 0, side * math.radians(10)), bevel=0.025)
        add_box(f"ArmSupport_{side}", (0.12, 0.66, 0.26), (side * 0.39, -0.02, 0.48), burg, bevel=0.025)
        add_cyl(
            f"ArmRoll_{side}",
            0.075,
            0.66,
            (side * 0.40, -0.04, 0.61),
            burg,
            verts=14,
            rot=(math.radians(90), 0, 0),
        )
        add_box(f"WalnutArmTrim_{side}", (0.04, 0.60, 0.04), (side * 0.45, -0.04, 0.56), walnut, bevel=0.008)

    # Gold tuft accents on back
    for bx in (-0.18, 0.0, 0.18):
        for bz in (0.64, 0.80):
            add_sphere(f"Tuft_{bx}_{bz}", 0.013, (bx, 0.24, bz), gold, (1, 0.5, 1), segs=10, rings=8)

    export_glb("furniture_armchair_velvet.glb")


# ---------------------------------------------------------------------------
# 4. furniture_dining_table.glb (~3.6m W x 1.35m D x 0.78m H)
# ---------------------------------------------------------------------------
def build_dining_table():
    clear_scene()
    p = palette()
    mah = p["mahogany"]
    gold = p["gold"]
    silver = p["silver"]
    burg = p["burgundy"]
    ceramic = p["ceramic"]
    ivory = p["ivory"]
    flame = p["flame"]

    # Grand tabletop
    add_box("TableTop", (3.60, 1.35, 0.07), (0.0, 0.0, 0.745), mah, bevel=0.014)
    add_box("TableApron", (3.36, 1.14, 0.09), (0.0, 0.0, 0.675), mah, bevel=0.01)
    add_box("TableGoldInlay", (3.62, 1.37, 0.015), (0.0, 0.0, 0.72), gold, bevel=0.003)

    # Twin carved pedestals + stretcher
    for px in (-1.05, 1.05):
        add_box(f"PedBase_{px}", (0.42, 0.92, 0.07), (px, 0.0, 0.035), mah, bevel=0.012)
        add_cyl(f"PedCol_{px}", 0.14, 0.52, (px, 0.0, 0.33), mah, verts=16)
        add_sphere(f"PedCarve_{px}", 0.18, (px, 0.0, 0.34), mah, (1.0, 1.0, 0.65))
        add_torus(f"PedGoldRing_{px}", 0.15, 0.016, (px, 0.0, 0.46), gold)
    add_box("Stretcher", (2.10, 0.10, 0.07), (0.0, 0.0, 0.14), mah, bevel=0.008)

    # Burgundy & gold table runner
    add_box("TableRunner", (3.10, 0.42, 0.008), (0.0, 0.0, 0.784), burg, bevel=0.002)
    add_box("RunnerTrimL", (3.12, 0.03, 0.010), (0.0, -0.20, 0.784), gold, bevel=0.002)
    add_box("RunnerTrimR", (3.12, 0.03, 0.010), (0.0, 0.20, 0.784), gold, bevel=0.002)

    # Two grand candelabra
    for cx in (-0.65, 0.65):
        add_cyl(f"CandBase_{cx}", 0.09, 0.03, (cx, 0.0, 0.80), gold, verts=16)
        add_cyl(f"CandStem_{cx}", 0.025, 0.26, (cx, 0.0, 0.94), gold, verts=12)
        add_box(f"CandArm_{cx}", (0.28, 0.025, 0.022), (cx, 0.0, 1.04), gold, bevel=0.004)
        for ox in (-0.12, 0.0, 0.12):
            add_cyl(f"Candle_{cx}_{ox}", 0.015, 0.10, (cx + ox, 0.0, 1.10), ivory, verts=10)
            add_sphere(f"Flame_{cx}_{ox}", 0.014, (cx + ox, 0.0, 1.165), flame, (0.7, 0.7, 1.5), segs=8, rings=6)

    # Place settings (8 settings: 4 each side)
    for sx in (-1.20, -0.40, 0.40, 1.20):
        for sy in (-0.46, 0.46):
            add_cyl(f"Charger_{sx}_{sy}", 0.14, 0.012, (sx, sy, 0.786), gold, verts=20)
            add_cyl(f"Plate_{sx}_{sy}", 0.11, 0.014, (sx, sy, 0.794), ceramic, verts=20)
            add_cyl(f"Goblet_{sx}_{sy}", 0.028, 0.11, (sx + 0.14, sy * 0.82, 0.835), silver, verts=12)

    export_glb("furniture_dining_table.glb")


# ---------------------------------------------------------------------------
# 5. furniture_dining_chair.glb (~0.54m W x 0.56m D x 1.08m H)
# ---------------------------------------------------------------------------
def build_dining_chair():
    clear_scene()
    p = palette()
    mah = p["mahogany"]
    burg = p["burgundy"]
    gold = p["gold"]

    # Front turned legs, back tall posts
    for lx in (-0.22, 0.22):
        add_turned_leg(f"FrontLeg_{lx}", lx, -0.22, 0.0, 0.44, 0.026, mah, gold)
        add_box(f"BackPost_{lx}", (0.045, 0.045, 1.04), (lx, 0.23, 0.52), mah, bevel=0.006)
        add_sphere(f"BackFinial_{lx}", 0.028, (lx, 0.23, 1.06), gold, (1, 1, 1.3))

    # Seat frame & burgundy velvet cushion
    add_box("SeatFrame", (0.48, 0.48, 0.055), (0.0, 0.0, 0.44), mah, bevel=0.008)
    add_box("SeatCushion", (0.44, 0.44, 0.065), (0.0, -0.01, 0.49), burg, bevel=0.02)
    add_box("SeatGoldTrim", (0.49, 0.49, 0.014), (0.0, 0.0, 0.465), gold, bevel=0.003)

    # High carved backrest
    add_box("BackCrest", (0.48, 0.05, 0.08), (0.0, 0.23, 1.00), mah, bevel=0.01)
    add_box("BackLowerRail", (0.44, 0.04, 0.05), (0.0, 0.23, 0.56), mah, bevel=0.006)
    add_box("BackVelvetPad", (0.36, 0.055, 0.38), (0.0, 0.225, 0.78), burg, bevel=0.018)
    add_box("BackGoldBorder", (0.38, 0.048, 0.40), (0.0, 0.23, 0.78), gold, bevel=0.004)

    export_glb("furniture_dining_chair.glb")


# ---------------------------------------------------------------------------
# 6. furniture_tech_desk.glb (~2.6m W x 1.1m D x 0.80m H)
# ---------------------------------------------------------------------------
def build_tech_desk():
    clear_scene()
    p = palette()
    walnut = p["walnut"]
    brass = p["brass"]
    marble = p["marble"]
    cyan = p["cyan_glow"]
    dark = p["dark_metal"]

    # Pedestals (angled slightly for executive command feel)
    for sx in (-0.98, 0.98):
        add_box(f"Pedestal_{sx}", (0.54, 0.88, 0.71), (sx, 0.04, 0.355), walnut, bevel=0.012)
        add_box(f"PedPlinth_{sx}", (0.58, 0.92, 0.05), (sx, 0.04, 0.025), brass, bevel=0.006)
        for dz in (0.20, 0.40, 0.58):
            add_box(f"DrawerFront_{sx}_{dz}", (0.46, 0.03, 0.14), (sx, -0.405, dz), walnut, bevel=0.005)
            add_box(f"DrawerPull_{sx}_{dz}", (0.16, 0.025, 0.02), (sx, -0.43, dz), brass, bevel=0.004)

    # Center modesty panel & curved desktop
    add_box("ModestyPanel", (1.44, 0.06, 0.60), (0.0, 0.34, 0.40), walnut, bevel=0.008)
    add_box("DesktopCenter", (1.60, 1.02, 0.07), (0.0, 0.0, 0.745), walnut, bevel=0.014)
    add_box("DesktopWingL", (0.62, 0.96, 0.07), (-1.02, -0.05, 0.745), walnut, rot=(0, 0, math.radians(-12)), bevel=0.014)
    add_box("DesktopWingR", (0.62, 0.96, 0.07), (1.02, -0.05, 0.745), walnut, rot=(0, 0, math.radians(12)), bevel=0.014)

    # Cream marble inlay & brass trim
    add_box("MarbleInlay", (1.36, 0.70, 0.015), (0.0, -0.04, 0.782), marble, bevel=0.005)
    add_box("BrassEdgeTrim", (1.62, 1.04, 0.02), (0.0, 0.0, 0.72), brass, bevel=0.004)

    # Brass console / keyboard & holographic pad
    add_box("ConsoleBase", (0.58, 0.22, 0.028), (0.0, -0.24, 0.798), brass, bevel=0.005)
    add_box("KeyboardKeys", (0.46, 0.15, 0.015), (-0.04, -0.24, 0.815), dark, bevel=0.003)
    add_box("HoloTouchPad", (0.16, 0.15, 0.012), (0.38, -0.24, 0.796), cyan, bevel=0.003)

    # Triple sleek curved monitors with glowing cyan holographic screens
    add_box("MonitorBar", (1.28, 0.06, 0.04), (0.0, 0.28, 0.86), brass, bevel=0.006)
    add_cyl("MonitorStem", 0.035, 0.16, (0.0, 0.28, 0.82), brass, verts=14)
    configs = [
        ("Center", (0.0, 0.25, 1.08), 0.0, 0.72),
        ("Left", (-0.68, 0.14, 1.08), math.radians(-24), 0.58),
        ("Right", (0.68, 0.14, 1.08), math.radians(24), 0.58),
    ]
    for label, pos, yaw, width in configs:
        add_box(f"MonitorFrame_{label}", (width, 0.032, 0.38), pos, dark, rot=(0, 0, yaw), bevel=0.005)
        # Offset screen slightly toward -Y in local space
        dx = math.sin(yaw) * -0.014
        dy = math.cos(yaw) * -0.014
        add_box(
            f"MonitorScreen_{label}",
            (width - 0.04, 0.012, 0.34),
            (pos[0] + dx, pos[1] + dy, pos[2]),
            cyan,
            rot=(0, 0, yaw),
            bevel=0.002,
        )

    export_glb("furniture_tech_desk.glb")


# ---------------------------------------------------------------------------
# 7. furniture_bookshelf_tall.glb (~2.0m W x 0.48m D x 2.8m H)
# ---------------------------------------------------------------------------
def build_bookshelf_tall():
    clear_scene()
    p = palette()
    walnut_d = p["walnut_dark"]
    walnut = p["walnut"]
    gold = p["gold"]
    book_mats = [
        p["burgundy"],
        p["emerald"],
        p["mahogany"],
        p["camel"],
        p["ivory"],
        p["gold"],
    ]

    # Plinth, back, sides, pilasters
    add_box("Plinth", (2.02, 0.48, 0.14), (0.0, 0.0, 0.07), walnut_d, bevel=0.01)
    add_box("BackPanel", (1.92, 0.04, 2.54), (0.0, 0.20, 1.40), walnut_d, bevel=0.004)
    for sx in (-0.94, 0.94):
        add_box(f"Side_{sx}", (0.07, 0.44, 2.54), (sx, 0.0, 1.40), walnut_d, bevel=0.008)
        add_box(f"Pilaster_{sx}", (0.09, 0.06, 2.46), (sx, -0.21, 1.40), walnut, bevel=0.006)
        add_box(f"PilasterCap_{sx}", (0.11, 0.08, 0.06), (sx, -0.21, 2.62), gold, bevel=0.005)
    # Center divider pilaster
    add_box("CenterDivider", (0.06, 0.40, 2.46), (0.0, 0.0, 1.40), walnut_d, bevel=0.006)

    # Classical crown cornice
    add_box("CorniceBase", (2.04, 0.50, 0.09), (0.0, -0.01, 2.70), walnut, bevel=0.01)
    add_box("CorniceTop", (2.10, 0.54, 0.06), (0.0, -0.02, 2.77), walnut_d, bevel=0.01)
    add_box("CorniceGold", (2.06, 0.51, 0.02), (0.0, -0.015, 2.66), gold, bevel=0.003)

    # 5 shelves + varied leather-bound books
    shelf_zs = (0.18, 0.68, 1.18, 1.68, 2.18)
    for idx, sz in enumerate(shelf_zs):
        add_box(f"Shelf_{idx}", (1.88, 0.40, 0.04), (0.0, 0.01, sz), walnut, bevel=0.005)
        # Books on left & right bays
        for bay_x in (-0.47, 0.47):
            x_cursor = bay_x - 0.38
            b_i = 0
            while x_cursor < bay_x + 0.35:
                w = 0.045 + ((idx * 3 + b_i) % 3) * 0.014
                h = 0.28 + ((idx + b_i * 2) % 4) * 0.032
                d = 0.24 + ((b_i) % 2) * 0.03
                mat = book_mats[(idx + b_i) % len(book_mats)]
                add_box(
                    f"Book_{idx}_{bay_x}_{b_i}",
                    (w, d, h),
                    (x_cursor + w * 0.5, 0.03, sz + 0.02 + h * 0.5),
                    mat,
                    bevel=0.003,
                )
                if (b_i + idx) % 3 == 0:
                    add_box(
                        f"BookSpineGold_{idx}_{bay_x}_{b_i}",
                        (w * 0.75, 0.01, 0.025),
                        (x_cursor + w * 0.5, 0.03 - d * 0.5 - 0.002, sz + 0.02 + h * 0.72),
                        gold,
                        bevel=0.001,
                    )
                x_cursor += w + 0.008
                b_i += 1

    export_glb("furniture_bookshelf_tall.glb")


# ---------------------------------------------------------------------------
# 8. furniture_library_ladder.glb (~0.55m W x 0.55m D x 2.5m H)
# ---------------------------------------------------------------------------
def build_library_ladder():
    clear_scene()
    p = palette()
    mah = p["mahogany"]
    brass = p["brass"]

    tilt = math.radians(-12)  # leans from -Y bottom toward +Y top
    # Two side rails
    for sx in (-0.23, 0.23):
        add_box(f"Rail_{sx}", (0.045, 0.075, 2.52), (sx, 0.0, 1.24), mah, rot=(tilt, 0, 0), bevel=0.006)
        # Bottom rubber/brass caster wheel
        add_cyl(f"Wheel_{sx}", 0.035, 0.03, (sx, -0.25, 0.035), brass, verts=14, rot=(0, math.radians(90), 0))
        # Top brass rail hook
        add_torus(f"TopHook_{sx}", 0.055, 0.014, (sx, 0.26, 2.46), brass, rot=(0, math.radians(90), 0))

    # 9 flat rungs
    for i in range(9):
        t = (i + 0.8) / 9.5
        z = 0.22 + t * 2.15
        y = -0.22 + t * 0.46
        add_box(f"Rung_{i}", (0.44, 0.09, 0.028), (0.0, y, z), mah, bevel=0.004)
        add_box(f"RungBrassStrip_{i}", (0.42, 0.015, 0.01), (0.0, y - 0.04, z + 0.012), brass, bevel=0.002)

    export_glb("furniture_library_ladder.glb")


# ---------------------------------------------------------------------------
# 9. furniture_kitchen_island.glb (~2.2m W x 1.05m D x 0.92m H)
# ---------------------------------------------------------------------------
def build_kitchen_island():
    clear_scene()
    p = palette()
    walnut = p["walnut"]
    walnut_d = p["walnut_dark"]
    marble = p["marble"]
    brass = p["brass"]
    copper = p["copper"]

    # Plinth & main cabinet body
    add_box("Plinth", (2.06, 0.92, 0.09), (0.0, 0.0, 0.045), walnut_d, bevel=0.008)
    add_box("CabinetBody", (2.10, 0.95, 0.77), (0.0, 0.0, 0.475), walnut, bevel=0.012)

    # Raised cabinet doors & brass handles on front (-Y) and back (+Y)
    for sx in (-0.66, 0.0, 0.66):
        for sy_dir in (-1.0, 1.0):
            add_box(f"DoorPanel_{sx}_{sy_dir}", (0.58, 0.03, 0.56), (sx, sy_dir * 0.48, 0.42), walnut_d, bevel=0.006)
            add_box(f"DrawerFront_{sx}_{sy_dir}", (0.58, 0.03, 0.13), (sx, sy_dir * 0.48, 0.78), walnut_d, bevel=0.005)
            add_box(f"Handle_{sx}_{sy_dir}", (0.16, 0.025, 0.02), (sx, sy_dir * 0.505, 0.78), brass, bevel=0.004)
            add_cyl(f"Knob_{sx}_{sy_dir}", 0.014, 0.03, (sx + 0.22, sy_dir * 0.50, 0.56), brass, verts=10, rot=(math.radians(90), 0, 0))

    # Thick cream marble countertop with overhang
    add_box("MarbleCounter", (2.22, 1.07, 0.065), (0.0, 0.0, 0.89), marble, bevel=0.01)

    # Copper pot, lid & brass utensil accents
    add_cyl("CopperPot", 0.14, 0.15, (-0.52, -0.10, 0.995), copper, verts=20)
    add_cyl("CopperLid", 0.145, 0.02, (-0.52, -0.10, 1.075), copper, verts=20)
    add_torus("PotKnob", 0.022, 0.008, (-0.52, -0.10, 1.095), brass)
    for hx in (-0.68, -0.36):
        add_torus(f"PotHandle_{hx}", 0.035, 0.008, (hx, -0.10, 1.01), brass, rot=(math.radians(90), 0, 0))

    # Copper kettle / pitcher + cutting board
    add_box("CuttingBoard", (0.42, 0.28, 0.025), (0.48, -0.12, 0.935), walnut_d, bevel=0.005)
    add_cyl("CopperPitcher", 0.075, 0.18, (0.08, 0.14, 1.01), copper, verts=16)

    export_glb("furniture_kitchen_island.glb")


# ---------------------------------------------------------------------------
# 10. furniture_vanity.glb (~1.25m W x 0.55m D x 1.55m H)
# ---------------------------------------------------------------------------
def build_vanity():
    clear_scene()
    p = palette()
    ivory_l = p["ivory_lacquer"]
    ivory = p["ivory"]
    gold = p["gold"]
    walnut = p["walnut"]
    mirror = p["mirror"]
    burg = p["burgundy"]

    # Vanity legs
    for lx in (-0.54, 0.54):
        for ly in (-0.21, 0.21):
            add_turned_leg(f"VanityLeg_{lx}_{ly}", lx, ly, 0.0, 0.62, 0.028, ivory_l, gold)

    # Table body & drawers
    add_box("VanityBody", (1.20, 0.52, 0.15), (0.0, 0.0, 0.69), ivory_l, bevel=0.01)
    add_box("VanityTop", (1.25, 0.55, 0.035), (0.0, 0.0, 0.78), walnut, bevel=0.008)
    for dx in (-0.38, 0.0, 0.38):
        add_box(f"Drawer_{dx}", (0.34, 0.025, 0.11), (dx, -0.26, 0.69), ivory_l, bevel=0.004)
        add_sphere(f"DrawerKnob_{dx}", 0.015, (dx, -0.285, 0.69), gold, segs=10, rings=8)

    # Oval gilded mirror + uprights
    for sx in (-0.34, 0.34):
        add_cyl(f"MirrorPost_{sx}", 0.02, 0.46, (sx, 0.18, 1.02), gold, verts=12)
    add_cyl(
        "MirrorFrameOuter",
        0.34,
        0.04,
        (0.0, 0.19, 1.18),
        gold,
        verts=28,
        rot=(math.radians(90), 0.0, 0.0),
    )
    bpy.context.active_object.scale = (0.86, 1.0, 1.08)
    add_cyl(
        "MirrorGlass",
        0.29,
        0.044,
        (0.0, 0.186, 1.18),
        mirror,
        verts=28,
        rot=(math.radians(90), 0.0, 0.0),
    )
    bpy.context.active_object.scale = (0.84, 1.0, 1.06)

    # Matching tufted stool positioned in front (-Y)
    stool_y = -0.44
    for lx in (-0.17, 0.17):
        for ly in (stool_y - 0.15, stool_y + 0.15):
            add_turned_leg(f"StoolLeg_{lx}_{ly}", lx, ly, 0.0, 0.36, 0.022, ivory_l, gold)
    add_box("StoolFrame", (0.42, 0.36, 0.05), (0.0, stool_y, 0.38), ivory_l, bevel=0.008)
    add_box("StoolCushion", (0.40, 0.34, 0.08), (0.0, stool_y, 0.44), burg, bevel=0.025)
    add_box("StoolGoldTrim", (0.43, 0.37, 0.015), (0.0, stool_y, 0.40), gold, bevel=0.003)

    export_glb("furniture_vanity.glb")


def main():
    build_bed_canopy()
    build_sofa_emerald()
    build_armchair_velvet()
    build_dining_table()
    build_dining_chair()
    build_tech_desk()
    build_bookshelf_tall()
    build_library_ladder()
    build_kitchen_island()
    build_vanity()
    print("ALL 10 LUXURY FURNITURE ASSETS GENERATED SUCCESSFULLY.")


if __name__ == "__main__":
    main()
