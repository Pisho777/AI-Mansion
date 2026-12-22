"""Bakes the downloaded BlenderKit floor and wall materials into tileable maps (BK-ASSETS).

    blender -b --factory-startup --python surfaces.py -- <download dir> <output dir> [name ...]

Each material in sources_surfaces.json becomes three 1K images that repeat every tile:
<name>_color.png, <name>_normal.png and <name>_rough.png. pbr_surface.gdshader draws them.
"""
import json
import pathlib
import sys

import bpy
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
SIZE = 1024


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    src, dst, only = pathlib.Path(args[0]), pathlib.Path(args[1]), args[2:]
    dst.mkdir(parents=True, exist_ok=True)
    for name in json.loads((HERE / "sources_surfaces.json").read_text(encoding="utf-8")):
        if only and name not in only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        with bpy.data.libraries.load(str(src / f"{name}.blend")) as (there, here):
            here.materials = there.materials[:1]
        mat = here.materials[0]
        bpy.ops.mesh.primitive_plane_add(size=1)
        ob = bpy.context.object
        ob.data.materials.append(mat)

        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        sc.cycles.device = "CPU"
        sc.cycles.samples = 4
        sc.render.bake.margin = 0
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output)
        for link in list(out.inputs["Displacement"].links):
            nt.links.remove(link)
        for n in nt.nodes:  # one repeat of the picture fills the map: the game sets its size
            if n.type == "MAPPING":
                n.inputs["Scale"].default_value = (1.0, 1.0, 1.0)
        for n in nt.nodes:  # some downloads forgot to mark the normal map as plain data
            if n.type == "NORMAL_MAP" and n.inputs["Color"].is_linked:
                img = n.inputs["Color"].links[0].from_node
                if img.type == "TEX_IMAGE" and img.image:
                    img.image.colorspace_settings.name = "Non-Color"
        em = nt.nodes.new("ShaderNodeEmission")
        for key, sock in (("color", "Base Color"), ("rough", "Roughness"), ("normal", None)):
            im = bpy.data.images.new(f"{name}_{key}", SIZE, SIZE, alpha=False)
            if key != "color":
                im.colorspace_settings.name = "Non-Color"
            if sock is None:
                nt.links.new(bsdf.outputs[0], out.inputs["Surface"])
            else:
                for link in list(em.inputs["Color"].links):
                    nt.links.remove(link)
                if bsdf.inputs[sock].is_linked:
                    nt.links.new(bsdf.inputs[sock].links[0].from_socket, em.inputs["Color"])
                else:
                    v = bsdf.inputs[sock].default_value
                    em.inputs["Color"].default_value = v if key == "color" else (v, v, v, 1.0)
                nt.links.new(em.outputs[0], out.inputs["Surface"])
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = im
            for n in nt.nodes:
                n.select = n == tex
            nt.nodes.active = tex
            bpy.ops.object.bake(type="NORMAL" if sock is None else "EMIT")
            if sock is None:  # a flat surface looks straight up on average: undo a tilted source
                px = np.empty(SIZE * SIZE * 4, dtype=np.float32)
                im.pixels.foreach_get(px)
                px = px.reshape(-1, 4)
                px[:, :2] = np.clip(px[:, :2] - px[:, :2].mean(0) + 0.5, 0.0, 1.0)
                im.pixels.foreach_set(px.ravel())
            im.filepath_raw = str(dst / f"{name}_{key}.png")
            im.file_format = "PNG"
            im.save()
        print(f"BK_SURFACE {name}")


main()
