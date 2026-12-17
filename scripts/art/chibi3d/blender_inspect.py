"""Blender (5.x) helper: import a GLB, print stats and render front/side/back/3-4 views.

Usage:
  blender -b --factory-startup -P blender_inspect.py -- <in.glb> <out_prefix> [--rest]

Writes <out_prefix>_views.png (2x2 contact sheet made of four 512 px renders) and prints
triangle count, materials, image sizes, bounding box and armature/animation info.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src = Path(argv[0])
prefix = Path(argv[1])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
tris = 0
mins = Vector((1e9, 1e9, 1e9))
maxs = Vector((-1e9, -1e9, -1e9))
deps = bpy.context.evaluated_depsgraph_get()
for o in meshes:
    me = o.evaluated_get(deps).to_mesh()
    me.calc_loop_triangles()
    tris += len(me.loop_triangles)
    for v in me.vertices:
        w = o.matrix_world @ v.co
        mins = Vector(map(min, mins, w))
        maxs = Vector(map(max, maxs, w))
    o.evaluated_get(deps).to_mesh_clear()
print(f"STATS meshes={len(meshes)} tris={tris} bbox_min={tuple(round(x,3) for x in mins)} bbox_max={tuple(round(x,3) for x in maxs)}")
for m in bpy.data.materials:
    print("MATERIAL", m.name)
for im in bpy.data.images:
    print("IMAGE", im.name, tuple(im.size))
for a in arms:
    print("ARMATURE", a.name, len(a.data.bones), "bones")
for act in bpy.data.actions:
    print("ACTION", act.name, tuple(round(x, 2) for x in act.frame_range))

# --- render 4 views -------------------------------------------------------
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
scene.render.resolution_x = 512
scene.render.resolution_y = 512
scene.render.film_transparent = False
world = bpy.data.worlds.new("W")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.82, 0.84, 0.88, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
scene.world = world
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
scene.collection.objects.link(sun)

center = (mins + maxs) / 2
size = max(maxs - mins)
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
cam.data.type = "ORTHO"
cam.data.ortho_scale = size * 1.15
scene.collection.objects.link(cam)
scene.camera = cam

views = {"front": -90, "right": 0, "back": 90, "three_quarter": -45}
outs = []
for name, deg in views.items():
    a = math.radians(deg)
    d = size * 3
    cam.location = center + Vector((math.cos(a) * d, math.sin(a) * d, 0))
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    out = prefix.parent / f"{prefix.name}_{name}.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    outs.append(out)

# contact sheet
sheet = bpy.data.images.new("sheet", 1024, 1024)
px = [0.0] * (1024 * 1024 * 4)
for i, p in enumerate(outs):
    im = bpy.data.images.load(str(p))
    src_px = list(im.pixels)
    ox = (i % 2) * 512
    oy = (1 - i // 2) * 512
    for y in range(512):
        row = (oy + y) * 1024 + ox
        s = y * 512 * 4
        px[row * 4: (row + 512) * 4] = src_px[s: s + 512 * 4]
sheet.pixels = px
sheet.filepath_raw = str(prefix.parent / f"{prefix.name}_views.png")
sheet.file_format = "PNG"
sheet.save()
for p in outs:
    p.unlink(missing_ok=True)
print("SHEET", sheet.filepath_raw)
