"""Universal chibi body: a quad cage with edge loops at every joint, then Catmull-Clark.

Proportions come from the approved reference sheet (about 2.5 heads, 1.25 m). The head is
its own surface (see face.py), rigid on the head bone; the neck ends inside it.
"""
from __future__ import annotations

import math

import bmesh
import bpy

from common import (ANKLE, ARM_ELBOW, ARM_WRIST, KNEE, SIDES, V, arm_frame, ellipsoid, join, link, material,
                    rigid, set_weights, smoothstep, subdivide, tube)

# Regions: painted (underlayer, stockings) or hidden under clothes by the skin shader.
REGIONS = ["neck", "torso", "pelvis", "thigh_top", "thigh", "shin", "foot", "upper_arm", "forearm", "hand", "toes"]
R = {n: i for i, n in enumerate(REGIONS)}

# Every section below is measured on the front and side contours of the reference sheet.
# z, half width, front depth, back depth, y centre
TORSO = [
    (0.448, 0.138, 0.086, 0.090, 0.000),
    (0.490, 0.135, 0.086, 0.089, 0.000),
    (0.535, 0.120, 0.086, 0.079, -0.004),
    (0.570, 0.102, 0.081, 0.064, -0.010),
    (0.607, 0.0835, 0.074, 0.053, -0.016),
    (0.648, 0.088, 0.076, 0.052, -0.016),
    (0.686, 0.093, 0.076, 0.053, -0.015),
    (0.728, 0.092, 0.063, 0.052, -0.010),
    (0.764, 0.070, 0.045, 0.042, -0.005),
    (0.778, 0.046, 0.037, 0.038, -0.002),
    (0.792, 0.034, 0.033, 0.034, 0.000),
    (0.830, 0.034, 0.033, 0.034, 0.004),
]
HOLE = 6  # arm opening: rows 6..8, columns 3..5
# z, x centre, half width, front, back, y centre
LEG = [
    (0.400, 0.0735, 0.0670, 0.080, 0.077, 0.000),
    (0.352, 0.0706, 0.0590, 0.0695, 0.070, -0.002),
    (0.300, 0.0690, 0.0495, 0.054, 0.054, 0.002),
    (0.266, 0.0692, 0.0465, 0.0495, 0.0495, 0.0065),
    (0.235, 0.0740, 0.0475, 0.048, 0.052, 0.018),
    (0.190, 0.0790, 0.0505, 0.048, 0.057, 0.029),
    (0.140, 0.0780, 0.0450, 0.043, 0.051, 0.031),
    (0.100, 0.0745, 0.0400, 0.0405, 0.044, 0.029),
    (0.072, 0.0715, 0.0385, 0.039, 0.041, 0.024),
]
FOOT_X = 0.0705
# tilt, y, z, half width, top radius, bottom radius
FOOT = [
    (24, 0.013, 0.035, 0.0395, 0.047, 0.057),
    (46, -0.004, 0.028, 0.0410, 0.036, 0.047),
    (66, -0.027, 0.021, 0.0430, 0.029, 0.027),
    (88, -0.056, 0.0150, 0.0440, 0.0160, 0.0160),
    (90, -0.074, 0.0125, 0.0390, 0.0115, 0.0125),
]
# distance along the arm, half height, half depth, drop of the centre line
ARM = [
    (0.030, 0.0405, 0.038, 0.000), (0.075, 0.0375, 0.036, 0.000), (0.112, 0.0340, 0.034, 0.001),
    (0.142, 0.0335, 0.033, 0.003), (0.172, 0.0320, 0.032, 0.005), (0.208, 0.0282, 0.029, 0.007),
    (0.236, 0.0250, 0.027, 0.008), (0.262, 0.0225, 0.0255, 0.009), (0.284, 0.0205, 0.029, 0.009),
    (0.306, 0.0190, 0.0335, 0.009), (0.326, 0.0165, 0.0325, 0.009),
]
ARM_DROP = 0.009


def _grow(n):
    # Catmull-Clark pulls a ring of n points inwards by this factor.
    return 3.0 / (2.0 + math.cos(math.tau / n))


def build_cage(arm_deg=None):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")

    def face(verts, region, uvs):
        f = bm.faces.new(verts)
        f.material_index = R[region]
        for lp, c in zip(f.loops, uvs):
            lp[uv].uv = c
        return f

    n, g = 16, _grow(16)
    rows = []
    for z, rx, fr, bk, cy in TORSO:
        row = []
        for k in range(n):
            a = math.tau * k / n
            c = math.cos(a)
            row.append(bm.verts.new((math.sin(a) * rx * g, cy - c * (fr if c > 0 else bk) * g, z)))
        rows.append(row)

    def torso_region(i):
        return "pelvis" if i < 3 else ("torso" if i < 8 else "neck")

    for i in range(len(rows) - 1):
        for k in range(n):
            if i in (HOLE, HOLE + 1) and k in (3, 4, 11, 12):
                continue
            q = (k + 1) % n
            face((rows[i][k], rows[i][q], rows[i + 1][q], rows[i + 1][k]), torso_region(i),
                 [((k + a) / n * 0.5, 0.5 + (i + b) / (len(rows) - 1) * 0.5) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))])

    # arms
    ga = _grow(8)
    for tag, s in SIDES:
        o, d, u = arm_frame(s, arm_deg)
        kc, kf, kb = (4, 3, 5) if s == 1 else (12, 13, 11)
        top, mid, low = rows[HOLE + 2], rows[HOLE + 1], rows[HOLE]
        prev = [top[kc], top[kf], mid[kf], low[kf], low[kc], low[kb], mid[kb], top[kb]]
        u0 = 0.5 if s == 1 else 0.75
        for i, (dist, ru, rf, drop) in enumerate(ARM):
            ring = []
            for j in range(8):
                a = math.tau * j / 8
                ring.append(bm.verts.new(o + d * dist - u * drop + (u * math.cos(a) * ru + V((0, -1, 0)) * math.sin(a) * rf) * ga))
            reg = "upper_arm" if dist <= 0.142 else ("forearm" if dist <= ARM_WRIST else "hand")
            for j in range(8):
                q = (j + 1) % 8
                face((prev[j], prev[q], ring[q], ring[j]), reg,
                     [(u0 + (j + a) / 8 * 0.25, 1.0 - (i + b) / len(ARM) * 0.5) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))])
            prev = ring
        face(prev, "hand", [(u0 + 0.01 * math.cos(j), 0.505 + 0.004 * math.sin(j)) for j in range(8)])

    # legs: each takes half of the lowest torso ring plus the shared crotch line
    gl = _grow(12)
    cr = [bm.verts.new((0, y, 0.428)) for y in (-0.050, 0.002, 0.054)]
    PH = [120, 90, 60, 30, 0, -30, -60, -90, -120, -150, 180, 150]
    for tag, s in SIDES:
        base = rows[0]
        prev = [base[(s * k) % n] for k in range(9)] + [cr[2], cr[1], cr[0]]
        u0 = 0.0 if s == 1 else 0.25
        rings = []
        for z, cx, rx, fr, bk, cy in LEG:
            rings.append([V((s * (cx + math.cos(math.radians(p)) * rx * gl),
                             cy - math.sin(math.radians(p)) * (fr if p > 0 and p < 180 else bk) * gl, z)) for p in PH])
        for tilt, y, z, hw, rt, rb in FOOT:
            t = math.radians(tilt)
            f = V((0, -math.cos(t), math.sin(t)))
            rings.append([V((s * (FOOT_X + math.cos(math.radians(p)) * hw * gl), y, z))
                          + f * (math.sin(math.radians(p)) * (rt if p > 0 and p < 180 else rb) * gl) for p in PH])
        total = len(rings)
        for i, pts in enumerate(rings):
            ring = [bm.verts.new(p) for p in pts]
            reg = "thigh_top" if i < 2 else "thigh" if i < 4 else "shin" if i < 8 else "foot"
            for j in range(12):
                q = (j + 1) % 12
                face((prev[j], prev[q], ring[q], ring[j]), reg,
                     [(u0 + (j + a) / 12 * 0.25, 0.5 - (i + b) / total * 0.48) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))])
            prev = ring
        face(prev, "foot", [(u0 + 0.01 * math.cos(j), 0.01 + 0.005 * math.sin(j)) for j in range(12)])

    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Body")
    bm.to_mesh(me)
    bm.free()
    ob = link(bpy.data.objects.new("Body", me))
    for r in REGIONS:
        me.materials.append(material("region_" + r))
    return ob


def digits(arm_deg=None):
    """Fingers and toes: small capsules that sink into the palm and the foot."""
    out = []
    for tag, s in SIDES:
        o, d, u = arm_frame(s, arm_deg)
        o = o - u * ARM_DROP
        f = V((0, -1, 0))
        # plump fingers held together, the middle ones longest
        for i, (y, ln, r) in enumerate(((0.0245, 0.028, 0.0108), (0.0085, 0.037, 0.0112), (-0.0080, 0.035, 0.0110), (-0.0235, 0.022, 0.0100))):
            a = o + d * 0.306 + f * y * 0.92
            b = o + d * (0.324 + ln) + f * y * 0.98 - u * 0.004
            pts = [a, a.lerp(b, 0.40), a.lerp(b, 0.72), a.lerp(b, 0.92), b]
            out.append((tube(f"fing{tag}{i}", pts, [r, r * 1.02, r * 0.95, r * 0.70, r * 0.28], 10), "hand"))
        a = o + d * 0.272 + f * 0.018 - u * 0.003
        b = a + d * 0.034 + f * 0.034 - u * 0.004
        out.append((tube(f"thumb{tag}", [a, a.lerp(b, 0.45), a.lerp(b, 0.75), a.lerp(b, 0.93), b],
                         [0.0135, 0.0128, 0.0115, 0.0082, 0.0035], 10), "hand"))
        for i, (x, y, r) in enumerate(((-0.0265, -0.0705, 0.0155), (-0.0065, -0.0735, 0.0118), (0.0090, -0.0715, 0.0110),
                                       (0.0225, -0.0670, 0.0102), (0.0340, -0.0600, 0.0094))):
            out.append((ellipsoid(f"toe{tag}{i}", (s * (FOOT_X + x), y, r * 0.92), (r, r * 1.20, r * 0.92), None, 12, 8), "toes"))
    for ob, reg in out:
        ob.data.uv_layers.new(name="UVMap")
        for r in REGIONS:
            ob.data.materials.append(material("region_" + r))
        for p in ob.data.polygons:
            p.material_index = R[reg]
    return [o for o, _ in out]


def skin_weights(co, arm_deg=None):
    """Analytic weights: the joints are known, so every blend is a smooth band around one.
    Garments sample these through BodyWeights and therefore bend with the skin."""
    x, y, z = co
    tag, s = ("L", 1) if x >= 0 else ("R", -1)
    w = {}
    # legs
    leg = 1.0 - smoothstep(0.385, 0.485, z + 0.10 * max(0.0, y - 0.03))
    if leg > 0:
        knee = smoothstep(KNEE.z - 0.034, KNEE.z + 0.034, z)
        ankle = smoothstep(ANKLE.z - 0.012, ANKLE.z + 0.026, z) if y > -0.03 else 0.0
        toes = 1.0 - smoothstep(-0.062, -0.036, y) if z < 0.07 else 0.0
        parts = {"thigh": knee, "shin": (1 - knee) * ankle, "foot": (1 - knee) * (1 - ankle) * (1 - toes),
                 "toes": (1 - knee) * (1 - ankle) * toes}
        inner = smoothstep(-0.018, 0.018, abs(x)) if z > 0.40 else 1.0
        for part, k in parts.items():
            w[f"{part}.{tag}"] = leg * k * inner
            if inner < 1:
                w[f"{part}.{'R' if tag == 'L' else 'L'}"] = leg * k * (1 - inner)
    # torso
    body = 1.0 - leg
    sp = smoothstep(0.505, 0.585, z)
    ch = smoothstep(0.595, 0.675, z)
    nk = smoothstep(0.745, 0.785, z) * (1.0 - smoothstep(0.04, 0.07, abs(x)))
    hd = smoothstep(0.775, 0.812, z) * nk
    torso = {"hips": 1 - sp, "spine": sp * (1 - ch), "chest": ch * (1 - nk), "neck": nk - hd, "head": hd}
    # arms
    o, d, u = arm_frame(s, arm_deg)
    q = V(co) - o
    along, up = q.dot(d), q.dot(u)
    arm = smoothstep(-0.022, 0.052, along)
    arm *= smoothstep(-0.080, -0.036, up)  # the ribs and hips below the armpit stay with the torso
    clav = smoothstep(-0.055, 0.0, along) * smoothstep(-0.03, 0.02, up) * (1 - arm) * (1 - nk) * 0.7 if z > 0.68 else 0.0
    for b, k in torso.items():
        w[b] = body * k * (1 - arm) * (1 - clav)
    if clav > 0:
        w[f"shoulder.{tag}"] = clav
    if arm > 0:
        el = smoothstep(ARM_ELBOW - 0.026, ARM_ELBOW + 0.026, along)
        wr = smoothstep(ARM_WRIST - 0.014, ARM_WRIST + 0.016, along)
        w[f"upper_arm.{tag}"] = arm * (1 - el)
        w[f"forearm.{tag}"] = arm * el * (1 - wr)
        w[f"hand.{tag}"] = arm * el * wr
    return w


def body_mesh(rig, arm_deg=None, levels=2):
    ob = subdivide(build_cage(arm_deg), levels)
    for v in ob.data.vertices:
        v.co.z = max(v.co.z, 0.0)
    set_weights(ob, lambda co: skin_weights(co, arm_deg))
    parts = digits(arm_deg)
    for p in parts:
        bone = ("toes." if p.name.startswith("toe") else "hand.") + ("L" if p.data.vertices[0].co.x > 0 else "R")
        rigid(p, bone)
    return join([ob] + parts, "Body")


def finish_body(ob):
    """Region index -> UV2.x, then one material."""
    me = ob.data
    lay = me.uv_layers.new(name="Region")
    for p in me.polygons:
        for li in p.loop_indices:
            lay.data[li].uv = ((p.material_index + 0.5) / 16.0, 0.0)
    me.uv_layers.active_index = 0
    me.materials.clear()
    me.materials.append(material("Skin", "ffe3d6"))
    for p in me.polygons:
        p.material_index = 0
    return ob
