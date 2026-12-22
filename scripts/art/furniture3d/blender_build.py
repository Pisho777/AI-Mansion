"""Our own furniture, modelled by code in Blender from the ComfyUI reference images.

  blender -b --factory-startup -P blender_build.py -- <out_dir> [--tex 1024] [piece ...]

Every piece leaves as ONE mesh with ONE material: clean quads, unwrapped, and a baked colour
texture (painted wood, fabric and metal, soft occlusion) made here, with nothing from outside.
Units are metres, origin on the floor, front to -Y (+Z in Godot). Seat and table heights are
the ones of the furniture being replaced, so people and monitors keep fitting.
"""
import os
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pieces_house  # noqa: E402
import pieces_office  # noqa: E402
from kit import finish  # noqa: E402

PIECES = {f.__name__: f for f in pieces_office.PIECES + pieces_house.PIECES}

argv = sys.argv[sys.argv.index("--") + 1:]
out_dir = os.path.abspath(argv[0])
tex_size = int(argv[argv.index("--tex") + 1]) if "--tex" in argv else 1024
names = [a for a in argv[1:] if a in PIECES] or list(PIECES)
os.makedirs(out_dir, exist_ok=True)
for piece in names:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PIECES[piece]()
    finish(piece, out_dir, tex_size)
