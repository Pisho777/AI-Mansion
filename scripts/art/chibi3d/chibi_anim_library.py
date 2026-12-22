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
from mathutils import Euler, Quaternion, Vector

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
        self.rest_rot = {b.name: b.matrix_local.to_quaternion() for b in bones}
        # Sagittal rest geometry of each leg (angles from straight down, + = forward).
        self.leg = {}
        for tag, _side in SIDES:
            t, s, f = (bones[f"{n}.{tag}"] for n in ("thigh", "shin", "foot"))
            foot_vec = f.tail_local - f.head_local
            self.leg[tag] = {
                "hip_z": t.head_local.z, "hip_f": -t.head_local.y,
                "a_thigh": _sag(t), "a_shin": _sag(s), "ankle_z": s.tail_local.z,
                "l1": _sag_len(t), "l2": _sag_len(s),
                "toe_len": math.hypot(foot_vec.y, foot_vec.z),
                "a_foot": math.degrees(math.atan2(foot_vec.z, -foot_vec.y)),
            }


def _sag(bone) -> float:
    d = bone.tail_local - bone.head_local
    return math.degrees(math.atan2(-d.y, -d.z))


def _sag_len(bone) -> float:
    d = bone.tail_local - bone.head_local
    return math.hypot(d.y, d.z)


def ab(side: int, deg: float) -> float:
    """Arm abduction in local Z for a side (+1 left, -1 right): positive raises."""
    return deg if side == 1 else -deg


def pose(ctx: Ctx, extra: dict) -> dict:
    """Merge a pose on top of the relaxed base (arm deltas compose with the base)."""
    out = {k: v for k, v in ctx.base.items()}
    for k, v in extra.items():
        if k in out and k.startswith(("upper_arm", "forearm")) and not isinstance(v, Quaternion):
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
    last: dict[str, Quaternion] = {}
    for frame, p, root in keys:
        full = pose(ctx, p)
        for bn in all_bones:
            pb = pbones[bn]
            pb.rotation_mode = "QUATERNION"
            v = full.get(bn, (0.0, 0.0, 0.0))
            q = v.copy() if isinstance(v, Quaternion) else _q(v)
            if bn in last:
                q.make_compatible(last[bn])  # never take the long way round
            last[bn] = q
            pb.rotation_quaternion = q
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


# ---- locomotion (ANIM-LOCO): feet are planned first, the legs follow by two-bone IK
#
# Phase convention (the game plays footsteps on it): the left foot lands at 0.22 of the
# cycle and the right one at 0.72. While a foot is on the ground its toe moves backwards
# at a constant speed, so at GROUND_SPEED the feet do not slide.

LAND = {"L": 0.22, "R": 0.72}
GROUND_SPEED: dict[str, float] = {}  # clip -> m/s at playback speed 1
REACH_MISS: dict[str, float] = {}  # clip -> worst distance (m) a planted foot could not reach


def _smooth(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def leg_ik(c: Ctx, tag: str, ankle_f: float, ankle_z: float, foot_pitch: float, root_up: float) -> dict:
    """Leg rotations that put the ankle at (forward, height) with the sole pitched by
    `foot_pitch` degrees (+ = toe up). The pelvis must not be pitched."""
    g = c.leg[tag]
    df = ankle_f - g["hip_f"]
    dz = (g["hip_z"] + root_up) - ankle_z
    l1, l2 = g["l1"], g["l2"]
    d = max(abs(l1 - l2) * 1.05, min(math.hypot(df, dz), (l1 + l2) * 0.998))
    line = math.degrees(math.atan2(df, dz))
    k1 = math.degrees(math.acos(max(-1.0, min(1.0, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))))
    k2 = math.degrees(math.acos(max(-1.0, min(1.0, (l2 * l2 + d * d - l1 * l1) / (2 * l2 * d)))))
    thigh = line + k1 - g["a_thigh"]
    shin = (line - k2) - g["a_shin"] - thigh
    out = {f"thigh.{tag}": (thigh, 0, 0), f"shin.{tag}": (shin, 0, 0),
           f"foot.{tag}": (foot_pitch - thigh - shin, 0, 0)}
    if f"toes.{tag}" in c.rig.data.bones:
        # modular skeleton (ai-mansion-chibi 1.1): the toes stay flat while the heel rises
        out[f"toes.{tag}"] = (min(45.0, max(0.0, -foot_pitch)), 0, 0)
    return out


def foot_path(c: Ctx, tag: str, ph: float, stride: float, duty: float, lift: float,
              strike: float, push: float, lead: float = 0.5) -> tuple[float, float, float]:
    """Ankle (forward, height) and sole pitch at cycle phase `ph`. `lead` is the share of
    the stride that lies in front of the hip."""
    g = c.leg[tag]
    t = (ph - LAND[tag]) % 1.0
    toe = g["toe_len"]
    a0 = g["a_foot"]
    flat_toe_f = toe * math.cos(math.radians(a0))

    def on_ground(u):
        base = g["hip_f"] + stride * (lead - u)
        if u < 0.18:
            return base, g["ankle_z"], strike * (1 - u / 0.18)
        if u < 0.55:
            return base, g["ankle_z"], 0.0
        # roll over the toe: it stays put while the heel rises
        p = -push * _smooth((u - 0.55) / 0.45)
        r = math.radians(a0 + p)
        toe_z = g["ankle_z"] + toe * math.sin(math.radians(a0))
        return base + flat_toe_f - toe * math.cos(r), toe_z - toe * math.sin(r), p

    if t < duty:
        return on_ground(t / duty)
    u = (t - duty) / (1 - duty)
    f0, z0, p0 = on_ground(1.0)
    f1, z1, p1 = on_ground(0.0)
    e = _smooth(u)
    z = z0 + (z1 - z0) * e + lift * math.sin(math.pi * min(1.0, u * 1.08)) if u < 0.93 else z1 + (z0 - z1) * (1 - e)
    pitch = p0 + (p1 - p0) * _smooth(u * 1.15)
    return f0 + (f1 - f0) * e, z, pitch


def _gait(c: Ctx, name: str, frames: int, stride: float, duty: float, lift: float, strike: float,
          push: float, body, lead: float = 0.5):
    k = []
    miss = 0.0
    n = frames
    steps = n // 2
    for i in range(steps + 1):
        ph = i / steps
        pose_, root = body(ph)
        for tag, _s in SIDES:
            f, z, p = foot_path(c, tag, ph, stride, duty, lift, strike, push, lead)
            g = c.leg[tag]
            if (ph - LAND[tag]) % 1.0 < duty:
                d = math.hypot(f - g["hip_f"], g["hip_z"] + root[1] - z)
                miss = max(miss, d - (g["l1"] + g["l2"]) * 0.998)
            pose_.update(leg_ik(c, tag, f, z, p, root[1]))
        k.append((1 + i * 2, pose_, root))
    GROUND_SPEED[name] = stride / (duty * n / FPS)
    REACH_MISS[name] = miss
    new_action(c, name, 1 + steps * 2, True, k)


def clip_walk(c: Ctx):
    H = c.H

    def body(ph):
        # w = +1 when the left leg is furthest forward (left foot landing)
        w = math.cos((ph - LAND["L"]) * 2 * math.pi)
        lag = math.cos((ph - LAND["L"] - 0.06) * 2 * math.pi)
        side = math.sin((ph - LAND["L"]) * 2 * math.pi)  # +1 = weight on the left foot
        bob = math.cos((ph - LAND["L"]) * 4 * math.pi)   # lowest at each landing
        return {
            "hips": (0, -5 * w, 3.0 * side),
            "spine": (3, 4 * w, -2.0 * side),
            "chest": (1 + 1.0 * bob, 7 * lag, -2.5 * side),
            "neck": (0, -3 * w, 0),
            "head": (-2 - 1.5 * bob, -3 * w, 2.5 * side),
            "upper_arm.L": (-4 - 28 * lag, 0, ab(1, 5)),
            "upper_arm.R": (-4 + 28 * lag, 0, ab(-1, 5)),
            "forearm.L": (16 - 12 * lag, 0, 0),
            "forearm.R": (16 + 12 * lag, 0, 0),
            "hand.L": (-6 * w, 0, 0), "hand.R": (6 * w, 0, 0),
        }, (0.010 * H * side, -0.026 * H - 0.013 * H * bob, 0)

    _gait(c, "walk", 20, 0.36 * H, 0.54, 0.070 * H, 18, 48, body, 0.47)


def clip_slow_walk(c: Ctx):
    # careful pace: long contact with the ground, small arms, the weight settles on each foot
    H = c.H

    def body(ph):
        w = math.cos((ph - LAND["L"]) * 2 * math.pi)
        lag = math.cos((ph - LAND["L"] - 0.08) * 2 * math.pi)
        side = math.sin((ph - LAND["L"]) * 2 * math.pi)
        bob = math.cos((ph - LAND["L"]) * 4 * math.pi)
        return {
            "hips": (0, -3 * w, 3.5 * side),
            "spine": (1, 2.5 * w, -2.5 * side),
            "chest": (0.6 * bob, 4 * lag, -2.0 * side),
            "neck": (0, -1.5 * w, 0),
            "head": (1 - 1.0 * bob, -2 * w, 2.0 * side),
            "upper_arm.L": (-2 - 13 * lag, 0, ab(1, 3)),
            "upper_arm.R": (-2 + 13 * lag, 0, ab(-1, 3)),
            "forearm.L": (10 - 5 * lag, 0, 0),
            "forearm.R": (10 + 5 * lag, 0, 0),
        }, (0.013 * H * side, -0.027 * H - 0.008 * H * bob, 0)

    _gait(c, "slow_walk", 32, 0.29 * H, 0.64, 0.042 * H, 10, 34, body, 0.47)


def clip_run(c: Ctx):
    H = c.H

    def body(ph):
        w = math.cos((ph - LAND["L"]) * 2 * math.pi)
        lag = math.cos((ph - LAND["L"] - 0.05) * 2 * math.pi)
        side = math.sin((ph - LAND["L"]) * 2 * math.pi)
        # highest in the middle of each flight (just before a landing)
        air = math.cos((ph - LAND["L"] + 0.09) * 4 * math.pi)
        return {
            "hips": (0, -8 * w, 2.5 * side),
            "spine": (11, 6 * w, -1.5 * side),
            "chest": (6 - 2 * air, 11 * lag, -2.0 * side),
            "neck": (-3, -4 * w, 0),
            "head": (-10 + 2 * air, -5 * w, 2.0 * side),
            "upper_arm.L": (-8 - 48 * lag, 0, ab(1, 12)),
            "upper_arm.R": (-8 + 48 * lag, 0, ab(-1, 12)),
            "forearm.L": (74 - 14 * lag, 0, 0),
            "forearm.R": (74 + 14 * lag, 0, 0),
        }, (0.006 * H * side, -0.022 * H + 0.028 * H * air, 0)

    _gait(c, "run", 16, 0.34 * H, 0.25, 0.150 * H, 8, 56, body, 0.40)


# ---- jump: the game moves the body, the clips only shape it
def _legs(thigh, shin, foot, spread=0.0):
    return {**{f"thigh.{t}": (thigh, 0, ab(s, spread)) for t, s in SIDES},
            **{f"shin.{t}": (shin, 0, 0) for t, _ in SIDES},
            **{f"foot.{t}": (foot, 0, 0) for t, _ in SIDES}}


def _arms(x, out, elbow):
    return {**sym("upper_arm", lambda s: (x, 0, ab(s, out))), **sym("forearm", lambda s: (elbow, 0, 0))}


def clip_jump(c: Ctx):
    # push off, stretch, then tuck the knees on the way up and hold
    H = c.H
    tuck = {**_arms(18, 78, 24), "thigh.L": (52, 0, 0), "shin.L": (-78, 0, 0), "foot.L": (-12, 0, 0),
            "thigh.R": (20, 0, 0), "shin.R": (-62, 0, 0), "foot.R": (-22, 0, 0),
            "spine": (6, 0, 0), "chest": (-4, 0, 0), "head": (-6, 0, 0)}
    k = [
        (1, {**_legs(34, -62, 26), **_arms(-34, 14, 12), "spine": (16, 0, 0), "head": (-10, 0, 0)}, (0, -0.045 * H, 0)),
        (4, {**_legs(-8, -6, -42), **_arms(34, 96, 8), "spine": (-2, 0, 0), "chest": (-8, 0, 0), "head": (-12, 0, 0)}, (0, 0.02 * H, 0)),
        (10, tuck, (0, 0, 0)),
        (24, {**tuck, **_arms(14, 86, 20)}, (0, 0, 0)),
    ]
    new_action(c, "jump", 24, False, k)


def clip_fall(c: Ctx):
    k = []
    for i in range(5):
        s = math.sin(i / 4 * 2 * math.pi)
        k.append((1 + i * 5, {
            "upper_arm.L": (10 + 10 * s, 0, ab(1, 88 + 8 * s)), "upper_arm.R": (10 - 10 * s, 0, ab(-1, 88 - 8 * s)),
            "forearm.L": (20, 0, 0), "forearm.R": (20, 0, 0),
            "thigh.L": (24 + 4 * s, 0, 0), "shin.L": (-34, 0, 0), "foot.L": (-6, 0, 0),
            "thigh.R": (4 - 4 * s, 0, 0), "shin.R": (-26, 0, 0), "foot.R": (-14, 0, 0),
            "spine": (4, 0, 0), "head": (8, 0, 0),
        }, (0, 0, 0)))
    new_action(c, "fall", 21, True, k)


def _squat(c: Ctx, down: float) -> dict:
    """Both feet flat on the ground with the pelvis lowered by `down` metres."""
    out = {}
    for tag, _s in SIDES:
        out.update(leg_ik(c, tag, c.leg[tag]["hip_f"], c.leg[tag]["ankle_z"], 0.0, -down))
    return out


def clip_land(c: Ctx):
    H = c.H
    k = [
        (1, {**_squat(c, 0.01 * H), **_arms(10, 70, 18), "spine": (4, 0, 0)}, (0, -0.01 * H, 0)),
        (4, {**_squat(c, 0.075 * H), **_arms(-18, 40, 14), "spine": (22, 0, 0), "chest": (8, 0, 0), "head": (-8, 0, 0)}, (0, -0.075 * H, 0)),
        (9, {**_squat(c, 0.04 * H), **_arms(-6, 18, 14), "spine": (10, 0, 0), "head": (-4, 0, 0)}, (0, -0.04 * H, 0)),
        (15, {**_squat(c, 0.0), "spine": (1, 0, 0)}, (0, 0.004 * H, 0)),
        (18, {}, (0, 0, 0)),
    ]
    new_action(c, "land", 18, False, k)


# ---- water. The game keeps the body origin at a fixed depth under the surface:
# SWIM_DEPTH * H for "swim" (back at the surface), TREAD_DEPTH * H for "swim_idle"
# (water at the shoulders); see godot/assets/characters3d/catalog.json.
def arm_aim(c: Ctx, tag: str, fwd: float, up: float, out: float) -> Quaternion:
    """Upper-arm rotation that points the arm at a direction given in the chest's rest
    frame (forward, up, outward)."""
    side = 1 if tag == "L" else -1
    b = c.rig.data.bones[f"upper_arm.{tag}"]
    d = Vector((side * out, -fwd, up)).normalized()
    rest = (b.tail_local - b.head_local).normalized()
    r = c.rest_rot[f"upper_arm.{tag}"]
    return r.inverted() @ rest.rotation_difference(d) @ r


def clip_swim(c: Ctx):
    # front crawl: the pelvis pitches the whole body flat, arms windmill, legs flutter
    H = c.H
    n = 40
    k = []
    for i in range(21):
        ph = i / 20
        p = {}
        for tag, s in SIDES:
            t = (ph + (0.0 if s == 1 else 0.5)) % 1.0
            # slow glide in front, faster recovery over the water
            th = 2 * math.pi * t + 0.45 * math.sin(2 * math.pi * t)
            # th 0 = reaching ahead (body up), pi/2 = pulling under the chest, pi = at the hip
            fwd, up = math.sin(th), math.cos(th)
            p[f"upper_arm.{tag}"] = arm_aim(c, tag, fwd, up, 0.30 + 0.22 * max(0.0, -fwd))
            p[f"forearm.{tag}"] = (10 + 26 * max(0.0, fwd), 0, 0)
            kick = math.sin(2 * math.pi * (3 * ph + (0.0 if s == 1 else 0.5)))
            p[f"thigh.{tag}"] = (2 + 13 * kick, 0, 0)
            p[f"shin.{tag}"] = (-14 - 10 * math.sin(2 * math.pi * (3 * ph + (0.0 if s == 1 else 0.5)) - 1.2), 0, 0)
            p[f"foot.{tag}"] = (-48 + 8 * kick, 0, 0)
        roll = math.cos(2 * math.pi * ph)
        p.update({
            "hips": (74, 0, 0), "spine": (-3, 5 * roll, 0), "chest": (-5, 8 * roll, 0),
            "neck": (-22, -4 * roll, 0), "head": (-38, -7 * roll, 0),
        })
        k.append((1 + i * 2, p, (0, 0.006 * H * math.sin(4 * math.pi * ph), -0.26 * H)))
    new_action(c, "swim", n + 1, True, k)


def clip_swim_idle(c: Ctx):
    # treading water: arms scull at the surface, legs pedal slowly
    H = c.H
    k = []
    for i in range(17):
        ph = i / 16
        a = 2 * math.pi * ph
        p = {"spine": (5, 0, 2 * math.sin(a)), "chest": (2, 3 * math.sin(a), 0),
             "head": (-6 + 2 * math.sin(2 * a), 0, -2 * math.sin(a))}
        for tag, s in SIDES:
            sweep = math.sin(2 * a)
            p[f"upper_arm.{tag}"] = arm_aim(c, tag, 0.62 + 0.30 * sweep, -0.30 + 0.10 * math.cos(2 * a), 0.85 - 0.25 * sweep)
            p[f"forearm.{tag}"] = (24 + 10 * sweep, 0, 0)
            t = a + (0.0 if s == 1 else math.pi)
            p[f"thigh.{tag}"] = (26 + 22 * math.sin(t), 0, ab(s, 5))
            p[f"shin.{tag}"] = (-44 - 24 * math.cos(t), 0, 0)
            p[f"foot.{tag}"] = (-24, 0, 0)
        k.append((1 + i * 4, p, (0, 0.012 * H * math.sin(2 * a), 0)))
    new_action(c, "swim_idle", 65, True, k)


def clip_climb_out(c: Ctx):
    # hands on the rim, push up, one knee over, stand
    H = c.H
    k = [
        (1, {**_arms(96, 4, 24), **_legs(10, -24, -30), "spine": (8, 0, 0), "head": (-14, 0, 0)}, (0, 0, 0)),
        (9, {**_arms(22, 10, 8), **_legs(6, -18, -34), "spine": (20, 0, 0), "head": (-18, 0, 0)}, (0, 0, 0)),
        (15, {**_arms(20, 14, 18), "thigh.L": (92, 0, 0), "shin.L": (-104, 0, 0), "foot.L": (8, 0, 0),
              "thigh.R": (0, 0, 0), "shin.R": (-34, 0, 0), "foot.R": (-30, 0, 0), "spine": (28, 0, 0), "head": (-16, 0, 0)}, (0, 0, 0)),
        (21, {**_arms(-4, 14, 16), **_squat(c, 0.05 * H), "spine": (16, 0, 0), "head": (-6, 0, 0)}, (0, -0.05 * H, 0)),
        (28, {}, (0, 0, 0)),
    ]
    new_action(c, "climb_out", 28, False, k)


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


def clip_type(c: Ctx):
    # fast typing: bursts of taps, a short pause to read the screen, then it goes on
    base = {**sym("upper_arm", lambda s: (32, 0, ab(s, -8))), **sym("forearm", lambda s: (66, 0, 0)), "chest": (7, 0, 0)}
    k = []
    for i, (l, r) in enumerate(((9, -6), (-5, 8), (7, -8), (-8, 6), (8, 7), (-6, -7), (9, -5), (-7, 8))):
        k.append((1 + i * 5, {**base, "hand.L": (-9 + l, 0, 0), "hand.R": (-9 + r, 0, 0), "forearm.L": (66 + l * 0.35, 0, l * 0.3),
                              "forearm.R": (66 + r * 0.35, 0, r * 0.3), "head": (14 + (1 if i % 2 else 0), 0, 1.5 * (i % 3 - 1))}, (0, 0, 0)))
    k.append((46, {**base, "hand.L": (-12, 0, 0), "hand.R": (-12, 0, 0), "head": (5, 0, 0), "chest": (4, 0, 0)}, (0, 0, 0)))
    k.append((60, {**base, "hand.L": (-12, 0, 0), "hand.R": (-12, 0, 0), "head": (5, 0, 4), "chest": (4, 0, 0)}, (0, 0, 0)))
    k.append((66, k[0][1], (0, 0, 0)))
    new_action(c, "type", 66, True, k)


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
    clip_idle, clip_idle_alt, clip_walk, clip_slow_walk, clip_run, clip_think, clip_talk, clip_wave, clip_greet,
    clip_apologize, clip_attention, clip_work, clip_type, clip_use_tools, clip_read, clip_inspect,
    clip_request_approval, clip_failure, clip_celebrate, clip_surprised, clip_sleep,
    clip_sit, clip_stand_up, clip_drink, clip_carry, clip_stretch, clip_dance, clip_interact,
    clip_jump, clip_fall, clip_land, clip_swim, clip_swim_idle, clip_climb_out,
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
    return {k: {"frames": v[0], "loop": v[1], **({"ground_speed": round(GROUND_SPEED[k], 3), "reach_miss_m": round(REACH_MISS[k], 4)} if k in GROUND_SPEED else {})}
            for k, v in CLIPS.items()}
