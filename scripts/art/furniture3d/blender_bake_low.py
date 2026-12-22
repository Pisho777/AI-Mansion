"""Bake a textured high mesh onto a clean low mesh and fit it to the game slot.

  blender -b --factory-startup -P blender_bake_low.py -- <high_textured.glb> <low.obj> <out.glb>
      --size X,H,Z (metres, Godot axes) [--yaw deg] [--tex 1024] [--tris 12000] [--stretch]

One mesh, one material, colour + normal map, origin on the floor, front to +Z in Godot.
"""
import json
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
high_p, low_p, out = argv[:3]


def opt(name, default):
    return argv[argv.index(name) + 1] if name in argv else default


size = [float(v) for v in opt("--size", "1,1,1").split(",")]
yaw = float(opt("--yaw", "0"))
limit = int(opt("--tris", "12000"))
tex = int(opt("--tex", "1024"))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def solo(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


bpy.ops.import_scene.gltf(filepath=high_p)
high = [o for o in sc.objects if o.type == "MESH"][0]
solo(high)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.wm.obj_import(filepath=low_p)
low = bpy.context.view_layer.objects.active
solo(low)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
tris = sum(len(p.vertices) - 2 for p in low.data.polygons)
if tris > limit:  # no quads for this one (see retopo.sh)
    mod = low.modifiers.new("d", "DECIMATE")
    mod.ratio = limit / tris
    bpy.ops.object.modifier_apply(modifier=mod.name)

# fit: uniform scale inside the slot, standing on the floor, centred
rot = Matrix.Rotation(math.radians(yaw), 4, "Z")
for o in (high, low):
    o.data.transform(rot)
pts = [v.co for v in low.data.vertices]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
d = hi - lo
k = min(size[0] / d.x, size[1] / d.z, size[2] / d.y)
ks = Vector((size[0] / d.x, size[2] / d.y, size[1] / d.z)) if "--stretch" in argv else Vector((k, k, k))
fit = Matrix.Diagonal((*ks, 1)) @ Matrix.Translation(-Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)))
for o in (high, low):
    o.data.transform(fit)
    o.data.update()

for o in (high, low):  # both can arrive inside out
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
solo(high)
bpy.ops.object.shade_smooth()
solo(low)
bpy.ops.object.shade_smooth()
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.006)
bpy.ops.object.mode_set(mode="OBJECT")
low.data.materials.clear()
mat = bpy.data.materials.new("furniture")
mat.use_nodes = True
low.data.materials.append(mat)
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Roughness"].default_value = 0.75
col = nt.nodes.new("ShaderNodeTexImage")
col.image = bpy.data.images.new("color", tex, tex)
nrm = nt.nodes.new("ShaderNodeTexImage")
nrm.image = bpy.data.images.new("normal", tex, tex)
nrm.image.colorspace_settings.name = "Non-Color"

# high colour as emission, so the bake carries no lighting
for m in high.data.materials:
    t = m.node_tree
    p = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    link = p.inputs["Base Color"].links
    em = t.nodes.new("ShaderNodeEmission")
    if link:
        t.links.new(link[0].from_socket, em.inputs[0])
    else:
        em.inputs[0].default_value = p.inputs["Base Color"].default_value
    o = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    t.links.new(em.outputs[0], o.inputs["Surface"])

sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 4
b = sc.render.bake
b.use_selected_to_active = True
b.cage_extrusion = 0.02 * max(size)
b.max_ray_distance = 0.05 * max(size)
b.margin = 8
bpy.ops.object.select_all(action="DESELECT")
high.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
for node, kind in ((col, "EMIT"), (nrm, "NORMAL")):
    nt.nodes.active = node
    bpy.ops.object.bake(type=kind)
    node.image.pack()
nt.links.new(col.outputs[0], bsdf.inputs["Base Color"])
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(nrm.outputs[0], nm.inputs["Color"])
nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
solo(low)
quads = sum(1 for p in low.data.polygons if len(p.vertices) == 4)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_image_format="JPEG")
print("BAKED " + json.dumps({"faces": len(low.data.polygons), "quads": quads, "scale": round(k, 3), "size": [round(d.x * ks.x, 3), round(d.z * ks.z, 3), round(d.y * ks.y, 3)]}))
