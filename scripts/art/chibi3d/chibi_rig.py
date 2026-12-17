"""AI MANSION chibi pipeline — Blender stage (normalize, rig, skin, animate, export).

Run with Blender 4.2+/5.x:
  blender -b --factory-startup -P chibi_rig.py -- --in textured.glb --out final.glb \
      --height 1.25 [--front -Y] [--target-tris 24000] [--report report.json]

What it does, in order:
 1. Imports the textured GLB from Modly (Hunyuan shape + Trellis2 texture), joins all
    meshes, applies transforms, turns the character to face -Y (Blender front, which is
    +Z in glTF and "south" in the Godot world), scales it to --height metres and puts the
    origin between the feet.
 2. Optionally decimates to --target-tris (UVs and texture survive a collapse decimate).
 3. Measures landmarks from the mesh itself (neck, shoulders, hands, hips, feet) and
    builds the shared AI MANSION chibi skeleton (same bone names and axes for every
    character, so every animation clip is reusable).
 4. Skins it with a deterministic envelope/band weighting tuned for chibi bodies (big
    head rigid on the head bone, long hair and skirts kept off the arms), then smooths.
 5. Generates the shared animation library (chibi_anim_library.py) as actions.
 6. Exports one GLB with mesh, skin, embedded texture and every action.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).parent))
import chibi_anim_library as animlib  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--in", dest="src", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--height", type=float, default=1.25)
ap.add_argument("--front", default="-Y", help="axis the imported model faces: -Y, +Y, +X, -X or auto")
ap.add_argument("--target-tris", type=int, default=24000)
ap.add_argument("--report", default="")
ap.add_argument("--blend", default="", help="optional .blend to save for manual fixes")
ap.add_argument("--no-anim", action="store_true")
ap.add_argument("--weights", default="heat", choices=["heat", "envelope"])
ap.add_argument("--neck-z", type=float, default=0.0, help="override chin height ratio")
ap.add_argument("--shoulder-x", type=float, default=0.0, help="override shoulder half-width ratio")
ap.add_argument("--no-cloth-guard", action="store_true",
                help="keep heat weights on long clothes/hair below the hands and on the body side of the arms")
args = ap.parse_args(argv)

report: dict = {"source": args.src, "height_m": args.height}

# ---------------------------------------------------------------- 1. import
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=args.src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in list(bpy.context.scene.objects):
    if o.type not in {"MESH"}:
        # keep only meshes (Modly exports have no rig); empties are parents we apply away
        pass
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
# clear parents keeping transforms, then join
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Body"
for o in list(bpy.context.scene.objects):
    if o is not body:
        bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = body.data
me.name = "BodyMesh"


def world_verts():
    return [v.co.copy() for v in me.vertices]


def bbox(vs):
    mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return mn, mx


# Up axis: glTF import already converts Y-up to Blender Z-up. Make sure Z is the tallest.
mn, mx = bbox(world_verts())
ext = mx - mn
if ext.z < max(ext.x, ext.y) * 0.9:
    # lying model: rotate the tallest axis onto Z
    if ext.y >= ext.x:
        me.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    else:
        me.transform(Matrix.Rotation(math.radians(-90), 4, "Y"))
    mn, mx = bbox(world_verts())


def detect_front() -> str:
    """The face is the most protruding part of the head along the facing axis.

    Compare how far head vertices reach on +Y/-Y/+X/-X relative to the head centre; the
    nose/face side of a chibi head is flatter than the hair-covered back, but the arms in
    A-pose make the X extent wide, so we only decide between -Y and +Y and use the
    colour heuristic below (the face is the largest skin-coloured area) when available.
    """
    vs = world_verts()
    mn_, mx_ = bbox(vs)
    h = mx_.z - mn_.z
    head = [v for v in vs if v.z > mn_.z + 0.62 * h]
    if not head:
        return "-Y"
    # skin-colour vote using the vertex colours of the baked texture, if the image exists
    img = None
    for mat in me.materials:
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image is not None:
                    img = n.image
                    break
    if img is not None and me.uv_layers:
        w, hgt = img.size
        px = list(img.pixels)
        uv = me.uv_layers.active.data
        score = {"-Y": 0.0, "+Y": 0.0}
        for poly in me.polygons:
            c = poly.center
            if c.z < mn_.z + 0.62 * h or c.z > mn_.z + 0.85 * h:
                continue
            l0 = poly.loop_indices[0]
            u, v = uv[l0].uv
            x = min(w - 1, max(0, int(u * w)))
            y = min(hgt - 1, max(0, int(v * hgt)))
            i = (y * w + x) * 4
            r, g, b = px[i], px[i + 1], px[i + 2]
            skin = r > 0.75 and g > 0.6 and b > 0.5 and r >= g >= b - 0.05 and (r - b) > 0.05
            if skin:
                score["-Y" if poly.normal.y < 0 else "+Y"] += poly.area
        report["front_skin_score"] = score
        return "-Y" if score["-Y"] >= score["+Y"] else "+Y"
    return "-Y"


front = args.front if args.front != "auto" else detect_front()
report["front_detected"] = front
rot = {"-Y": 0, "+Y": 180, "+X": 90, "-X": -90}[front]
if rot:
    me.transform(Matrix.Rotation(math.radians(rot), 4, "Z"))

# scale and ground
mn, mx = bbox(world_verts())
scale = args.height / (mx.z - mn.z)
me.transform(Matrix.Scale(scale, 4))
mn, mx = bbox(world_verts())
feet = [v for v in world_verts() if v.z < mn.z + 0.08 * (mx.z - mn.z)]
fc = sum(feet, Vector()) / max(1, len(feet))
me.transform(Matrix.Translation(Vector((-fc.x, -fc.y, -mn.z))))
me.update()
H = args.height

# ---------------------------------------------------------------- 2. decimate
bpy.context.view_layer.objects.active = body
tri_count = sum(len(p.vertices) - 2 for p in me.polygons)
report["tris_in"] = tri_count
if args.target_tris and tri_count > args.target_tris * 1.1:
    mod = body.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = args.target_tris / tri_count
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
# merge doubles created by the generator seams, keep UV seams
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
bm.to_mesh(me)
bm.free()
me.update()
report["tris_out"] = sum(len(p.vertices) - 2 for p in me.polygons)
for p in me.polygons:
    p.use_smooth = True

# ---------------------------------------------------------------- 3. landmarks
V = world_verts()
mn, mx = bbox(V)


def band(z0, z1):
    return [v for v in V if z0 * H <= v.z <= z1 * H]


def x_extent(vs, side):
    xs = [v.x for v in vs if (v.x > 0) == (side > 0)]
    return max(xs, key=abs) if xs else 0.0

# Head: the widest part of the top 45 % is the head; the neck is the narrowest slice
# between 45 % and 70 % of the height (chibi head ~ 40 % of the body).
def width_at(z, dz=0.012):
    vs = [v for v in V if abs(v.z - z * H) < dz * H and abs(v.x) < 0.5 * H]
    if not vs:
        return 0.0, 0.0
    # torso width: ignore arms by keeping the central cluster around x=0
    xs = sorted(v.x for v in vs)
    # walk outwards from the centre while points stay contiguous (gap < 2 cm)
    centre = min(xs, key=abs)
    i = xs.index(centre)
    lo = hi = i
    while lo > 0 and xs[lo] - xs[lo - 1] < 0.02 * H:
        lo -= 1
    while hi < len(xs) - 1 and xs[hi + 1] - xs[hi] < 0.02 * H:
        hi += 1
    return xs[lo], xs[hi]

# Chin/neck: in the front silhouette of the centre column the chin is a notch: the face
# sticks forward above it and the chest below it. Long hair hangs at the sides and back,
# so the front-most profile (min Y, character faces -Y) of |x| < 6 % H is not affected.
def front_y(z, dz=0.008):
    ys = [v.y for v in V if abs(v.z - z * H) < dz * H and abs(v.x) < 0.06 * H]
    return min(ys) if ys else None

profile = []
for i in range(48, 72):
    z = i / 100.0
    fy = front_y(z)
    if fy is not None:
        profile.append((z, fy))
report["front_profile"] = [(z, round(y, 3)) for z, y in profile]
if args.neck_z > 0:
    neck_z = args.neck_z
elif profile:
    # most recessed point (largest Y) between the chest and the face
    neck_z = max(profile, key=lambda s: s[1])[0]
else:
    neck_z = 0.60
neck_z = min(max(neck_z, 0.52), 0.66)
report["neck_z_ratio"] = neck_z

# Shoulders: a bit below the chin. Torso width measured only in the front half of the
# body (hair that hangs at the sides sits behind the shoulders).
shoulder_z = neck_z - 0.045
tors_front = [v for v in V if abs(v.z - (shoulder_z - 0.03) * H) < 0.012 * H and v.y < 0.0 and abs(v.x) < 0.3 * H]
if tors_front:
    xs = sorted(v.x for v in tors_front)
    centre = min(xs, key=abs)
    i0 = xs.index(centre)
    lo = hi = i0
    while lo > 0 and xs[lo] - xs[lo - 1] < 0.015 * H:
        lo -= 1
    while hi < len(xs) - 1 and xs[hi + 1] - xs[hi] < 0.015 * H:
        hi += 1
    torso_l, torso_r = xs[lo], xs[hi]
else:
    torso_l, torso_r = width_at(shoulder_z - 0.03)
sh_x = max(abs(torso_l), abs(torso_r)) * 0.80
# A-pose chibi: the shoulder sits at ~40 % of the hand's distance from the centre line.
# Clamp the measured torso width into that range (hair and frills make it unreliable).
_hand_x = 0.5 * (abs(max(v.x for v in band(0.15, neck_z - 0.04))) + abs(min(v.x for v in band(0.15, neck_z - 0.04))))
sh_x = min(max(sh_x, 0.34 * _hand_x), 0.46 * _hand_x)
if args.shoulder_x > 0:
    sh_x = args.shoulder_x * H
report["shoulder_x_ratio"] = round(sh_x / H, 3)
arm_band = band(shoulder_z - 0.40, shoulder_z + 0.02)
hand_r = max(arm_band, key=lambda v: v.x) if arm_band else Vector((0.3 * H, 0, 0.3 * H))
hand_l = min(arm_band, key=lambda v: v.x) if arm_band else Vector((-0.3 * H, 0, 0.3 * H))
# the hand tip is the outermost point; the wrist sits ~ 0.06 H inwards along the arm
report["hand_tip_r"] = tuple(round(c, 3) for c in hand_r)

# Feet: lowest band split by side.
low = band(0.0, 0.06)
foot_r = [v for v in low if v.x > 0]
foot_l = [v for v in low if v.x <= 0]
fr = sum(foot_r, Vector()) / max(1, len(foot_r)) if foot_r else Vector((0.06 * H, 0, 0))
fl = sum(foot_l, Vector()) / max(1, len(foot_l)) if foot_l else Vector((-0.06 * H, 0, 0))
hip_z = 0.30 if neck_z < 0.62 else 0.34
leg_x = max(0.035 * H, (abs(fr.x) + abs(fl.x)) / 2)

# depth centre of the torso (to place the spine inside the body, not in front)
tors = band(hip_z, neck_z)
tors_c = [v for v in tors if abs(v.x) < 0.08 * H]
spine_y = (sum(v.y for v in tors_c) / len(tors_c)) if tors_c else 0.0
head_vs = band(neck_z + 0.02, 1.0)
head_c = sum(head_vs, Vector()) / max(1, len(head_vs))

L = {
    "hips": Vector((0, spine_y, hip_z * H)),
    "spine": Vector((0, spine_y, (hip_z + 0.07) * H)),
    "chest": Vector((0, spine_y, (hip_z + (neck_z - hip_z) * 0.55) * H)),
    "neck": Vector((0, spine_y, (neck_z - 0.025) * H)),
    "head": Vector((0, head_c.y * 0.5 + spine_y * 0.5, (neck_z + 0.01) * H)),
    "head_tip": Vector((0, head_c.y * 0.5 + spine_y * 0.5, H)),
}


def arm_chain(side: int, hand_tip: Vector):
    sh = Vector((side * sh_x, spine_y, shoulder_z * H))
    clav = Vector((side * sh_x * 0.25, spine_y, shoulder_z * H + 0.01 * H))
    tip = Vector((hand_tip.x, spine_y * 0.5 + hand_tip.y * 0.5, hand_tip.z))
    d = tip - sh
    wrist = sh + d * 0.80
    elbow = sh + d * 0.45
    return clav, sh, elbow, wrist, tip


def leg_chain(side: int, foot: Vector):
    hip = Vector((side * leg_x, spine_y, (hip_z - 0.02) * H))
    ankle = Vector((side * abs(foot.x), foot.y * 0.3 + spine_y * 0.7, 0.045 * H))
    knee = hip.lerp(ankle, 0.5) + Vector((0, -0.01 * H, 0))
    toe = Vector((ankle.x, ankle.y - 0.08 * H, 0.012 * H))
    return hip, knee, ankle, toe


# ---------------------------------------------------------------- 3b. armature
arm_data = bpy.data.armatures.new("ChibiRig")
rig = bpy.data.objects.new("ChibiRig", arm_data)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_data.edit_bones
FWD = Vector((0, -1, 0))


def bone(name, head, tail, parent=None, deform=True, roll_up=FWD):
    b = eb.new(name)
    b.head = head
    b.tail = tail
    b.align_roll(roll_up)
    if parent:
        b.parent = eb[parent]
        b.use_connect = False
    b.use_deform = deform
    return b

bone("root", Vector((0, 0, 0)), Vector((0, 0, 0.12 * H)), deform=False)
bone("hips", L["hips"], L["spine"], "root")
bone("spine", L["spine"], L["chest"], "hips")
bone("chest", L["chest"], L["neck"], "spine")
bone("neck", L["neck"], L["head"], "chest")
bone("head", L["head"], L["head_tip"], "neck")
# The character faces -Y, so its LEFT side is +X and its RIGHT side is -X.
for side, tag, tip in ((1, "L", hand_r), (-1, "R", hand_l)):
    clav, sh, el, wr, tp = arm_chain(side, tip)
    bone(f"shoulder.{tag}", clav, sh, "chest")
    bone(f"upper_arm.{tag}", sh, el, f"shoulder.{tag}")
    bone(f"forearm.{tag}", el, wr, f"upper_arm.{tag}")
    bone(f"hand.{tag}", wr, tp, f"forearm.{tag}")
for side, tag, ft in ((1, "L", fr), (-1, "R", fl)):
    hp, kn, an, toe = leg_chain(side, ft)
    bone(f"thigh.{tag}", hp, kn, "hips")
    bone(f"shin.{tag}", kn, an, f"thigh.{tag}")
    bone(f"foot.{tag}", an, toe, f"shin.{tag}")
rest = {b.name: (b.head.copy(), b.tail.copy()) for b in eb}
bpy.ops.object.mode_set(mode="OBJECT")
report["bones"] = len(arm_data.bones)

# ---------------------------------------------------------------- 4. skin weights
def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length, t


def seg_dist_depth(p, a, b, k):
    """Distance to a segment with the depth axis (Y) stretched by k: hair hanging behind
    or beside an arm is far in depth even when it is close in the frontal plane."""
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    q = a + ab * t
    d = p - q
    return math.sqrt(d.x * d.x + d.z * d.z + (k * d.y) ** 2), t


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)

groups = {n: body.vertex_groups.new(name=n) for n in rest if arm_data.bones[n].use_deform}
neck_top = (neck_z + 0.01) * H
chest_z = rest["chest"][0].z
spine_z = rest["spine"][0].z
hip_top = rest["hips"][0].z
arm_r = 0.065 * H
leg_r = 0.075 * H
for v in me.vertices:
    p = v.co
    w: dict[str, float] = {}
    # torso/head bands along Z
    if p.z >= neck_top + 0.02 * H:
        torso = {"head": 1.0}
    elif p.z >= neck_top - 0.02 * H:
        t = smoothstep(neck_top - 0.02 * H, neck_top + 0.02 * H, p.z)
        torso = {"head": t, "neck": 1 - t}
    elif p.z >= chest_z:
        t = smoothstep(chest_z, chest_z + 0.04 * H, p.z)
        torso = {"chest": 1.0} if p.z < rest["neck"][0].z - 0.01 * H else {"chest": 1 - t * 0.3, "neck": t * 0.3}
    elif p.z >= spine_z:
        t = smoothstep(spine_z, chest_z, p.z)
        torso = {"spine": 1 - t * 0.5, "chest": t * 0.5} if t < 1 else {"chest": 1.0}
    elif p.z >= hip_top:
        t = smoothstep(hip_top, spine_z, p.z)
        torso = {"hips": 1 - t, "spine": t}
    else:
        torso = {"hips": 1.0}
    # arms: only points close to the arm chain (keeps long hair and skirts off the arms)
    limb_total = 0.0
    limb: dict[str, float] = {}
    if p.z < neck_top:
        for tag in ("R", "L"):
            sh_h, _ = rest[f"upper_arm.{tag}"]
            best = None
            for part in ("upper_arm", "forearm", "hand"):
                a, b = rest[f"{part}.{tag}"]
                d, t = seg_dist_depth(p, a, b, 2.2)
                r = arm_r * (1.25 if part == "hand" else 1.0)
                if best is None or d / r < best[0]:
                    best = (d / r, part, t)
            if best and best[0] < 1.0:
                strength = 1.0 - smoothstep(0.65, 1.0, best[0])
                # fade in from the shoulder so the torso near the armpit keeps chest weight
                sx = abs(p.x) - abs(sh_h.x) * 0.55
                strength *= smoothstep(-0.01 * H, 0.03 * H, sx)
                if strength > 0:
                    part, t = best[1], best[2]
                    if part == "upper_arm" and t < 0.15:
                        limb[f"shoulder.{tag}"] = strength * (0.15 - t) / 0.15 * 0.5
                        limb[f"upper_arm.{tag}"] = strength - limb[f"shoulder.{tag}"]
                    elif part == "forearm" and t < 0.2:
                        k = t / 0.2
                        limb[f"forearm.{tag}"] = strength * (0.5 + 0.5 * k)
                        limb[f"upper_arm.{tag}"] = strength * (0.5 - 0.5 * k)
                    elif part == "hand" and t < 0.2:
                        k = t / 0.2
                        limb[f"hand.{tag}"] = strength * (0.5 + 0.5 * k)
                        limb[f"forearm.{tag}"] = strength * (0.5 - 0.5 * k)
                    else:
                        limb[f"{part}.{tag}"] = strength
    # legs: below the hips, split by side, skirts follow partially
    if p.z < hip_top + 0.02 * H:
        for tag, sgn in (("L", 1), ("R", -1)):
            a, _ = rest[f"thigh.{tag}"]
            best = None
            for part in ("thigh", "shin", "foot"):
                a2, b2 = rest[f"{part}.{tag}"]
                d, t = seg_dist(p, a2, b2)
                if best is None or d < best[0]:
                    best = (d, part, t)
            d, part, t = best
            side_w = smoothstep(-0.02 * H, 0.02 * H, sgn * p.x)
            near = 1.0 - smoothstep(leg_r * 0.8, leg_r * 2.2, d)
            strength = side_w * max(near, 0.35 if p.z < hip_top - 0.04 * H else 0.0)
            # blend into hips at the top of the thigh
            strength *= smoothstep(hip_top + 0.02 * H, hip_top - 0.06 * H, p.z)
            if strength > 0:
                if part == "shin" and t < 0.25:
                    k = t / 0.25
                    limb[f"shin.{tag}"] = limb.get(f"shin.{tag}", 0) + strength * (0.5 + 0.5 * k)
                    limb[f"thigh.{tag}"] = limb.get(f"thigh.{tag}", 0) + strength * (0.5 - 0.5 * k)
                elif part == "foot" and t < 0.2:
                    limb[f"foot.{tag}"] = limb.get(f"foot.{tag}", 0) + strength * 0.6
                    limb[f"shin.{tag}"] = limb.get(f"shin.{tag}", 0) + strength * 0.4
                else:
                    limb[f"{part}.{tag}"] = limb.get(f"{part}.{tag}", 0) + strength
    limb_total = min(1.0, sum(limb.values()))
    if limb_total > 0:
        s = sum(limb.values())
        for k in limb:
            limb[k] *= limb_total / s
    for k, val in torso.items():
        w[k] = w.get(k, 0) + val * (1 - limb_total)
    for k, val in limb.items():
        w[k] = w.get(k, 0) + val
    tot = sum(w.values()) or 1.0
    for k, val in w.items():
        if val / tot > 0.001:
            groups[k].add([v.index], val / tot, "REPLACE")

# smooth weights a little (not on the head: it stays rigid)
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
for name in groups:
    if name == "head":
        continue
    body.vertex_groups.active_index = groups[name].index
    bpy.ops.object.vertex_group_smooth(group_select_mode="ACTIVE", factor=0.5, repeat=2, expand=0.0)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
bpy.ops.object.mode_set(mode="OBJECT")

def heat_skin() -> bool:
    """Bone-heat weights from Blender, then chibi-specific fixes. Returns False on failure
    (the envelope weights computed above are restored in that case)."""
    backup = [(vg.name, [(v.index, g.weight) for v in me.vertices for g in v.groups if g.group == vg.index]) for vg in body.vertex_groups]

    def restore():
        if body.parent is not None:
            body.parent = None
        for m in list(body.modifiers):
            if m.type == "ARMATURE":
                body.modifiers.remove(m)
        for vg in list(body.vertex_groups):
            body.vertex_groups.remove(vg)
        for name, items in backup:
            g = body.vertex_groups.new(name=name)
            for idx, w in items:
                g.add([idx], w, "REPLACE")

    for vg in list(body.vertex_groups):
        body.vertex_groups.remove(vg)
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    try:
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    except RuntimeError as exc:  # heat solver failure
        report["heat_error"] = str(exc)
        restore()
        return False
    names = {vg.index: vg.name for vg in body.vertex_groups}
    if not names:
        restore()
        return False
    weights = []
    unweighted = 0
    for v in me.vertices:
        d = {names[g.group]: g.weight for g in v.groups if g.weight > 1e-4 and g.group in names}
        if not d:
            unweighted += 1
        weights.append(d)
    report["heat_unweighted_verts"] = unweighted
    if unweighted > len(me.vertices) * 0.2:
        restore()
        return False
    arm_bones = {f"{p}.{t}" for p in ("shoulder", "upper_arm", "forearm", "hand") for t in ("L", "R")}
    # per-arm radius profile measured on confidently-arm vertices
    prof: dict[str, list[list[float]]] = {t: [[] for _ in range(10)] for t in ("L", "R")}
    info = []
    for v, d in zip(me.vertices, weights):
        p = v.co
        best = None
        for t in ("L", "R"):
            aw = sum(w for b, w in d.items() if b in arm_bones and b.endswith(t))
            if aw <= 0:
                continue
            a, _ = rest[f"upper_arm.{t}"]
            _, b = rest[f"hand.{t}"]
            dist, tt = seg_dist(p, a, b)
            best = (t, aw, dist, tt)
            if aw > 0.95:
                prof[t][min(9, int(tt * 10))].append(dist)
        info.append(best)
    radius = {}
    for t, bins in prof.items():
        r = []
        for b in bins:
            b.sort()
            r.append(b[int(len(b) * 0.85)] if len(b) >= 8 else None)
        known = [x for x in r if x is not None] or [0.06 * H]
        med = sorted(known)[len(known) // 2]
        radius[t] = [x if x is not None else med for x in r]
    report["arm_radius_profile"] = {t: [round(x, 3) for x in r] for t, r in radius.items()}
    culled = 0
    for v, d, inf in zip(me.vertices, weights, info):
        p = v.co
        # rigid head (and the hair attached to it) above the chin
        if p.z >= neck_top + 0.02 * H:
            d.clear()
            d["head"] = 1.0
            continue
        if p.z >= neck_top - 0.02 * H:
            t = smoothstep(neck_top - 0.02 * H, neck_top + 0.02 * H, p.z)
            rest_w = {k: w for k, w in d.items() if k not in ("head",)}
            s = sum(rest_w.values()) or 1.0
            d.clear()
            d["head"] = t
            for k, w in rest_w.items():
                d[k] = (1 - t) * w / s
            continue
        if inf is not None:
            t_side, aw, dist, tt = inf
            r_here = radius[t_side][min(9, int(tt * 10))]
            lim = r_here * 1.35 + 0.012 * H
            far = dist > lim
            if not far and not args.no_cloth_guard:
                # cloth guard: skirts, coats and long hair hang beside the arms in the rest
                # pose and bone heat lets them follow the arm when it rises. Nothing below
                # the hand tip belongs to the arm, and on the body side of the arm only the
                # sleeve core (half the measured radius) does.
                a_, _ = rest[f"upper_arm.{t_side}"]
                _, b_ = rest[f"hand.{t_side}"]
                below_hand = p.z < b_.z - 0.015 * H
                axis_x = a_.x + (b_.x - a_.x) * tt
                medial = abs(p.x) < abs(axis_x) - 0.5 * r_here and tt < 0.85
                far = below_hand or (medial and dist > 0.5 * r_here)
            if far:
                moved = 0.0
                for b in list(d):
                    if b in arm_bones:
                        moved += d.pop(b)
                d["chest"] = d.get("chest", 0.0) + moved
                culled += 1
    report["arm_culled_verts"] = culled
    for vg in list(body.vertex_groups):
        body.vertex_groups.remove(vg)
    gs = {n: body.vertex_groups.new(name=n) for n in rest if arm_data.bones[n].use_deform}
    for v, d in zip(me.vertices, weights):
        tot = sum(d.values())
        if tot <= 0:
            d = {"chest": 1.0}
            tot = 1.0
        for k, w in d.items():
            if w / tot > 0.002:
                gs[k].add([v.index], w / tot, "REPLACE")
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    for name, g in gs.items():
        if name == "head":
            continue
        body.vertex_groups.active_index = g.index
        bpy.ops.object.vertex_group_smooth(group_select_mode="ACTIVE", factor=0.5, repeat=1, expand=0.0)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return True


report["skinning"] = "envelope"
if args.weights == "heat":
    if heat_skin():
        report["skinning"] = "heat+chibi_fixes"
    else:
        report["skinning"] = "envelope (heat failed)"
if body.parent is None:
    body.parent = rig
if not any(m.type == "ARMATURE" for m in body.modifiers):
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = rig

# ---------------------------------------------------------------- 4b. material look
for mat in me.materials:
    if not mat or not mat.use_nodes:
        continue
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            n.inputs["Metallic"].default_value = 0.0
            n.inputs["Roughness"].default_value = 0.78
            if "Specular IOR Level" in n.inputs:
                n.inputs["Specular IOR Level"].default_value = 0.25
            # drop generator metallic/roughness maps: they make AI textures look plastic
            for inp_name in ("Metallic", "Roughness"):
                for link in list(n.inputs[inp_name].links):
                    mat.node_tree.links.remove(link)
report["materials"] = [m.name for m in me.materials if m]

# ---------------------------------------------------------------- 5. animations
if not args.no_anim:
    clips = animlib.build_all(rig, H)
    report["clips"] = clips

# ---------------------------------------------------------------- 6. export
out = Path(args.out)
out.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = rig
if args.blend:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend)
export_kwargs = dict(
    filepath=str(out),
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_force_sampling=True,
    export_frame_step=1,
    export_skins=True,
    export_all_influences=False,
    export_def_bones=True,
    export_image_format="AUTO",
)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
bpy.ops.export_scene.gltf(**{k: v for k, v in export_kwargs.items() if k in props})
report["out"] = str(out)
report["out_bytes"] = out.stat().st_size
print("REPORT", json.dumps(report))
if args.report:
    Path(args.report).write_text(json.dumps(report, indent=2), encoding="utf-8")
