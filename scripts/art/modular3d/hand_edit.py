"""Hand sculpting of the base body: writes an editable .blend and brings it back to the game.

  blender -b --factory-startup -P hand_edit.py -- open   <file.blend> <reference sheet.png>
  blender -b <file.blend> -P hand_edit.py -- export <godot/assets/character_modules>

`export` refuses the file when the universal skeleton was touched. build_modules.py generates
the base from code and would overwrite the hand edited one: do not run it for chibi_f after.
"""
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import body as B  # noqa: E402
import common as c  # noqa: E402
import face as F  # noqa: E402

BASE = ["Body", "Head", "EyeShade", "Brows", "MouthInside", "LipUp", "LipLow"]
EYES = ["Iris", "Lash", "LashUnder", "Fold"]


def ramp_nodes(mat, uv, build):
    """Preview colours for Blender only; the game replaces the material by its name."""
    nt = mat.node_tree
    n = nt.nodes.new("ShaderNodeUVMap")
    n.uv_map = uv
    out = build(nt, n.outputs["UV"])
    nt.links.new(out, nt.nodes["Principled BSDF"].inputs["Base Color"])


def iris(nt, uv):
    m = nt.nodes.new("ShaderNodeMapping")
    s = F.FACE_UV_SCALE
    sx, sy = 1 / (0.0378 * s), 1 / (0.0472 * s)
    m.inputs["Scale"].default_value = (sx, sy, 0)
    m.inputs["Location"].default_value = (-(0.5 + 0.0027 * s) * sx, -(0.5 - 0.0005 * s) * sy, 0)
    d = nt.nodes.new("ShaderNodeVectorMath")
    d.operation = "LENGTH"
    r = nt.nodes.new("ShaderNodeValToRGB")
    e = r.color_ramp.elements
    r.color_ramp.interpolation = "CONSTANT"
    e[0].position, e[0].color = 0.0, c.hexc("1c2147")
    e[1].position, e[1].color = 1.0, c.hexc("ffffff")
    e.new(0.33).color = c.hexc("5f74c4")
    e.new(0.88).color = c.hexc("1c2147")
    half = nt.nodes.new("ShaderNodeMath")
    half.operation = "MULTIPLY"
    half.inputs[1].default_value = 0.999
    nt.links.new(uv, m.inputs["Vector"])
    nt.links.new(m.outputs["Vector"], d.inputs[0])
    nt.links.new(d.outputs["Value"], half.inputs[0])
    nt.links.new(half.outputs[0], r.inputs["Fac"])
    return r.outputs["Color"]


def underlayer(nt, uv):
    x = nt.nodes.new("ShaderNodeSeparateXYZ")
    r = nt.nodes.new("ShaderNodeValToRGB")
    e = r.color_ramp.elements
    r.color_ramp.interpolation = "CONSTANT"
    skin = c.hexc("ffe3d6")
    e[0].position, e[0].color = 0.0, skin
    e[1].position, e[1].color = 4 / 16, skin
    e.new(1 / 16).color = c.hexc("f3f0ff")
    nt.links.new(uv, x.inputs[0])
    nt.links.new(x.outputs["X"], r.inputs["Fac"])
    return r.outputs["Color"]


def sheet(name, img, loc, rot):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "IMAGE"
    e.data = img
    e.empty_display_size = max(img.size) * F.PX
    e.location, e.rotation_euler = loc, rot
    e.empty_image_depth = "BACK"
    e.show_empty_image_perspective = False
    e.use_empty_image_alpha = True
    e.color[3] = 0.6
    e.hide_select = True
    return c.link(e)


def make(path, ref):
    c.reset_scene()
    rig = c.build_rig()
    obs = [B.finish_body(B.body_mesh(rig)), F.build_head(), F.build_brows()] + F.build_mouth() + F.build_eyes("round")
    for o in obs:
        c.bind(o, rig)
        if o.data.shape_keys:
            for k in o.data.shape_keys.key_blocks:
                k.value = 0.0
            o.active_shape_key_index = 0
        o.data.materials[0].use_backface_culling = False
    ramp_nodes(bpy.data.materials["EyeBall"], "UVMap", iris)
    ramp_nodes(bpy.data.materials["Skin"], "Region", underlayer)
    rig.show_in_front = True
    rig.data.display_type = "STICK"
    rig.hide_select = True
    rig.hide_set(True)
    img = bpy.data.images.load(str(ref))
    img.pack()
    cx, cz = (768 * F.PX, (770 - 512) * F.PX)
    q = 1.5707963
    sheet("REF_frente", img, (cx - 350 * F.PX, 1.0, cz), (q, 0, 0))
    sheet("REF_perfil", img, (-1.0, cx - F.SIDE_X0 * F.PX, cz), (q, 0, q))
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                area.spaces[0].shading.type = "MATERIAL"
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
    print("SAVED", path, [o.name for o in obs])


def bring_back(out):
    rig = bpy.data.objects["ChibiRig"]
    now = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in rig.data.bones}
    ref = c.build_rig()
    want = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in ref.data.bones}
    bad = sorted(set(now) ^ set(want)) + [n for n in want if n in now and max((now[n][i] - want[n][i]).length for i in (0, 1)) > 1e-4]
    bpy.data.objects.remove(ref, do_unlink=True)
    missing = [n for n in BASE + EYES if n not in bpy.data.objects]
    if bad or missing:
        print("REFUSED skeleton changed:", bad, "missing objects:", missing)
        sys.exit(1)
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    rig.hide_select = False
    rig.hide_set(False)
    for o in BASE + EYES:
        bpy.data.objects[o].hide_set(False)
        bpy.data.objects[o].hide_select = False
    iris = bpy.data.objects["Iris"].data  # her right eye on the next UV tile: each eye can have its own colour
    lay = iris.uv_layers[0].data
    for p in iris.polygons:
        if p.center.x < 0:
            for li in p.loop_indices:
                lay[li].uv.x = lay[li].uv.x % 1.0 + 1.0
    for rel, names in (("base/chibi_f", BASE), ("eyes/eyes_round", EYES)):
        dest = out / f"{rel}.glb"
        c.export(dest, [rig] + [bpy.data.objects[n] for n in names])
        print("EXPORTED", dest, dest.stat().st_size // 1024, "KB")


a = sys.argv[sys.argv.index("--") + 1:]
if a[0] == "open":
    make(Path(a[1]).resolve(), Path(a[2]).resolve())
else:
    bring_back(Path(a[1]).resolve())
