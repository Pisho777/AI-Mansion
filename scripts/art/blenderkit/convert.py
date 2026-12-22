"""Turns the downloaded BlenderKit models into game-ready GLBs (BK-ASSETS).

    blender -b --factory-startup --python convert.py -- <download dir> <output dir> [slot ...]

Each model becomes ONE mesh with ONE material (one draw call): joined, scaled to the size of
the furniture it replaces, simplified to its triangle budget, and its colour, roughness/metal
and normal maps baked into one small texture set. Sizes are in game axes (x right, y up,
z front); the model stands on y = 0, centred on x/z, with its front towards +Z.
"""
import json
import math
import pathlib
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = pathlib.Path(__file__).resolve().parent


def bounds(ob):
    vs = [ob.matrix_world @ v.co for v in ob.data.vertices]
    return (Vector([min(v[i] for v in vs) for i in range(3)]),
            Vector([max(v[i] for v in vs) for i in range(3)]))


def cutout(mat):
    """The socket that says where a leaf is opaque, when the material cuts it out."""
    nt = mat.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output)
    if not out.inputs["Surface"].is_linked:
        return None
    mix = out.inputs["Surface"].links[0].from_node
    if mix.type != "MIX_SHADER" or not mix.inputs[1].is_linked or not mix.inputs[0].is_linked:
        return None
    first = mix.inputs[1].links[0].from_node
    return mix.inputs[0].links[0].from_socket if first.type == "BSDF_TRANSPARENT" else None


def open_blend(path):
    """Original plant files: keep the curved leaf cards, lighten the smooth pots and stems."""
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
    for o in bpy.context.scene.objects:
        if o.type != "MESH":
            continue
        for m in list(o.modifiers):
            if m.type == "SUBSURF":
                if len(o.data.polygons) > 100:
                    o.modifiers.remove(m)
                else:
                    m.levels = 3
        if len(o.data.polygons) > 1000 and not any(cutout(s.material) for s in o.material_slots if s.material):
            m = o.modifiers.new("dec", "DECIMATE")
            m.ratio = min(1.0, (400 if o.dimensions.x < 0.05 or "Nurbs" in o.name else 1500) / len(o.data.polygons))
        for uv in o.data.uv_layers:
            if uv.active_render:
                uv.name = "src"
                break
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.convert(target="MESH")
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and "src" in o.data.uv_layers:
            o.data.uv_layers["src"].active_render = True


def load(src, slot, drop):
    path = src / f"{slot}.blend"
    if path.exists():
        open_blend(path)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(src / f"{slot}.glb"))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and len(o.data.polygons)
              and not (drop and o.name.startswith(tuple(drop)))]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        if o.data.users > 1:
            o.data = o.data.copy()
    for o in list(bpy.context.scene.objects):
        if o not in meshes:
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    for name in drop:  # e.g. a picture's glass, which would hide the picture in the bake
        idx = [i for i, m in enumerate(ob.data.materials) if m and m.name.startswith(name)]
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in idx], context="FACES")
        bm.to_mesh(ob.data)
        bm.free()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = slot
    ob.data.name = slot
    return ob


def fit(ob, cfg):
    if cfg.get("stand"):
        ob.data.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    if cfg.get("flip"):
        ob.data.transform(Matrix.Rotation(math.radians(180), 4, "X"))
    if cfg.get("yaw"):
        ob.data.transform(Matrix.Rotation(math.radians(cfg["yaw"]), 4, "Z"))
    lo, hi = bounds(ob)
    size = hi - lo  # blender axes: x = game x, y = game depth, z = game height
    if "box" in cfg:
        w, h, d = cfg["box"]
        s = Vector((w / size.x, d / size.y, h / size.z))
    elif "h" in cfg and "w" in cfg:
        s = Vector((cfg["w"] / size.x, cfg["w"] / size.x, cfg["h"] / size.z))
    elif "h" in cfg:
        s = Vector([cfg["h"] / size.z] * 3)
    elif "w" in cfg:
        s = Vector([cfg["w"] / size.x] * 3)
    else:
        s = Vector([cfg["d"] / size.y] * 3)
    mid = (lo + hi) / 2
    # Paintings hang on a wall: their back sits 5 cm behind the origin, as in the old model.
    # "wall" models touch the wall at the origin and "hang" ones hang down from it.
    y0 = hi.y if cfg.get("wall") else hi.y - 0.05 / s.y if cfg.get("stand") else mid.y
    z0 = hi.z if cfg.get("hang") else lo.z
    ob.data.transform(Matrix.Diagonal(s.to_4d()) @ Matrix.Translation((-mid.x, -y0, -z0)))
    # An L-shaped desk: moved forward so the origin is under the middle of its main top.
    ob.data.transform(Matrix.Translation((0.0, -cfg.get("forward", 0.0), 0.0)))
    ob.data.update()


def simplify(ob, budget, planar):
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0001)
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if planar:  # flat furniture: merge the flat faces first, collapsing them bends the tops
        bpy.ops.mesh.dissolve_limited(angle_limit=math.radians(planar), delimit={"MATERIAL"})
        bpy.ops.mesh.quads_convert_to_tris(quad_method="BEAUTY", ngon_method="BEAUTY")
    bpy.ops.object.mode_set(mode="OBJECT")
    count = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if count > budget:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = budget / count
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
    if ob.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    return tris, sum(len(p.vertices) - 2 for p in ob.data.polygons)


def source(nt, sock, fill=(0.5, 0.5, 0.5)):
    """The socket feeding `sock`, or a node holding its constant value."""
    if sock.is_linked:
        n = sock.links[0].from_node
        if n.type == "TEX_IMAGE" and n.image is None:  # the download lost this texture
            sock.id_data.links.remove(sock.links[0])
            sock.default_value = (*fill, 1.0)
        else:
            return sock.links[0].from_socket
    if sock.type == "RGBA":
        n = nt.nodes.new("ShaderNodeRGB")
    else:
        n = nt.nodes.new("ShaderNodeValue")
    n.outputs[0].default_value = sock.default_value
    return n.outputs[0]


def bake(ob, high, slot, size, cfg):
    """Bakes the detailed original (`high`) onto the simplified model's own texture set."""
    me = ob.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
    bpy.ops.uv.pack_islands(margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")

    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 8
    sc.render.bake.margin = max(4, size // 128)
    imgs = {k: bpy.data.images.new(f"{slot}_{k}", size, size, alpha=False) for k in ("color", "orm", "normal")}
    for k in ("orm", "normal"):
        imgs[k].colorspace_settings.name = "Non-Color"

    # The detailed model shows one channel at a time as plain light.
    rigs = []
    cut = False
    for mat in {s.material for s in high.material_slots if s.material}:
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output)
        for prefix, (red, green, blue, rough) in cfg.get("paint", {}).items():  # glass: plain colour
            if mat.name.startswith(prefix):
                for key, value in (("Base Color", (red, green, blue, 1.0)), ("Roughness", rough), ("Metallic", 0.0)):
                    for link in list(bsdf.inputs[key].links):
                        nt.links.remove(link)
                    bsdf.inputs[key].default_value = value
        em = nt.nodes.new("ShaderNodeEmission")
        orm = nt.nodes.new("ShaderNodeCombineColor")
        orm.inputs[0].default_value = 1.0
        nt.links.new(source(nt, bsdf.inputs["Roughness"]), orm.inputs[1])
        if "metal" in cfg:
            orm.inputs[2].default_value = cfg["metal"]
        else:
            nt.links.new(source(nt, bsdf.inputs["Metallic"]), orm.inputs[2])
        hole = cutout(mat)
        if hole is None:
            one = nt.nodes.new("ShaderNodeValue")
            one.outputs[0].default_value = 1.0
            hole = one.outputs[0]
        else:
            cut = True
        rigs.append((nt, bsdf, out, em, orm, hole, source(nt, bsdf.inputs["Base Color"], cfg.get("fill", (0.5, 0.5, 0.5)))))

    mat = bpy.data.materials.new(slot)
    mat.use_backface_culling = not slot.startswith(("plant", "flowers", "bed"))
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    me.materials.clear()
    me.materials.append(mat)
    for p in me.polygons:
        p.material_index = 0
    tex = {}
    for k, im in imgs.items():
        tex[k] = nt.nodes.new("ShaderNodeTexImage")
        tex[k].image = im

    high.select_set(True)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    reach = max(ob.dimensions) * cfg.get("reach", 0.02)
    if cut:
        imgs["alpha"] = bpy.data.images.new(f"{slot}_alpha", size, size, alpha=False)
        imgs["alpha"].colorspace_settings.name = "Non-Color"
        tex["alpha"] = nt.nodes.new("ShaderNodeTexImage")
        tex["alpha"].image = imgs["alpha"]
    for key in imgs:
        for hnt, hbsdf, out, em, orm, hole, col in rigs:
            if key == "normal":
                hnt.links.new(hbsdf.outputs[0], out.inputs["Surface"])
            else:
                hnt.links.new({"color": col, "orm": orm.outputs[0], "alpha": hole}[key], em.inputs["Color"])
                hnt.links.new(em.outputs[0], out.inputs["Surface"])
        for n in nt.nodes:
            n.select = n == tex[key]
        nt.nodes.active = tex[key]
        bpy.ops.object.bake(type="NORMAL" if key == "normal" else "EMIT", use_selected_to_active=True,
                            cage_extrusion=reach, max_ray_distance=reach * 2.5)
    if "tint" in cfg:
        px = np.empty(size * size * 4, dtype=np.float32)
        imgs["color"].pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        sat = px[:, :3].max(1) - px[:, :3].min(1)
        grey = (sat < 0.12)[:, None]  # fabric only: the wood keeps its own colour
        px[:, :3] = np.where(grey, px[:, :3] * np.array(cfg["tint"], dtype=np.float32), px[:, :3])
        imgs["color"].pixels.foreach_set(px.ravel())
    if "gain" in cfg:  # brings very dark materials up to the light level of the rooms
        px = np.empty(size * size * 4, dtype=np.float32)
        imgs["color"].pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        px[:, :3] = np.clip(px[:, :3] * cfg["gain"] + cfg.get("lift", 0.0), 0.0, 0.92)
        imgs["color"].pixels.foreach_set(px.ravel())
    if "glow" in cfg:  # the lamp shade: every face whose middle sits above this height
        bright = nt.nodes.new("ShaderNodeTexImage")
        lit = np.empty(size * size * 4, dtype=np.float32)
        imgs["color"].pixels.foreach_get(lit)
        lit = lit.reshape(size, size, 4)
        mask = np.zeros((size, size), dtype=bool)
        top = max(v.co.z for v in me.vertices) * cfg["glow"]
        uv = me.uv_layers[0].data
        for p in me.polygons:
            if p.center.z < top:
                continue
            t = np.array([uv[i].uv[:] for i in p.loop_indices]) * size
            lo, hi = np.floor(t.min(0)).astype(int) - 1, np.ceil(t.max(0)).astype(int) + 2
            lo = np.maximum(lo, 0)
            mask[lo[1]:hi[1], lo[0]:hi[0]] = True
        lit[:, :, :3] = np.where(mask[:, :, None], lit[:, :, :3] * np.array([1.0, 0.78, 0.5], np.float32), 0.0)
        imgs["glow"] = bpy.data.images.new(f"{slot}_glow", size, size, alpha=False)
        imgs["glow"].pixels.foreach_set(lit.ravel())
        bright.image = imgs["glow"]
        nt.links.new(bright.outputs[0], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 2.0
    if cut:
        a, c = np.empty(size * size * 4, np.float32), np.empty(size * size * 4, np.float32)
        imgs.pop("alpha").pixels.foreach_get(a)
        imgs["color"].pixels.foreach_get(c)
        a, c = a.reshape(-1, 4)[:, 0], c.reshape(-1, 4)
        c[a < 0.5, :3] = c[a >= 0.5, :3].mean(0)  # no dark fringe when the texture shrinks
        c[:, 3] = a
        rgba = bpy.data.images.new(f"{slot}_color_a", size, size, alpha=True)
        rgba.pixels.foreach_set(c.ravel())
        imgs["color"] = tex["color"].image = rgba
        nt.nodes.remove(tex.pop("alpha"))
        clip = nt.nodes.new("ShaderNodeMath")  # exported as glTF alphaMode MASK
        clip.operation = "GREATER_THAN"
        clip.inputs[1].default_value = 0.5
        nt.links.new(tex["color"].outputs[1], clip.inputs[0])
        nt.links.new(clip.outputs[0], bsdf.inputs["Alpha"])
    for im in imgs.values():
        im.pack()

    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tex["color"].outputs[0], bsdf.inputs["Base Color"])
    nt.links.new(tex["orm"].outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[1], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs[2], bsdf.inputs["Metallic"])
    nt.links.new(tex["normal"].outputs[0], nm.inputs["Color"])
    nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
    bpy.data.objects.remove(high)
    ob.select_set(True)


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    src, dst, only = pathlib.Path(args[0]), pathlib.Path(args[1]), args[2:]
    dst.mkdir(parents=True, exist_ok=True)
    for slot, cfg in json.loads((HERE / "slots.json").read_text()).items():
        if only and slot not in only:
            continue
        ob = load(src, slot, cfg.get("drop", []))
        fit(ob, cfg)
        high = ob.copy()
        high.data = ob.data.copy()
        bpy.context.scene.collection.objects.link(high)
        high.select_set(False)
        before, after = simplify(ob, cfg["tris"], cfg.get("planar", 0))
        bake(ob, high, slot, cfg["tex"], cfg)
        lo, hi = bounds(ob)
        bpy.ops.export_scene.gltf(filepath=str(dst / f"{slot}.glb"), export_format="GLB",
                                  use_selection=True, export_image_format="AUTO",
                                  export_tangents=False, export_animations=False)
        print(f"BK_CONVERT {slot} tris {before} -> {after} size x{hi.x - lo.x:.2f} y{hi.z - lo.z:.2f} z{hi.y - lo.y:.2f}")


main()
