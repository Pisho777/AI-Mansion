"""
Blender 4.2+ headless asset generator for AI MANSION (Godot 4.7 3D Isometric).
Generates 22 reusable, properly-scaled .glb models (1 Blender unit = 1 meter,
origin at bottom-center Y=0 in Godot / Z=0 in Blender) for the expanded Mansion.

Run:
  "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" -b -P scripts/art/blender_build_mansion_assets.py
"""

import math
import os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "godot", "assets", "models")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.75, metallic=0.0, emission=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = 1.6
    return mat


def add_box(name, size, loc, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_cyl(name, radius, depth, loc, mat=None, verts=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return obj


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
    )
    print(f"Exported {filename}")


def build_desk():
    clear_scene()
    wood = make_mat("WoodDark", (0.28, 0.16, 0.10, 1.0), 0.7)
    trim = make_mat("WoodTrim", (0.42, 0.25, 0.15, 1.0), 0.65)
    brass = make_mat("Brass", (0.78, 0.62, 0.22, 1.0), 0.35, 0.8)
    add_box("Top", (1.6, 0.8, 0.08), (0, 0, 0.74), trim)
    add_box("PedestalL", (0.42, 0.72, 0.70), (-0.54, 0, 0.35), wood)
    add_box("PedestalR", (0.42, 0.72, 0.70), (0.54, 0, 0.35), wood)
    add_box("BackPanel", (0.8, 0.05, 0.55), (0, 0.32, 0.43), wood)
    for sx in (-0.54, 0.54):
        for z in (0.22, 0.48):
            add_box("Handle", (0.14, 0.04, 0.03), (sx, -0.37, z), brass)
    export_glb("desk.glb")


def build_chair():
    clear_scene()
    wood = make_mat("ChairWood", (0.24, 0.14, 0.09, 1.0), 0.7)
    cushion = make_mat("VelvetViolet", (0.32, 0.20, 0.52, 1.0), 0.85)
    add_box("SeatBase", (0.52, 0.50, 0.06), (0, 0, 0.44), wood)
    add_box("SeatCushion", (0.46, 0.44, 0.06), (0, 0, 0.49), cushion)
    add_box("BackRest", (0.50, 0.06, 0.50), (0, 0.22, 0.74), cushion)
    for lx in (-0.21, 0.21):
        for ly in (-0.20, 0.20):
            add_box("Leg", (0.06, 0.06, 0.42), (lx, ly, 0.21), wood)
    export_glb("chair.glb")


def build_computer():
    clear_scene()
    casing = make_mat("Case", (0.12, 0.12, 0.18, 1.0), 0.5, 0.2)
    screen = make_mat("Screen", (0.25, 0.65, 0.95, 1.0), 0.2, 0.0, (0.25, 0.65, 0.95, 1.0))
    keys = make_mat("Keys", (0.22, 0.22, 0.30, 1.0), 0.6)
    add_box("StandBase", (0.24, 0.18, 0.03), (0, 0.05, 0.015), casing)
    add_box("StandNeck", (0.06, 0.05, 0.14), (0, 0.08, 0.09), casing)
    add_box("MonitorFrame", (0.64, 0.05, 0.40), (0, 0.08, 0.34), casing)
    add_box("ScreenGlow", (0.58, 0.02, 0.34), (0, 0.05, 0.34), screen)
    add_box("Keyboard", (0.40, 0.14, 0.025), (-0.04, -0.16, 0.013), keys)
    add_box("Mouse", (0.07, 0.10, 0.025), (0.25, -0.16, 0.013), keys)
    export_glb("computer.glb")


def build_bookshelf():
    clear_scene()
    wood = make_mat("ShelfWood", (0.26, 0.15, 0.09, 1.0), 0.72)
    book_mats = [
        make_mat("BookCrimson", (0.55, 0.14, 0.22, 1.0), 0.8),
        make_mat("BookViolet", (0.30, 0.22, 0.55, 1.0), 0.8),
        make_mat("BookEmerald", (0.16, 0.42, 0.30, 1.0), 0.8),
        make_mat("BookGold", (0.72, 0.56, 0.20, 1.0), 0.75),
        make_mat("BookCream", (0.82, 0.76, 0.64, 1.0), 0.85),
    ]
    add_box("Back", (1.60, 0.05, 2.10), (0, 0.18, 1.05), wood)
    add_box("SideL", (0.06, 0.42, 2.10), (-0.77, 0, 1.05), wood)
    add_box("SideR", (0.06, 0.42, 2.10), (0.77, 0, 1.05), wood)
    add_box("Top", (1.64, 0.46, 0.08), (0, 0, 2.10), wood)
    for idx, sz in enumerate((0.06, 0.56, 1.06, 1.56)):
        add_box(f"Shelf{idx}", (1.50, 0.40, 0.05), (0, 0, sz), wood)
        if idx < 4:
            x = -0.66
            b_idx = idx * 3
            while x < 0.62:
                bw = 0.08 + ((b_idx % 3) * 0.02)
                bh = 0.30 + ((b_idx % 4) * 0.03)
                add_box(
                    f"Book_{idx}_{b_idx}",
                    (bw, 0.26, bh),
                    (x + bw / 2, -0.02, sz + 0.025 + bh / 2),
                    book_mats[b_idx % len(book_mats)],
                )
                x += bw + 0.02
                b_idx += 1
    export_glb("bookshelf.glb")


def build_lamp_floor():
    clear_scene()
    brass = make_mat("LampBrass", (0.72, 0.56, 0.22, 1.0), 0.35, 0.8)
    shade = make_mat("LampShade", (0.98, 0.88, 0.65, 1.0), 0.4, 0.0, (1.0, 0.86, 0.55, 1.0))
    add_cyl("Base", 0.22, 0.05, (0, 0, 0.025), brass, 14)
    add_cyl("Pole", 0.035, 1.55, (0, 0, 0.80), brass, 10)
    add_cyl("Shade", 0.24, 0.30, (0, 0, 1.65), shade, 14)
    export_glb("lamp_floor.glb")


def build_plant_pot():
    clear_scene()
    pot = make_mat("Terracotta", (0.64, 0.34, 0.22, 1.0), 0.8)
    soil = make_mat("Soil", (0.20, 0.13, 0.09, 1.0), 0.95)
    leaf = make_mat("Leaf", (0.20, 0.52, 0.26, 1.0), 0.7)
    add_cyl("Pot", 0.20, 0.32, (0, 0, 0.16), pot, 10)
    add_cyl("Rim", 0.23, 0.06, (0, 0, 0.33), pot, 10)
    add_cyl("Soil", 0.19, 0.04, (0, 0, 0.31), soil, 10)
    for angle in range(0, 360, 60):
        rad = math.radians(angle)
        add_box(f"Leaf{angle}", (0.16, 0.10, 0.26), (math.cos(rad) * 0.14, math.sin(rad) * 0.14, 0.50), leaf)
    add_box("LeafTop", (0.18, 0.18, 0.28), (0, 0, 0.58), leaf)
    export_glb("plant_pot.glb")


def build_door_frame():
    clear_scene()
    frame = make_mat("FrameWood", (0.34, 0.20, 0.12, 1.0), 0.65)
    panel = make_mat("DoorPanel", (0.44, 0.26, 0.15, 1.0), 0.65)
    brass = make_mat("HandleBrass", (0.85, 0.70, 0.25, 1.0), 0.3, 0.85)
    add_box("JambL", (0.12, 0.30, 2.20), (-0.64, 0, 1.10), frame)
    add_box("JambR", (0.12, 0.30, 2.20), (0.64, 0, 1.10), frame)
    add_box("Lintel", (1.40, 0.30, 0.14), (0, 0, 2.22), frame)
    add_box("DoorLeaf", (1.16, 0.08, 2.12), (0, 0, 1.06), panel)
    add_box("Handle", (0.14, 0.16, 0.05), (0.42, 0, 1.00), brass)
    export_glb("door_frame.glb")


def build_window_frame():
    clear_scene()
    frame = make_mat("WinFrame", (0.82, 0.76, 0.64, 1.0), 0.6)
    glass = make_mat("WinGlass", (0.55, 0.78, 0.96, 1.0), 0.15, 0.0, (0.45, 0.68, 0.92, 1.0))
    add_box("Sill", (1.36, 0.26, 0.08), (0, 0, 0.04), frame)
    add_box("Top", (1.32, 0.20, 0.08), (0, 0, 1.32), frame)
    add_box("Left", (0.08, 0.20, 1.24), (-0.62, 0, 0.68), frame)
    add_box("Right", (0.08, 0.20, 1.24), (0.62, 0, 0.68), frame)
    add_box("MullionV", (0.05, 0.12, 1.20), (0, 0, 0.68), frame)
    add_box("MullionH", (1.18, 0.12, 0.05), (0, 0, 0.68), frame)
    add_box("Pane", (1.16, 0.04, 1.18), (0, 0, 0.68), glass)
    export_glb("window_frame.glb")


def build_tree_garden():
    clear_scene()
    trunk = make_mat("Trunk", (0.34, 0.21, 0.13, 1.0), 0.88)
    f1 = make_mat("FoliageDark", (0.18, 0.44, 0.22, 1.0), 0.8)
    f2 = make_mat("FoliageMid", (0.24, 0.56, 0.28, 1.0), 0.8)
    add_cyl("Trunk", 0.22, 1.4, (0, 0, 0.70), trunk, 8)
    add_box("Canopy1", (1.5, 1.5, 1.1), (0, 0, 1.85), f1)
    add_box("Canopy2", (1.1, 1.1, 0.9), (0.25, -0.20, 2.35), f2)
    add_box("Canopy3", (0.9, 0.9, 0.7), (-0.30, 0.22, 2.15), f2)
    export_glb("tree_garden.glb")


def build_tree_blossom():
    clear_scene()
    trunk = make_mat("Trunk", (0.32, 0.20, 0.15, 1.0), 0.88)
    p1 = make_mat("BlossomDeep", (0.86, 0.46, 0.62, 1.0), 0.78)
    p2 = make_mat("BlossomSoft", (0.96, 0.68, 0.78, 1.0), 0.78)
    add_cyl("Trunk", 0.20, 1.4, (0, 0, 0.70), trunk, 8)
    add_box("Canopy1", (1.55, 1.55, 1.05), (0, 0, 1.85), p1)
    add_box("Canopy2", (1.15, 1.15, 0.85), (-0.25, 0.18, 2.35), p2)
    add_box("Canopy3", (0.95, 0.95, 0.7), (0.28, -0.18, 2.15), p2)
    export_glb("tree_blossom.glb")


def build_bench_garden():
    clear_scene()
    wood = make_mat("BenchWood", (0.45, 0.28, 0.16, 1.0), 0.75)
    iron = make_mat("BenchIron", (0.14, 0.14, 0.18, 1.0), 0.45, 0.7)
    add_box("Seat", (1.50, 0.46, 0.07), (0, 0, 0.44), wood)
    add_box("Back", (1.50, 0.07, 0.40), (0, 0.21, 0.74), wood)
    for lx in (-0.64, 0.64):
        add_box("Support", (0.08, 0.44, 0.44), (lx, 0, 0.22), iron)
        add_box("BackPost", (0.08, 0.08, 0.48), (lx, 0.21, 0.70), iron)
    export_glb("bench_garden.glb")


def build_sofa():
    clear_scene()
    fabric = make_mat("SofaEmerald", (0.18, 0.45, 0.34, 1.0), 0.85)
    cushion = make_mat("SofaCushion", (0.24, 0.56, 0.42, 1.0), 0.85)
    pillow_gold = make_mat("PillowGold", (0.85, 0.68, 0.26, 1.0), 0.85)
    wood = make_mat("SofaLegs", (0.22, 0.13, 0.08, 1.0), 0.7)
    add_box("Base", (2.00, 0.84, 0.26), (0, 0, 0.21), fabric)
    add_box("Backrest", (2.00, 0.20, 0.58), (0, 0.32, 0.62), fabric)
    add_box("ArmL", (0.22, 0.84, 0.48), (-0.89, 0, 0.42), fabric)
    add_box("ArmR", (0.22, 0.84, 0.48), (0.89, 0, 0.42), fabric)
    add_box("CushL", (0.76, 0.64, 0.14), (-0.40, -0.05, 0.40), cushion)
    add_box("CushR", (0.76, 0.64, 0.14), (0.40, -0.05, 0.40), cushion)
    add_box("PillowL", (0.28, 0.14, 0.28), (-0.62, 0.14, 0.58), pillow_gold)
    add_box("PillowR", (0.28, 0.14, 0.28), (0.62, 0.14, 0.58), pillow_gold)
    for lx in (-0.88, 0.88):
        for ly in (-0.34, 0.34):
            add_box("Leg", (0.08, 0.08, 0.10), (lx, ly, 0.05), wood)
    export_glb("sofa.glb")


def build_bed():
    clear_scene()
    wood = make_mat("BedWood", (0.30, 0.18, 0.11, 1.0), 0.7)
    sheet = make_mat("Sheet", (0.92, 0.91, 0.96, 1.0), 0.85)
    blanket = make_mat("BlanketViolet", (0.28, 0.22, 0.52, 1.0), 0.85)
    trim = make_mat("BlanketTrim", (0.66, 0.56, 0.92, 1.0), 0.8)
    add_box("Frame", (1.40, 2.05, 0.24), (0, 0, 0.20), wood)
    add_box("Headboard", (1.44, 0.12, 0.96), (0, 0.98, 0.56), wood)
    add_box("Footboard", (1.42, 0.10, 0.48), (0, -0.98, 0.32), wood)
    add_box("Mattress", (1.28, 1.86, 0.20), (0, 0, 0.40), sheet)
    add_box("Blanket", (1.32, 1.24, 0.22), (0, -0.28, 0.42), blanket)
    add_box("Trim", (1.33, 0.10, 0.23), (0, 0.30, 0.42), trim)
    add_box("PillowL", (0.48, 0.30, 0.10), (-0.30, 0.70, 0.54), sheet)
    add_box("PillowR", (0.48, 0.30, 0.10), (0.30, 0.70, 0.54), sheet)
    export_glb("bed.glb")


def build_coffee_machine():
    clear_scene()
    counter = make_mat("CounterWood", (0.38, 0.23, 0.14, 1.0), 0.7)
    top = make_mat("MarbleTop", (0.86, 0.84, 0.88, 1.0), 0.35)
    steel = make_mat("Steel", (0.72, 0.75, 0.80, 1.0), 0.3, 0.8)
    dark = make_mat("DarkTrim", (0.14, 0.14, 0.18, 1.0), 0.5)
    led = make_mat("LedGreen", (0.10, 0.85, 0.42, 1.0), 0.2, 0.0, (0.10, 0.85, 0.42, 1.0))
    cup = make_mat("Cup", (0.96, 0.95, 0.98, 1.0), 0.4)
    add_box("Counter", (1.20, 0.64, 0.84), (0, 0, 0.42), counter)
    add_box("CounterTop", (1.26, 0.68, 0.06), (0, 0, 0.87), top)
    add_box("MachineBody", (0.54, 0.42, 0.54), (-0.18, 0.06, 1.17), steel)
    add_box("MachineRecess", (0.38, 0.16, 0.22), (-0.18, -0.09, 1.06), dark)
    add_box("MachineLed", (0.08, 0.03, 0.04), (-0.04, -0.16, 1.32), led)
    add_cyl("Cup1", 0.05, 0.10, (-0.18, -0.10, 0.95), cup, 10)
    add_cyl("Cup2", 0.05, 0.10, (0.30, -0.08, 0.95), cup, 10)
    export_glb("coffee_machine.glb")


def build_piano():
    clear_scene()
    ebony = make_mat("Ebony", (0.10, 0.09, 0.13, 1.0), 0.32, 0.1)
    ivory = make_mat("Ivory", (0.96, 0.94, 0.90, 1.0), 0.4)
    gold = make_mat("Brass", (0.82, 0.66, 0.24, 1.0), 0.3, 0.85)
    add_box("UpperBody", (1.50, 0.56, 1.12), (0, 0.08, 0.56), ebony)
    add_box("KeyBed", (1.48, 0.34, 0.14), (0, -0.26, 0.68), ebony)
    add_box("KeysWhite", (1.32, 0.20, 0.05), (0, -0.30, 0.76), ivory)
    add_box("LegL", (0.10, 0.26, 0.64), (-0.64, -0.28, 0.32), ebony)
    add_box("LegR", (0.10, 0.26, 0.64), (0.64, -0.28, 0.32), ebony)
    add_box("Pedals", (0.28, 0.10, 0.06), (0, -0.12, 0.05), gold)
    add_box("SheetMusic", (0.42, 0.04, 0.28), (0, -0.12, 0.96), ivory)
    export_glb("piano.glb")


def build_table_round():
    clear_scene()
    wood = make_mat("TableWood", (0.44, 0.27, 0.16, 1.0), 0.68)
    cloth = make_mat("ClothCream", (0.92, 0.88, 0.80, 1.0), 0.85)
    pot = make_mat("Teapot", (0.55, 0.42, 0.88, 1.0), 0.35)
    add_cyl("Top", 0.62, 0.07, (0, 0, 0.74), wood, 14)
    add_cyl("Cloth", 0.44, 0.02, (0, 0, 0.78), cloth, 14)
    add_cyl("Pillar", 0.10, 0.68, (0, 0, 0.36), wood, 10)
    add_cyl("Foot", 0.34, 0.06, (0, 0, 0.03), wood, 12)
    add_cyl("Teapot", 0.09, 0.14, (0, 0, 0.86), pot, 10)
    export_glb("table_round.glb")


def build_painting():
    clear_scene()
    gold = make_mat("FrameGold", (0.78, 0.62, 0.22, 1.0), 0.35, 0.8)
    sky = make_mat("CanvasSky", (0.35, 0.48, 0.78, 1.0), 0.8)
    hill = make_mat("CanvasHill", (0.26, 0.54, 0.34, 1.0), 0.8)
    sun = make_mat("CanvasSun", (0.98, 0.82, 0.38, 1.0), 0.6)
    add_box("Frame", (1.10, 0.08, 0.78), (0, 0, 0.39), gold)
    add_box("Sky", (0.94, 0.04, 0.62), (0, -0.03, 0.39), sky)
    add_box("Hill", (0.94, 0.05, 0.22), (0, -0.035, 0.20), hill)
    add_box("Sun", (0.16, 0.05, 0.16), (0.24, -0.038, 0.50), sun)
    export_glb("painting.glb")


def build_chandelier():
    clear_scene()
    gold = make_mat("ChanGold", (0.80, 0.64, 0.22, 1.0), 0.3, 0.85)
    flame = make_mat("CandleFlame", (1.0, 0.88, 0.55, 1.0), 0.2, 0.0, (1.0, 0.86, 0.45, 1.0))
    add_cyl("Chain", 0.03, 0.45, (0, 0, 0.55), gold, 8)
    add_cyl("Ring", 0.52, 0.06, (0, 0, 0.28), gold, 16)
    for angle in range(0, 360, 60):
        rad = math.radians(angle)
        add_cyl(f"Bulb{angle}", 0.05, 0.14, (math.cos(rad) * 0.48, math.sin(rad) * 0.48, 0.36), flame, 8)
    export_glb("chandelier.glb")


def build_emblem_pedestal():
    clear_scene()
    stone = make_mat("PlinthStone", (0.24, 0.22, 0.34, 1.0), 0.55)
    gold = make_mat("PlinthGold", (0.80, 0.64, 0.22, 1.0), 0.3, 0.85)
    crystal = make_mat("ArcaneCrystal", (0.55, 0.42, 1.0, 1.0), 0.15, 0.0, (0.55, 0.42, 1.0, 1.0))
    add_box("Base", (0.86, 0.86, 0.16), (0, 0, 0.08), stone)
    add_box("Pillar", (0.56, 0.56, 0.72), (0, 0, 0.52), stone)
    add_box("Cap", (0.68, 0.68, 0.08), (0, 0, 0.92), gold)
    add_box("Crystal", (0.28, 0.28, 0.48), (0, 0, 1.28), crystal)
    export_glb("emblem_pedestal.glb")


def build_fountain_garden():
    clear_scene()
    stone = make_mat("FountainStone", (0.78, 0.75, 0.70, 1.0), 0.75)
    water = make_mat("Water", (0.24, 0.55, 0.78, 1.0), 0.18, 0.0, (0.20, 0.48, 0.72, 1.0))
    add_cyl("Rim", 1.25, 0.40, (0, 0, 0.20), stone, 16)
    add_cyl("Pool", 1.05, 0.36, (0, 0, 0.24), water, 16)
    add_cyl("Column", 0.22, 0.95, (0, 0, 0.62), stone, 12)
    add_cyl("TopBasin", 0.58, 0.14, (0, 0, 1.05), stone, 14)
    add_cyl("Spout", 0.08, 0.34, (0, 0, 1.25), water, 10)
    export_glb("fountain_garden.glb")


def build_streetlamp():
    clear_scene()
    iron = make_mat("LampIron", (0.14, 0.14, 0.18, 1.0), 0.45, 0.75)
    glow = make_mat("LanternGlow", (1.0, 0.88, 0.58, 1.0), 0.2, 0.0, (1.0, 0.86, 0.52, 1.0))
    add_cyl("Base", 0.18, 0.24, (0, 0, 0.12), iron, 10)
    add_cyl("Post", 0.055, 2.0, (0, 0, 1.15), iron, 10)
    add_box("LanternFrame", (0.34, 0.34, 0.42), (0, 0, 2.30), iron)
    add_box("LanternGlass", (0.26, 0.26, 0.32), (0, 0, 2.30), glow)
    add_box("Cap", (0.40, 0.40, 0.08), (0, 0, 2.54), iron)
    export_glb("streetlamp.glb")


def build_flowerbed():
    clear_scene()
    timber = make_mat("Timber", (0.38, 0.24, 0.15, 1.0), 0.8)
    soil = make_mat("Soil", (0.24, 0.15, 0.10, 1.0), 0.95)
    bloom_mats = [
        make_mat("BloomPink", (0.94, 0.42, 0.62, 1.0), 0.7),
        make_mat("BloomViolet", (0.56, 0.42, 0.94, 1.0), 0.7),
        make_mat("BloomGold", (0.96, 0.80, 0.24, 1.0), 0.7),
    ]
    add_box("Border", (1.80, 0.90, 0.18), (0, 0, 0.09), timber)
    add_box("Soil", (1.64, 0.74, 0.19), (0, 0, 0.10), soil)
    for i in range(6):
        fx = -0.62 + i * 0.25
        fy = -0.16 if i % 2 == 0 else 0.16
        add_box(f"Bloom{i}", (0.14, 0.14, 0.16), (fx, fy, 0.26), bloom_mats[i % len(bloom_mats)])
    export_glb("flowerbed.glb")


def main():
    build_desk()
    build_chair()
    build_computer()
    build_bookshelf()
    build_lamp_floor()
    build_plant_pot()
    build_door_frame()
    build_window_frame()
    build_tree_garden()
    build_tree_blossom()
    build_bench_garden()
    build_sofa()
    build_bed()
    build_coffee_machine()
    build_piano()
    build_table_round()
    build_painting()
    build_chandelier()
    build_emblem_pedestal()
    build_fountain_garden()
    build_streetlamp()
    build_flowerbed()
    print("All 22 Blender .glb models built.")


if __name__ == "__main__":
    main()
