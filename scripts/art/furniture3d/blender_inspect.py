"""Measure and/or render GLBs, one tile each (textured, wireframe optional).

  blender -b --factory-startup -P blender_inspect.py -- <out_dir> [--wire] [--size 420] <a.glb|a.obj> [...]

Prints one `INSPECT {json}` line per file: size in metres, triangles, loose parts, open edges.
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
wire = "--wire" in argv
size = int(argv[argv.index("--size") + 1]) if "--size" in argv else 420
files = [a for a in argv[1:] if a.endswith((".glb", ".obj"))]
out = argv[0]
os.makedirs(out, exist_ok=True)


def look_at(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


def render(path, center, radius):
    s = bpy.context.scene
    # on the CPU, so it never competes with Modly for the graphics card
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = 16
    s.cycles.use_denoising = True
    s.render.resolution_x = s.render.resolution_y = size
    s.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.80, 0.78, 0.74, 1)
    bg.inputs[1].default_value = 0.7
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 2.6
    sun.rotation_euler = (math.radians(48), 0, math.radians(35))
    s.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 60
    # front of every model is -Y in Blender (+Z in Godot)
    cam.location = center + Vector((0.55, 1.0 if "--back" in argv else -1.0, 0.55)).normalized() * radius * 4.0
    look_at(cam, center)
    s.collection.objects.link(cam)
    s.camera = cam
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)


for f in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    (bpy.ops.wm.obj_import if f.endswith(".obj") else bpy.ops.import_scene.gltf)(filepath=os.path.abspath(f))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    tris = parts = open_edges = 0
    for o in meshes:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        tris += sum(len(p.verts) - 2 for p in bm.faces)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        open_edges += sum(1 for e in bm.edges if len(e.link_faces) == 1)
        seen = set()
        for v in bm.verts:
            if v.index in seen:
                continue
            parts += 1
            stack = [v]
            seen.add(v.index)
            while stack:
                for e in stack.pop().link_edges:
                    for n in e.verts:
                        if n.index not in seen:
                            seen.add(n.index)
                            stack.append(n)
        bm.free()
    name = os.path.splitext(os.path.basename(f))[0]
    # Godot axes: x, height, z
    print("INSPECT " + json.dumps({
        "name": name, "size": [round(hi.x - lo.x, 3), round(hi.z - lo.z, 3), round(hi.y - lo.y, 3)],
        "floor": round(lo.z, 3), "center": [round((lo.x + hi.x) / 2, 3), round(-(lo.y + hi.y) / 2, 3)],
        "tris": tris, "parts": parts, "open_edges": open_edges, "kb": os.path.getsize(f) // 1024}))
    if wire:
        black = bpy.data.materials.new("wire")
        black.use_nodes = True
        p = next(n for n in black.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        p.inputs["Base Color"].default_value = (0.02, 0.02, 0.02, 1)
        clay = bpy.data.materials.new("clay")
        clay.use_nodes = True
        next(n for n in clay.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.75, 0.75, 0.78, 1)
        for o in meshes:
            o.data.materials.clear()
            o.data.materials.append(clay)
            o.data.materials.append(black)
            for p in o.data.polygons:
                p.material_index = 0
            m = o.modifiers.new("w", "WIREFRAME")
            m.thickness = (hi - lo).length * 0.0016 / max(o.matrix_world.to_scale())
            m.use_replace = False
            m.material_offset = 1
    render(os.path.abspath(os.path.join(out, name + ("_wire" if wire else "") + ".png")), (lo + hi) / 2, (hi - lo).length / 2)
