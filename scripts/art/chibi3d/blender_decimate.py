"""Decimate a raw generator mesh BEFORE texturing (keeps its frame and orientation).

  blender -b --factory-startup -P blender_decimate.py -- <in.glb> <out.glb> <target_tris>

Why before: Trellis2 bakes a fragmented UV atlas; collapsing edges after texturing smears
UVs across islands and makes the texture speckled. Decimating first lets the texture be
baked directly onto the game-resolution mesh.
"""
import sys

import bmesh
import bpy

argv = sys.argv[sys.argv.index("--") + 1:]
src, dst, target = argv[0], argv[1], int(argv[2])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
me = obj.data
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(me)
bm.free()
tris = sum(len(p.vertices) - 2 for p in me.polygons)
if tris > target:
    mod = obj.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = target / tris
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
for p in me.polygons:
    p.use_smooth = True
out_tris = sum(len(p.vertices) - 2 for p in me.polygons)
for m in list(me.materials):
    pass
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", use_selection=True, export_materials="NONE")
print(f"DECIMATE {tris} -> {out_tris} tris")
