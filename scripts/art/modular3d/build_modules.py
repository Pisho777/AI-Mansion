"""Builds the modules of the characters (hair, clothes, accessories, animations), all of them
measured on the approved body, art-production/characters-3d/modular/chibi_base3.blend.

  blender -b --factory-startup -P build_modules.py -- --out godot/assets/character_modules [--only id,id]

One GLB per module, always on the universal skeleton (common.build_rig). The catalog with
the slots, colours and compatibility rules is godot/assets/character_modules/library.json.
"""
import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "chibi3d"))
import body as B  # noqa: E402
import chibi_anim_library as animlib  # noqa: E402
import common as c  # noqa: E402
import fit  # noqa: E402
import salon  # noqa: E402
import trinkets as T  # noqa: E402
import wardrobe as W  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--only", default="")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
OUT = Path(args.out).resolve()
ONLY = set(filter(None, args.only.split(",")))


def _hand(side):
    o, d, _u = c.arm_frame(side)
    return tuple(o + d * 0.31)


# Attachment points: bone + position in the rest pose (Blender metres). Attached modules
# are modelled in place and exported relative to their socket.
SOCKETS = {
    "head_top": ("head", (0, 0.0, 1.25)), "face": ("head", (0, -0.21, 0.926)), "neck": ("neck", (0, 0.008, 0.765)),
    "chest": ("chest", (0, -0.066, 0.69)), "back": ("chest", (0, 0.062, 0.69)), "hip_back": ("hips", (0, 0.088, 0.505)),
    "hand.L": ("hand.L", _hand(1)), "hand.R": ("hand.R", _hand(-1)),
}


def godot(p):
    return [round(p[0], 6), round(p[2], 6), round(-p[1], 6)]


def skinned(path, objs, rig, chains=None):
    for names, pts, parent in (chains or {}).values():
        c.add_chain(rig, names, pts, parent)
    for o in objs:
        c.bind(o, rig)
    c.export(path, [rig] + objs)
    return objs


def animations(rig, path):
    # a tiny skinned triangle per bone keeps every bone in the exported skeleton
    pts, faces = [], []
    names = [b.name for b in rig.data.bones if b.use_deform]
    for i, n in enumerate(names):
        p = rig.data.bones[n].head_local
        pts += [tuple(p), tuple(p + c.V((0.001, 0, 0))), tuple(p + c.V((0, 0, 0.001)))]
        faces.append((i * 3, i * 3 + 1, i * 3 + 2))
    me = bpy.data.meshes.new("Proxy")
    me.from_pydata(pts, [], faces)
    ob = c.link(bpy.data.objects.new("Proxy", me))
    for i, n in enumerate(names):
        ob.vertex_groups.new(name=n).add([i * 3, i * 3 + 1, i * 3 + 2], 1.0, "REPLACE")
    c.bind(ob, rig)
    animlib.build_all(rig, c.HEIGHT)
    c.export(path, [rig, ob], anims=True)
    REPORT["ground_speed"] = {k: round(v, 3) for k, v in animlib.GROUND_SPEED.items()}
    REPORT["reach_miss"] = {k: round(v, 4) for k, v in animlib.REACH_MISS.items()}
    return [ob]


def worn(fn):
    """fn(fit) -> object, or (object, bone chains)."""
    def make(rig, path):
        f = fit.Fit()
        r = fn(f)
        f.hide()
        ob, chains = r if isinstance(r, tuple) else (r, None)
        return skinned(path, [ob], rig, chains)
    return make


def haired(fn):
    return worn(lambda f: fn(salon.Scalp(f)))


def socketed(fn):
    def make(rig, path):
        bpy.data.objects.remove(rig, do_unlink=True)
        f = fit.Fit()
        ob, socket = fn(f, salon.Scalp(f))
        f.hide()
        if socket == "head_top":
            fit.around(ob)
        ob.data.transform(Matrix.Translation(-c.V(SOCKETS[socket][1])))
        c.export(path, [ob])
        return [ob]
    return make


OUTFITS = ["maid_classic", "maid_victorian", "maid_wa", "office_blazer", "office_vest", "office_blouse", "pencil_skirt", "office_trousers",
           "tee", "hoodie", "cardigan", "sundress", "overalls", "shorts", "jeans", "pleated_skirt", "swim_set", "bathrobe", "turtleneck",
           "duffle_coat", "pajamas"]
SHOES = ["mary_jane", "sneakers", "loafers", "boots", "bunny_slippers"]
# The base body and the eyes are sculpted by hand: chibi_base3.blend -> hand_edit.py export.
MODULES = {
    "anim/chibi_shared": animations,
    **{f"hair/{k}": haired(fn) for k, fn in salon.STYLES.items()},
    **{f"outfit/{k}": worn(getattr(W, k)) for k in OUTFITS},
    **{f"shoes/{k}": worn(lambda f, k=k: W.shoes(f, k)) for k in SHOES},
    **{f"accessory/{k}": socketed(fn) for k, fn in T.HEAD.items()},
    **{f"accessory/{k}": worn(fn) for k, fn in {**T.CHAINED, **T.LEGS}.items()},
}
REPORT: dict = {"rig": f"{c.RIG_ID}@{c.RIG_VERSION}", "height_m": c.HEIGHT}


def rig_contract():
    c.reset_scene()
    rig = c.build_rig()
    bones = {b.name: {"parent": b.parent.name if b.parent else "", "head": godot(b.head_local), "tail": godot(b.tail_local)}
             for b in rig.data.bones}
    data = {
        "description": "Universal skeleton of the modular characters. Godot space (metres, Y up, faces +Z). "
                       "Generated by scripts/art/modular3d; never edit bones by hand.",
        "id": c.RIG_ID, "version": c.RIG_VERSION, "height_m": c.HEIGHT, "rest_pose": "T",
        "extends": "ai-mansion-chibi-v1 (same 20 bones and axes) + toes.L/R",
        "extra_bone_prefixes": ["hair_", "tail_", "ear_", "cloth_"],
        "bones": bones,
        "sockets": {k: {"bone": b, "position": godot(p)} for k, (b, p) in SOCKETS.items()},
        "body_regions": B.REGIONS,
    }
    (OUT / "rig_contract.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n")


OUT.mkdir(parents=True, exist_ok=True)
rig_contract()
for mid, make in MODULES.items():
    if ONLY and mid.split("/")[1] not in ONLY:
        continue
    c.reset_scene()
    the_rig = c.build_rig()
    out = OUT / f"{mid}.glb"
    objs = make(the_rig, out)
    print("BUILT", mid, "tris", sum(c.tris(o) for o in objs), "KB", out.stat().st_size // 1024)
print("REPORT", json.dumps(REPORT))
