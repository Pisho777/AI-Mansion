"""Build the workstation monitor GLB from the Master's "Monitor Crell1.blend" (WS-MON-01).

Run with Blender in background mode on a COPY of the source file:

    blender -b <copy>.blend --python scripts/art/monitor/build_monitor.py -- <out.glb>

build_monitor.sh makes the copy, so the original .blend is never opened for writing.

What the script does to the copy:
  * the panel is stretched upwards so the screen face is 16:9 (27"), see TARGET_ASPECT;
  * the "Tela" face (material index 1) becomes its own object named "Screen", with
    its normal pointing out of the front and planar UVs 0..1 (u left->right, v bottom->top
    as seen from the front), so Godot can put a dynamic texture on the screen only;
  * the "CRELL" text object is converted to a mesh named "Logo";
  * the monitor body keeps its material, exported double-sided because the back panel
    has two missing faces in the source;
  * everything is turned so the screen faces Blender -Y (glTF/Godot +Z, the convention
    of the old computer.glb) and moved so the origin is the bottom centre of the stand.
"""

import sys

import bmesh
import bpy
import mathutils

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if not argv:
    raise SystemExit("usage: blender -b copy.blend --python build_monitor.py -- out.glb")
OUT_PATH = argv[0]
# The source screen face is 2:1 (0.60 x 0.30 m). The game uses a 27" 16:9 panel (Pisho,
# 2026-12-20): the face keeps its width and gets 16:9 (0.60 x 0.337 m, 27.1").
# "--aspect W:H" picks another aspect; "--aspect source" keeps the source face.
TARGET_ASPECT = 16.0 / 9.0
if "--aspect" in argv:
    _arg = argv[argv.index("--aspect") + 1]
    if _arg == "source":
        TARGET_ASPECT = None
    else:
        _a = _arg.replace(":", "/").split("/")
        TARGET_ASPECT = float(_a[0]) / float(_a[1])

BODY_NAME = "Monitor CRELL"
TEXT_NAME = "Texto"
SCREEN_MATERIAL_INDEX = 1


def principled(mat):
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            return node
    raise SystemExit("material '%s' has no Principled BSDF" % mat.name)


def deselect_all():
    for o in bpy.context.view_layer.objects:
        o.select_set(False)


def activate(obj):
    deselect_all()
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


body = bpy.data.objects.get(BODY_NAME)
if body is None or body.type != "MESH":
    raise SystemExit("monitor body object '%s' not found" % BODY_NAME)

# --- 1. bake object transforms into the meshes -------------------------------------
activate(body)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

logo = None
text_obj = bpy.data.objects.get(TEXT_NAME)
if text_obj is not None:
    activate(text_obj)
    bpy.ops.object.convert(target="MESH")
    logo = bpy.context.view_layer.objects.active
    logo.name = "Logo"
    logo.data.name = "LogoMesh"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    logo_mat = bpy.data.materials.new("MonitorLogo")
    logo_mat.use_nodes = True
    bsdf = principled(logo_mat)
    bsdf.inputs["Base Color"].default_value = (0.80, 0.70, 0.50, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.6
    bsdf.inputs["Roughness"].default_value = 0.35
    logo.data.materials.clear()
    logo.data.materials.append(logo_mat)

# --- 1b. optional panel stretch ------------------------------------------------------
# Every vertex above the middle of the screen moves up by the extra height: the screen face,
# the top bezel and the top of the back panel. The bottom bezel, the stand and the base stay.
if TARGET_ASPECT is not None:
    bm0 = bmesh.new()
    bm0.from_mesh(body.data)
    tela = [f for f in bm0.faces if f.material_index == SCREEN_MATERIAL_INDEX]
    tv = {v for f in tela for v in f.verts}
    z0 = min(v.co.z for v in tv)
    z1 = max(v.co.z for v in tv)
    xs = [v.co.x for v in tv]
    ys = [v.co.y for v in tv]
    face_w = max(max(xs) - min(xs), max(ys) - min(ys))
    extra = face_w / TARGET_ASPECT - (z1 - z0)
    z_mid = (z0 + z1) * 0.5
    bm0.free()
    for o in [o for o in (body, logo) if o is not None]:
        for v in o.data.vertices:
            if v.co.z > z_mid:
                v.co.z += extra
        o.data.update()
    print("MONITOR_BUILD stretch aspect=%.4f extra_height=%.4f" % (TARGET_ASPECT, extra))

# --- 2. split the screen face into its own object ----------------------------------
activate(body)
bpy.ops.object.mode_set(mode="EDIT")
bm = bmesh.from_edit_mesh(body.data)
screen_faces = [f for f in bm.faces if f.material_index == SCREEN_MATERIAL_INDEX]
if len(screen_faces) == 0:
    raise SystemExit("no face uses the screen material (index %d)" % SCREEN_MATERIAL_INDEX)
for f in bm.faces:
    f.select_set(f.material_index == SCREEN_MATERIAL_INDEX)
bmesh.update_edit_mesh(body.data)
bpy.ops.mesh.separate(type="SELECTED")
bpy.ops.object.mode_set(mode="OBJECT")
screen = [o for o in bpy.context.selected_objects if o != body][0]
screen.name = "Screen"
screen.data.name = "ScreenMesh"

# The screen material: plain black, Godot overrides it at runtime.
screen_mat = bpy.data.materials.get("Tela")
screen_mat.name = "MonitorScreen"
bsdf = principled(screen_mat)
bsdf.inputs["Base Color"].default_value = (0.02, 0.02, 0.025, 1.0)
bsdf.inputs["Roughness"].default_value = 0.2
screen.data.materials.clear()
screen.data.materials.append(screen_mat)

# Body: the source back panel has holes, so render both sides of the casing.
body_mat = bpy.data.materials.get("Monitor")
body_mat.name = "MonitorBody"
body_mat.use_backface_culling = False
body.data.materials.clear()
body.data.materials.append(body_mat)

# --- 3. find the front: the side the stand is NOT on --------------------------------
sm = screen.data
centre = sum((v.co for v in sm.vertices), mathutils.Vector()) / len(sm.vertices)
body_centre = sum((v.co for v in body.data.vertices), mathutils.Vector()) / len(body.data.vertices)
# The stand and its base sit behind the panel, so the body's centre is behind the screen.
front = mathutils.Vector((1.0 if centre.x > body_centre.x else -1.0, 0.0, 0.0))

bm = bmesh.new()
bm.from_mesh(sm)
for f in bm.faces:
    if f.normal.dot(front) < 0.0:
        f.normal_flip()
bm.normal_update()

# Planar UVs seen from the front. A viewer in front looks along -front, so their right is
# (-front) x up = up x front. (front x up is their LEFT and mirrors every image.)
up = mathutils.Vector((0.0, 0.0, 1.0))
right = up.cross(front)
us = [v.co.dot(right) for v in bm.verts]
vs = [v.co.dot(up) for v in bm.verts]
u_min, u_max = min(us), max(us)
v_min, v_max = min(vs), max(vs)
uv_layer = bm.loops.layers.uv.verify()
for f in bm.faces:
    for loop in f.loops:
        co = loop.vert.co
        loop[uv_layer].uv = (
            (co.dot(right) - u_min) / (u_max - u_min),
            (co.dot(up) - v_min) / (v_max - v_min),
        )
bm.to_mesh(sm)
bm.free()
# Keep one UV map so glTF writes TEXCOORD_0 for the face we just mapped.
while len(sm.uv_layers) > 1:
    sm.uv_layers.remove(sm.uv_layers[-1])

screen_w = u_max - u_min
screen_h = v_max - v_min

# --- 4. orientation and origin ------------------------------------------------------
parts = [o for o in (body, screen, logo) if o is not None]
pts = [o.matrix_world @ v.co for o in parts for v in o.data.vertices]
min_v = mathutils.Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
max_v = mathutils.Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
pivot = mathutils.Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))
# Turn the front (+/-X) to -Y: that is glTF +Z, the front of the old computer.glb.
angle = -1.5707963 if front.x > 0 else 1.5707963
rot = mathutils.Matrix.Rotation(angle, 4, "Z")
fix = rot @ mathutils.Matrix.Translation(-pivot)
for o in parts:
    o.data.transform(fix)
    o.matrix_world = mathutils.Matrix.Identity(4)

# --- 5. export ----------------------------------------------------------------------
deselect_all()
for o in parts:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
)

size = max_v - min_v
print("MONITOR_BUILD ok out=%s" % OUT_PATH)
print("MONITOR_BUILD size_m width=%.4f depth=%.4f height=%.4f" % (size.y, size.x, size.z))
print("MONITOR_BUILD screen_m width=%.4f height=%.4f" % (screen_w, screen_h))
