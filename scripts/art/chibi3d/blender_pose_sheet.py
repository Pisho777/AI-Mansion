"""Render a contact sheet of animation poses from a rigged chibi GLB (validation evidence).

  blender -b --factory-startup -P blender_pose_sheet.py -- <rigged.glb> <out.png> \
      [clip:frame ...] [--view front|three_quarter|side] [--size 320]

Default poses: a frame of every clip found in the file (frame = 40 % of the clip).
Uses EEVEE with a soft key light and a neutral background similar to the game.
"""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, out = Path(argv[0]), Path(argv[1])
view = "three_quarter"
size = 320
want = []
i = 2
while i < len(argv):
    a = argv[i]
    if a == "--view":
        view = argv[i + 1]
        i += 2
        continue
    if a == "--size":
        size = int(argv[i + 1])
        i += 2
        continue
    want.append(a)
    i += 1

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))
scene = bpy.context.scene
rig = next(o for o in scene.objects if o.type == "ARMATURE")
meshes = [o for o in scene.objects if o.type == "MESH"]

engines = {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items}
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
scene.render.resolution_x = size
scene.render.resolution_y = size
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.new("W")
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.36, 0.40, 0.46, 1)
bg.inputs[1].default_value = 0.9
scene.world = world
key = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "SUN"))
key.data.energy = 3.2
key.rotation_euler = (math.radians(45), math.radians(10), math.radians(-35))
scene.collection.objects.link(key)
fill = bpy.data.objects.new("Fill", bpy.data.lights.new("Fill", "SUN"))
fill.data.energy = 1.0
fill.rotation_euler = (math.radians(70), 0, math.radians(150))
scene.collection.objects.link(fill)

H = max((o.matrix_world @ Vector(c)).z for o in meshes for c in o.bound_box)
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
cam.data.type = "ORTHO"
cam.data.ortho_scale = H * 1.5
scene.collection.objects.link(cam)
scene.camera = cam
ang = {"front": -90, "three_quarter": -60, "side": 0, "back": 90}[view]
a = math.radians(ang)
target = Vector((0, 0, H * 0.5))
cam.location = target + Vector((math.cos(a) * 5, math.sin(a) * 5, 1.2))
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()

actions = {a.name: a for a in bpy.data.actions}
poses = []
if want:
    for w in want:
        name, _, fr = w.partition(":")
        poses.append((name, float(fr) if fr else None))
else:
    poses = [(n, None) for n in sorted(actions)]

tiles = []
tmp = out.parent / "_tiles"
tmp.mkdir(parents=True, exist_ok=True)
rig.animation_data_create()
for name, fr in poses:
    act = actions.get(name) or next((v for k, v in actions.items() if k.startswith(name)), None)
    if act is None:
        print("MISSING", name)
        continue
    rig.animation_data.action = act
    s, e = act.frame_range
    f = fr if fr is not None else s + (e - s) * 0.4
    scene.frame_set(int(round(f)))
    p = tmp / f"{len(tiles):02d}.png"
    scene.render.filepath = str(p)
    bpy.ops.render.render(write_still=True)
    tiles.append((p, f"{name}@{int(f)}"))
    print("TILE", name, int(f))

cols = min(5, max(1, len(tiles)))
rows = math.ceil(len(tiles) / cols)
W, Hh = cols * size, rows * size
sheet = bpy.data.images.new("sheet", W, Hh)
px = [0.2] * (W * Hh * 4)
for idx, (p, _) in enumerate(tiles):
    im = bpy.data.images.load(str(p))
    src_px = list(im.pixels)
    ox = (idx % cols) * size
    oy = (rows - 1 - idx // cols) * size
    for y in range(size):
        row = (oy + y) * W + ox
        s0 = y * size * 4
        px[row * 4:(row + size) * 4] = src_px[s0:s0 + size * 4]
sheet.pixels = px
sheet.filepath_raw = str(out)
sheet.file_format = "PNG"
sheet.save()
for p, _ in tiles:
    p.unlink(missing_ok=True)
try:
    tmp.rmdir()
except OSError:
    pass
print("SHEET", out, [t[1] for t in tiles])
