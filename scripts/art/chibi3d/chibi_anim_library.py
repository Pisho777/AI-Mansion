"""Shared procedural animation library for the AI MANSION chibi skeleton.

Every clip is written as bone-LOCAL rotations (degrees) so the same clip fits every
character built by chibi_rig.py (same bone names, rolls aligned to the character's
forward axis):

  local X  = hinge: +X bends the bone forward (spine leans forward, head nods down,
             arm/leg swing forward, elbow flexes). Knees flex with -X.
  local Z  = forward axis: rotates in the frontal plane. Use `ab(side, deg)` for arms:
             positive = raise the arm sideways (abduction) on both sides.
  local Y  = twist along the bone.

Clip names are the contract with the game (see godot/assets/characters3d/catalog.json):
loops end with the same pose they start with. Frame rate 30 fps.
"""
from __future__ import annotations

import math

import bpy
from mathutils import Euler, Quaternion

FPS = 30
SIDES = (("L", 1), ("R", -1))

# clip name -> (frames, loop)
CLIPS: dict[str, tuple[int, bool]] = {}


def _q(deg):
    x, y, z = (math.radians(a) for a in deg)
    return Euler((x, y, z), "XYZ").to_quaternion()


class Ctx:
    def __init__(self, rig, height):
        self.rig = rig
        self.H = height
        bones = rig.data.bones
        self.base: dict[str, tuple[float, float, float]] = {}
        # Relax the A-pose: put each upper arm ~68 degrees below horizontal.
        for tag, side in SIDES:
            b = bones[f"upper_arm.{tag}"]
            d = (b.tail_local - b.head_local).normalized()
            below = math.degrees(math.asin(max(-1.0, min(1.0, -d.z))))
            lower = 68.0 - below
            self.base[f"upper_arm.{tag}"] = (0.0, 0.0, ab(side, -lower))
            self.base[f"forearm.{tag}"] = (8.0, 0.0, 0.0)
        th = bones["thigh.L"]
        self.thigh_len = (th.tail_local - th.head_local).length
        sh = bones["shin.L"]
        self.shin_len = (sh.tail_local - sh.head_local).length


def ab(side: int, deg: float) -> float:
    """Arm abduction in local Z for a side (+1 left, -1 right): positive raises."""
    return deg if side == 1 else -deg


def pose(ctx: Ctx, extra: dict) -> dict:
    """Merge a pose on top of the relaxed base (arm deltas compose with the base)."""
    out = {k: v for k, v in ctx.base.items()}
    for k, v in extra.items():
        if k in out and k.startswith(("upper_arm", "forearm")):
            b = out[k]
            out[k] = (b[0] + v[0], b[1] + v[1], b[2] + v[2])
        else:
            out[k] = v
    return out


def new_action(ctx: Ctx, name: str, frames: int, loop: bool, keys: list[tuple[float, dict, tuple]]):
    """keys: (frame, {bone: (x,y,z)}, root_offset (x, up, forward) in metres)."""
    rig = ctx.rig
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    pbones = rig.pose.bones
    all_bones = set()
    for _, p, _r in keys:
        all_bones.update(p.keys())
    all_bones.update(ctx.base.keys())
    for frame, p, root in keys:
        full = pose(ctx, p)
        for bn in all_bones:
            pb = pbones[bn]
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = _q(full.get(bn, (0.0, 0.0, 0.0)))
            pb.keyframe_insert("rotation_quaternion", frame=frame)
        rp = pbones["root"]
        x, up, fwd = root
        rp.location = (x, up, fwd)  # root local: X right/left, Y up, Z forward
        rp.keyframe_insert("location", frame=frame)
    for fc in _fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.easing = "AUTO"
        if loop:
            fc.modifiers.new("CYCLES")
    act.frame_range = (keys[0][0], frames)
    act.use_frame_range = True
    # push to NLA so the glTF exporter writes every action
    tr = rig.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, int(keys[0][0]), act)
    st.action_frame_end = frames
    rig.animation_data.action = None
    CLIPS[name] = (frames, loop)
    return act


def _fcurves(act):
    # Blender 4.4+ layered actions keep fcurves in channelbags
    if hasattr(act, "fcurves") and len(getattr(act, "fcurves", [])) > 0:
        return list(act.fcurves)
    out = []
    for layer in getattr(act, "layers", []):
        for strip in layer.strips:
            for cb in getattr(strip, "channelbags", []):
                out.extend(cb.fcurves)
    return out


def sym(name: str, tag_pose) -> dict:
    """Builds both sides from a function side->(x,y,z) for a bone family name."""
    return {f"{name}.{t}": tag_pose(s) for t, s in SIDES}


# ----------------------------------------------------------------------------- clips
def clip_idle(c: Ctx):
    H = c.H
    k = []
    for f, ph in ((1, 0.0), (23, 0.25), (45, 0.5), (68, 0.75), (90, 1.0)):
        s = math.sin(ph * 2 * math.pi)
        s2 = math.sin(ph * 4 * math.pi)
        k.append((f, {
            "spine": (1.0 + 1.0 * s, 0, 0),
            "chest": (-1.5 * s, 0, 0.6 * s2),
            "neck": (1.0, 0, 0),
            "head": (2.0 + 1.5 * s2, 2.5 * s, 2.0 * math.sin(ph * 2 * math.pi + 1.0)),
            **sym("upper_arm", lambda sd: (2.0 * s, 0, ab(sd, 1.5 * s))),
            **sym("forearm", lambda sd: (4.0 + 2.0 * s, 0, 0)),
        }, (0, 0.004 * H * s, 0)))
    new_action(c, "idle", 90, True, k)


def clip_idle_alt(c: Ctx):
    # looks around and shifts weight: the "idle_taunt" after long inactivity
    H = c.H
    k = [
        (1, {"head": (2, 0, 0)}, (0, 0, 0)),
        (20, {"head": (0, 0, 28), "chest": (0, 0, 6), "hips": (0, 0, 0)}, (0.01 * H, 0, 0)),
        (45, {"head": (0, 0, 28), "chest": (0, 0, 6)}, (0.01 * H, 0, 0)),
        (65, {"head": (-4, 0, -26), "chest": (0, 0, -6)}, (-0.01 * H, 0, 0)),
        (90, {"head": (-4, 0, -26), "chest": (0, 0, -6)}, (-0.01 * H, 0, 0)),
        (110, {"head": (2, 0, 0), **sym("upper_arm", lambda sd: (0, 0, ab(sd, 25))), "chest": (-6, 0, 0)}, (0, 0.01 * H, 0)),
        (130, {"head": (2, 0, 0)}, (0, 0, 0)),
    ]
    new_action(c, "idle_alt", 130, False, k)


def clip_walk(c: Ctx):
    H = c.H
    n = 26
    k = []
    for i in range(5):
        ph = i / 4.0
        s = math.sin(ph * 2 * math.pi)
        cpos = math.cos(ph * 2 * math.pi)
        bob = abs(math.sin(ph * 2 * math.pi))
        frame = 1 + round(ph * (n - 1))
        k.append((frame, {
            "hips": (0, 0, -5 * s),
            "spine": (4, 0, 0),
            "chest": (0, 0, 7 * s),
            "head": (-2, 0, -4 * s),
            "thigh.L": (26 * s, 0, 0),
            "thigh.R": (-26 * s, 0, 0),
            "shin.L": (-(14 + 26 * max(0.0, -cpos)) if s < 0 else -8, 0, 0),
            "shin.R": (-(14 + 26 * max(0.0, cpos)) if s > 0 else -8, 0, 0),
            "foot.L": (-10 * s, 0, 0),
            "foot.R": (10 * s, 0, 0),
            "upper_arm.L": (-22 * s, 0, ab(1, 4)),
            "upper_arm.R": (22 * s, 0, ab(-1, 4)),
            "forearm.L": (14 + 10 * max(0, -s), 0, 0),
            "forearm.R": (14 + 10 * max(0, s), 0, 0),
        }, (0, 0.016 * H * bob - 0.008 * H, 0)))
    new_action(c, "walk", n, True, k)


def clip_run(c: Ctx):
    # the game moves characters at 4 m/s: chibi legs need a quick run cycle
    H = c.H
    n = 18
    k = []
    for i in range(5):
        ph = i / 4.0
        s = math.sin(ph * 2 * math.pi)
        cpos = math.cos(ph * 2 * math.pi)
        bob = abs(math.sin(ph * 2 * math.pi))
        frame = 1 + round(ph * (n - 1))
        k.append((frame, {
            "hips": (0, 0, -7 * s),
            "spine": (12, 0, 0),
            "chest": (4, 0, 9 * s),
            "head": (-8, 0, -5 * s),
            "thigh.L": (40 * s, 0, 0),
            "thigh.R": (-40 * s, 0, 0),
            "shin.L": (-(20 + 50 * max(0.0, -cpos)) if s < 0 else -14, 0, 0),
            "shin.R": (-(20 + 50 * max(0.0, cpos)) if s > 0 else -14, 0, 0),
            "foot.L": (-14 * s, 0, 0),
            "foot.R": (14 * s, 0, 0),
            "upper_arm.L": (-38 * s, 0, ab(1, 10)),
            "upper_arm.R": (38 * s, 0, ab(-1, 10)),
            "forearm.L": (70, 0, 0),
            "forearm.R": (70, 0, 0),
        }, (0, 0.03 * H * bob - 0.015 * H, 0)))
    new_action(c, "run", n, True, k)


def clip_think(c: Ctx):
    hand_chin = {
        "upper_arm.R": (62, 0, ab(-1, 8)),
        "forearm.R": (118, 0, 0),
        "hand.R": (-20, 0, 0),
        "upper_arm.L": (28, 0, ab(1, -4)),
        "forearm.L": (70, 0, 0),
    }
    k = [
        (1, {**hand_chin, "head": (4, 0, -8), "chest": (2, 0, 0)}, (0, 0, 0)),
        (45, {**hand_chin, "head": (8, -4, 6), "chest": (3, 0, 2)}, (0, 0, 0)),
        (90, {**hand_chin, "head": (4, 0, -8), "chest": (2, 0, 0)}, (0, 0, 0)),
    ]
    new_action(c, "think", 90, True, k)


def clip_talk(c: Ctx):
    k = []
    poses = [
        {"upper_arm.R": (34, 0, ab(-1, 10)), "forearm.R": (60, 0, 0), "hand.R": (0, 0, 10), "head": (2, 0, 4)},
        {"upper_arm.R": (24, 0, ab(-1, 18)), "forearm.R": (48, 0, 0), "upper_arm.L": (18, 0, ab(1, 14)), "forearm.L": (40, 0, 0), "head": (-3, 0, -3)},
        {"upper_arm.L": (34, 0, ab(1, 10)), "forearm.L": (62, 0, 0), "head": (4, 0, -5)},
        {"upper_arm.R": (34, 0, ab(-1, 10)), "forearm.R": (60, 0, 0), "hand.R": (0, 0, 10), "head": (2, 0, 4)},
    ]
    for i, p in enumerate(poses):
        k.append((1 + i * 24, {**p, "chest": (1, 0, 0)}, (0, 0, 0)))
    new_action(c, "talk", 73, True, k)


def clip_wave(c: Ctx):
    up = {"upper_arm.R": (10, 0, ab(-1, 120)), "forearm.R": (20, 0, 0), "head": (0, 0, -6)}
    k = [(1, {}, (0, 0, 0))]
    f = 10
    for i in range(4):
        k.append((f, {**up, "forearm.R": (20, 0, 22 if i % 2 == 0 else -18), "hand.R": (0, 0, 10 if i % 2 == 0 else -10)}, (0, 0, 0)))
        f += 8
    k.append((f + 12, {}, (0, 0, 0)))
    new_action(c, "wave", f + 12, False, k)


def clip_greet(c: Ctx):
    # polite bow, hands together in front
    hands = {**sym("upper_arm", lambda s: (22, 0, ab(s, -8))), **sym("forearm", lambda s: (70, 0, 0))}
    k = [
        (1, {}, (0, 0, 0)),
        (12, {**hands, "spine": (14, 0, 0), "chest": (12, 0, 0), "head": (8, 0, 0)}, (0, 0, 0)),
        (26, {**hands, "spine": (14, 0, 0), "chest": (12, 0, 0), "head": (8, 0, 0)}, (0, 0, 0)),
        (44, {}, (0, 0, 0)),
    ]
    new_action(c, "greet", 44, False, k)


def clip_apologize(c: Ctx):
    hands = {**sym("upper_arm", lambda s: (24, 0, ab(s, -8))), **sym("forearm", lambda s: (74, 0, 0))}
    k = [
        (1, {}, (0, 0, 0)),
        (14, {**hands, "spine": (22, 0, 0), "chest": (20, 0, 0), "head": (12, 0, 0)}, (0, 0, 0)),
        (40, {**hands, "spine": (22, 0, 0), "chest": (20, 0, 0), "head": (14, 0, 0)}, (0, 0, 0)),
        (60, {}, (0, 0, 0)),
    ]
    new_action(c, "apologize", 60, False, k)


def clip_attention(c: Ctx):
    H = c.H
    k = [
        (1, {}, (0, 0, 0)),
        (6, {"head": (-8, 0, 0), "chest": (-4, 0, 0), **sym("upper_arm", lambda s: (0, 0, ab(s, 10)))}, (0, 0.025 * H, 0)),
        (14, {"head": (-4, 0, 6), "chest": (-2, 0, 0)}, (0, 0, 0)),
        (30, {}, (0, 0, 0)),
    ]
    new_action(c, "attention", 30, False, k)


def clip_work(c: Ctx):
    # typing at a desk: forearms forward, alternating hands
    base = {**sym("upper_arm", lambda s: (34, 0, ab(s, -6))), **sym("forearm", lambda s: (64, 0, 0)), "head": (12, 0, 0), "chest": (6, 0, 0)}
    k = []
    for i in range(5):
        a = 1 if i % 2 == 0 else -1
        k.append((1 + i * 10, {**base,
                               "hand.L": (-10 + 8 * a, 0, 0), "hand.R": (-10 - 8 * a, 0, 0),
                               "forearm.L": (64 + 4 * a, 0, 0), "forearm.R": (64 - 4 * a, 0, 0),
                               "head": (12, 0, 2 * a)}, (0, 0, 0)))
    new_action(c, "work", 41, True, k)


def clip_use_tools(c: Ctx):
    base = {"upper_arm.L": (30, 0, ab(1, -4)), "forearm.L": (60, 0, 0), "head": (14, 0, -6), "chest": (8, 0, -4)}
    k = [
        (1, {**base, "upper_arm.R": (70, 0, ab(-1, 10)), "forearm.R": (60, 0, 0)}, (0, 0, 0)),
        (12, {**base, "upper_arm.R": (40, 0, ab(-1, 10)), "forearm.R": (30, 0, 0), "hand.R": (20, 0, 0)}, (0, 0, 0)),
        (18, {**base, "upper_arm.R": (36, 0, ab(-1, 10)), "forearm.R": (28, 0, 0), "hand.R": (24, 0, 0)}, (0, -0.003 * c.H, 0)),
        (34, {**base, "upper_arm.R": (70, 0, ab(-1, 10)), "forearm.R": (60, 0, 0)}, (0, 0, 0)),
    ]
    new_action(c, "use_tools", 34, True, k)


def clip_read(c: Ctx):
    book = {**sym("upper_arm", lambda s: (40, 0, ab(s, -10))), **sym("forearm", lambda s: (82, 0, 0)), **sym("hand", lambda s: (-18, 0, 0))}
    k = [
        (1, {**book, "head": (18, 0, -3), "chest": (4, 0, 0)}, (0, 0, 0)),
        (50, {**book, "head": (18, 0, 3), "chest": (4, 0, 0)}, (0, 0, 0)),
        (62, {**book, "upper_arm.R": (46, 0, ab(-1, 4)), "forearm.R": (88, 0, 0), "hand.R": (-10, 0, 30), "head": (18, 0, 6)}, (0, 0, 0)),
        (74, {**book, "head": (18, 0, -3), "chest": (4, 0, 0)}, (0, 0, 0)),
        (120, {**book, "head": (18, 0, -3), "chest": (4, 0, 0)}, (0, 0, 0)),
    ]
    new_action(c, "read", 120, True, k)


def clip_inspect(c: Ctx):
    k = [
        (1, {"spine": (12, 0, 0), "chest": (10, 0, 0), "head": (10, 0, 0), "upper_arm.R": (60, 0, ab(-1, 4)), "forearm.R": (110, 0, 0), "upper_arm.L": (10, 0, 0)}, (0, 0, 0)),
        (45, {"spine": (12, 0, 4), "chest": (10, 0, 6), "head": (10, 0, 12), "upper_arm.R": (60, 0, ab(-1, 4)), "forearm.R": (110, 0, 0), "upper_arm.L": (10, 0, 0)}, (0, 0, 0)),
        (90, {"spine": (12, 0, 0), "chest": (10, 0, 0), "head": (10, 0, 0), "upper_arm.R": (60, 0, ab(-1, 4)), "forearm.R": (110, 0, 0), "upper_arm.L": (10, 0, 0)}, (0, 0, 0)),
    ]
    new_action(c, "inspect", 90, True, k)


def clip_request_approval(c: Ctx):
    k = [
        (1, {}, (0, 0, 0)),
        (12, {"upper_arm.R": (20, 0, ab(-1, 140)), "forearm.R": (10, 0, 0), "head": (-6, 0, 10)}, (0, 0.01 * c.H, 0)),
        (40, {"upper_arm.R": (20, 0, ab(-1, 136)), "forearm.R": (14, 0, 0), "head": (-4, 0, 8)}, (0, 0, 0)),
        (60, {"upper_arm.R": (30, 0, ab(-1, 30)), "forearm.R": (60, 0, 0), "head": (0, 0, 6)}, (0, 0, 0)),
    ]
    new_action(c, "request_approval", 60, False, k)


def clip_failure(c: Ctx):
    slump = {"spine": (6, 0, 0), "chest": (8, 0, 0), "head": (14, 0, 0), **sym("upper_arm", lambda s: (-4, 0, ab(s, -6)))}
    k = [
        (1, {}, (0, 0, 0)),
        (12, slump, (0, -0.01 * c.H, 0)),
        (22, {**slump, "head": (14, 0, -14)}, (0, -0.01 * c.H, 0)),
        (32, {**slump, "head": (14, 0, 14)}, (0, -0.01 * c.H, 0)),
        (42, {**slump, "head": (14, 0, -10)}, (0, -0.01 * c.H, 0)),
        (60, slump, (0, -0.01 * c.H, 0)),
        (80, {}, (0, 0, 0)),
    ]
    new_action(c, "failure", 80, False, k)


def clip_celebrate(c: Ctx):
    H = c.H
    up = {**sym("upper_arm", lambda s: (10, 0, ab(s, 135))), **sym("forearm", lambda s: (10, 0, 0)), "head": (-10, 0, 0), "chest": (-6, 0, 0)}
    crouch = {"thigh.L": (30, 0, 0), "thigh.R": (30, 0, 0), "shin.L": (-50, 0, 0), "shin.R": (-50, 0, 0), "foot.L": (20, 0, 0), "foot.R": (20, 0, 0)}
    k = [
        (1, {}, (0, 0, 0)),
        (8, {**crouch, "spine": (10, 0, 0)}, (0, -0.06 * H, 0)),
        (16, up, (0, 0.12 * H, 0)),
        (22, up, (0, 0.13 * H, 0)),
        (30, {**up, **crouch}, (0, -0.04 * H, 0)),
        (38, up, (0, 0.0, 0)),
        (56, {}, (0, 0, 0)),
    ]
    new_action(c, "celebrate", 56, False, k)


def clip_surprised(c: Ctx):
    k = [
        (1, {}, (0, 0, 0)),
        (5, {"chest": (-10, 0, 0), "head": (-12, 0, 0), **sym("upper_arm", lambda s: (20, 0, ab(s, 40))), **sym("forearm", lambda s: (60, 0, 0))}, (0, 0.03 * c.H, -0.02 * c.H)),
        (20, {"chest": (-6, 0, 0), "head": (-8, 0, 0), **sym("upper_arm", lambda s: (16, 0, ab(s, 30))), **sym("forearm", lambda s: (50, 0, 0))}, (0, 0, -0.02 * c.H)),
        (36, {}, (0, 0, 0)),
    ]
    new_action(c, "surprised", 36, False, k)


def clip_sleep(c: Ctx):
    # dozing on her feet: used for offline / disconnected / paused (honest "not working")
    H = c.H
    doze = {"spine": (4, 0, 0), "chest": (4, 0, 0), "neck": (5, 0, 0), "head": (13, 0, 8),
            **sym("upper_arm", lambda s: (16, 0, ab(s, -8))), **sym("forearm", lambda s: (60, 0, 0))}
    k = [
        (1, doze, (0, -0.006 * H, 0)),
        (60, {**doze, "head": (16, 0, 10), "chest": (6, 0, 0)}, (0, -0.010 * H, 0)),
        (120, doze, (0, -0.006 * H, 0)),
    ]
    new_action(c, "sleep", 120, True, k)


def _sit_base(c: Ctx) -> tuple[dict, tuple]:
    legs = {"thigh.L": (88, 0, 4), "thigh.R": (88, 0, -4), "shin.L": (-88, 0, 0), "shin.R": (-88, 0, 0), "foot.L": (0, 0, 0), "foot.R": (0, 0, 0)}
    hands = {**sym("upper_arm", lambda s: (28, 0, ab(s, -6))), **sym("forearm", lambda s: (52, 0, 0))}
    return {**legs, **hands, "spine": (-2, 0, 0)}, (0, -c.thigh_len * 0.92, -c.thigh_len * 0.15)


def clip_sit(c: Ctx):
    base, root = _sit_base(c)
    k = [
        (1, {**base, "head": (4, 0, 0)}, root),
        (45, {**base, "head": (6, 0, 4), "chest": (2, 0, 0)}, root),
        (90, {**base, "head": (4, 0, 0)}, root),
    ]
    new_action(c, "sit", 90, True, k)


def clip_stand_up(c: Ctx):
    base, root = _sit_base(c)
    k = [
        (1, base, root),
        (10, {**base, "spine": (24, 0, 0), "chest": (10, 0, 0)}, (root[0], root[1] * 0.85, root[2])),
        (22, {"spine": (6, 0, 0)}, (0, 0, 0)),
        (28, {}, (0, 0, 0)),
    ]
    new_action(c, "stand_up", 28, False, k)


def clip_drink(c: Ctx):
    hold = {"upper_arm.R": (40, 0, ab(-1, -4)), "forearm.R": (80, 0, 0), "upper_arm.L": (22, 0, ab(1, -6)), "forearm.L": (60, 0, 0)}
    sip = {"upper_arm.R": (54, 0, ab(-1, 6)), "forearm.R": (128, 0, 0), "hand.R": (-20, 0, 0), "head": (-10, 0, 0)}
    k = [
        (1, hold, (0, 0, 0)),
        (30, hold, (0, 0, 0)),
        (42, {**hold, **sip}, (0, 0, 0)),
        (60, {**hold, **sip}, (0, 0, 0)),
        (74, hold, (0, 0, 0)),
        (90, hold, (0, 0, 0)),
    ]
    new_action(c, "drink", 90, True, k)


def clip_carry(c: Ctx):
    box = {**sym("upper_arm", lambda s: (52, 0, ab(s, -4))), **sym("forearm", lambda s: (58, 0, 0)), "chest": (-6, 0, 0), "spine": (-4, 0, 0)}
    k = [(1, box, (0, 0, 0)), (20, {**box, "head": (0, 0, 4)}, (0, 0.004 * c.H, 0)), (40, box, (0, 0, 0))]
    new_action(c, "carry", 40, True, k)


def clip_stretch(c: Ctx):
    up = {**sym("upper_arm", lambda s: (0, 0, ab(s, 150))), **sym("forearm", lambda s: (4, 0, 0)), "chest": (-10, 0, 0), "head": (-12, 0, 0)}
    k = [
        (1, {}, (0, 0, 0)),
        (20, up, (0, 0.02 * c.H, 0)),
        (40, {**up, "chest": (-10, 0, 10), "spine": (0, 0, 6)}, (0, 0.02 * c.H, 0)),
        (60, {**up, "chest": (-10, 0, -10), "spine": (0, 0, -6)}, (0, 0.02 * c.H, 0)),
        (80, {}, (0, 0, 0)),
    ]
    new_action(c, "stretch", 80, True, k)


def clip_dance(c: Ctx):
    H = c.H
    k = []
    for i in range(5):
        a = 1 if i % 2 == 0 else -1
        k.append((1 + i * 12, {
            "hips": (0, 0, 8 * a), "chest": (0, 0, -10 * a), "head": (0, 0, 8 * a),
            "upper_arm.L": (20, 0, ab(1, 60 if a > 0 else 20)), "upper_arm.R": (20, 0, ab(-1, 20 if a > 0 else 60)),
            "forearm.L": (60, 0, 0), "forearm.R": (60, 0, 0),
            "thigh.L": (10 if a > 0 else 0, 0, 0), "thigh.R": (0 if a > 0 else 10, 0, 0),
            "shin.L": (-16 if a > 0 else 0, 0, 0), "shin.R": (0 if a > 0 else -16, 0, 0),
        }, (0.015 * H * a, 0.01 * H, 0)))
    new_action(c, "dance", 49, True, k)


def clip_interact(c: Ctx):
    reach = {"upper_arm.R": (70, 0, ab(-1, 4)), "forearm.R": (20, 0, 0), "spine": (8, 0, 0), "head": (10, 0, 0)}
    k = [
        (1, {"head": (8, 0, 0)}, (0, 0, 0)),
        (18, reach, (0, 0, 0)),
        (30, {**reach, "hand.R": (20, 0, 0)}, (0, 0, 0)),
        (44, {"head": (8, 0, 0)}, (0, 0, 0)),
        (60, {"head": (8, 0, 0)}, (0, 0, 0)),
    ]
    new_action(c, "interact", 60, True, k)


ALL = [
    clip_idle, clip_idle_alt, clip_walk, clip_run, clip_think, clip_talk, clip_wave, clip_greet,
    clip_apologize, clip_attention, clip_work, clip_use_tools, clip_read, clip_inspect,
    clip_request_approval, clip_failure, clip_celebrate, clip_surprised, clip_sleep,
    clip_sit, clip_stand_up, clip_drink, clip_carry, clip_stretch, clip_dance, clip_interact,
]


def build_all(rig, height: float) -> dict:
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    ctx = Ctx(rig, height)
    for fn in ALL:
        fn(ctx)
    # rest the rig in the idle start pose so the T/A-pose never shows in the editor
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.scene.render.fps = FPS
    return {k: {"frames": v[0], "loop": v[1]} for k, v in CLIPS.items()}
