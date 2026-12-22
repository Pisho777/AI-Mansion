"""Menswear, on the same body and with the same rules as wardrobe.py. Anybody may wear it."""
from __future__ import annotations

import math

from mathutils.bvhtree import BVHTree

from common import SIDES, V, arm_frame, catmull, ellipsoid, join, rigid, set_weights, tube
from fit import DEG, ball, bow, finish, hang, made, out, ss, strap, tucked
from wardrobe import (A, CHEST, DARK, FWD, METAL, P, S, WHITE, _ankles, _lapels, _leg_ring, _legs, _over, _shoe, _shoe_weights, _tie, _v_neck,
                      above, below, bonded, both, front_y)


def _shoulders(c, k=0.006):
    """Padding of a jacket: squares the shoulder a little."""
    return k * math.exp(-((abs(c.x) - 0.095) / 0.030) ** 2) * ss(0.735, 0.765, c.z)


def _cuffs(f, d0, d1, off, mat):
    return [f.sleeve(s, [(d0, -0.002), (d0 + 0.002, off), (d1 - 0.002, off), (d1, 0.001)], mat) for _t, s in SIDES]


def _bow_tie(f, mat, extra=0.018):
    return bonded(bow((0, front_y(f, 0, 0.748, extra), 0.750), 0.027, mat, 0.0), "chest")


# ================================================================== mansion
def butler(f):
    """Tailcoat over a waistcoat, wing collar and bow tie. The gloves are painted on the hands."""
    shirt = f.shell(["torso"], 0.0045, [above(0.600)], S)
    vest = _v_neck(f, ["torso", "pelvis"], lambda c: 0.0085 + 0.006 * ss(0.655, 0.612, c.z), [above(0.556)], 0.676, A, 0.046)

    def off(c):
        return 0.0145 + 0.003 * ss(0.12, 0.2, abs(c.x)) + _shoulders(c) + 0.005 * ss(0.655, 0.612, c.z)
    coat = _v_neck(f, ["torso", "pelvis", "upper_arm", "forearm"], off, both(0.326) + [above(0.578)], 0.520, P, 0.062)
    parts = [shirt, vest, coat]
    for a0, a1 in ((92, 178.5), (181.5, 268)):  # the tails
        parts.append(f.skirt(0.592, 0.235, [(0, 0.000), (0.3, 0.010), (1, 0.040)], P, off=0.0175, rows=15, n=48, arc=(a0, a1), weights=hang(0.592, 0.235)))
    parts += _lapels(f, [coat, vest], low=0.612, w=0.030)
    parts.append(f.collar(S, flap=0.024, point=0.010, off=0.0080, gap=8))
    parts.append(_bow_tie(f, P))
    parts += [f.button(0, z, [vest], METAL, 0.0048) for z in (0.658, 0.634, 0.610, 0.586)]
    parts += [f.button(s * x, z, [coat], METAL, 0.0062) for s in (1, -1) for x, z in ((0.060, 0.640), (0.056, 0.612))]
    chain = catmull([V((0.002, front_y(f, 0, 0.634, 0.020), 0.634)), V((0.018, front_y(f, 0.018, 0.612, 0.022), 0.612)), V((0.036, front_y(f, 0.036, 0.622, 0.022), 0.622))], 12)
    parts.append(f.weigh(made(tube("chain", chain, [0.0018] * 12, 6), METAL), CHEST | {"hips"}))
    parts += _cuffs(f, 0.244, 0.262, 0.0085, S)
    return finish(parts, "Butler")


def waistcoat(f):
    """Shirt with full sleeves, tailored waistcoat, tie and watch chain."""
    shirt = f.shell(["torso", "upper_arm", "forearm"], lambda c: 0.0055 + 0.006 * ss(0.10, 0.18, abs(c.x)), both(0.322) + [above(0.600)], S)
    vest = _v_neck(f, ["torso", "pelvis"], lambda c: 0.0125 + 0.0070 * ss(0.655, 0.612, c.z), [above(0.548)], 0.672, P, 0.048)
    parts = [shirt, vest]
    for s in (1, -1):
        # the two points of the front hem, and a welt pocket
        parts.append(f.patch([(s * 0.002, 0.572), (s * 0.010, 0.550), (s * 0.026, 0.522)], [(s * 0.076, 0.572), (s * 0.062, 0.550), (s * 0.034, 0.522)], P, on=[vest], lift=0.001, thick=0.004, rows=9, cols=6))
        parts.append(f.patch([(s * 0.036, 0.618), (s * 0.036, 0.610)], [(s * 0.068, 0.624), (s * 0.068, 0.616)], P, on=[vest], lift=0.002, thick=0.003, rows=3, cols=6))
        parts.append(f.patch([(s * 0.048, 0.770), (s * 0.034, 0.728), (s * 0.001, 0.672)], [(s * 0.062, 0.766), (s * 0.050, 0.724), (s * 0.014, 0.664)], P, on=[vest, shirt], lift=0.002, thick=0.003, rows=12, cols=5))
    parts += _tie(f, [shirt], A, 0.640)
    parts.append(f.collar(S, flap=0.030, point=0.016, off=0.0090, gap=7))
    parts += [f.button(0, z, [vest], METAL, 0.0050) for z in (0.654, 0.630, 0.606, 0.582)]
    chain = catmull([V((0.002, front_y(f, 0, 0.630, 0.024), 0.630)), V((0.024, front_y(f, 0.024, 0.600, 0.027), 0.600)), V((0.052, front_y(f, 0.052, 0.618, 0.024), 0.618))], 14)
    parts.append(f.weigh(made(tube("chain", chain, [0.0019] * 14, 6), METAL), CHEST | {"hips"}))
    parts += _cuffs(f, 0.240, 0.264, 0.0125, S)
    return finish(parts, "Waistcoat")


def overcoat(f):
    """The Master's long coat, worn open: wide lapels, lined edge, half belt behind."""
    def off(c):
        return 0.0225 + 0.004 * ss(0.13, 0.2, abs(c.x)) + _shoulders(c, 0.005) + 0.005 * ss(0.64, 0.57, c.z)
    b = _v_neck(f, ["torso", "pelvis", "upper_arm", "forearm"], off, both(0.328) + [above(0.560)], -1.50, P, 0.050, 0.80)
    parts = [b]
    arc = (27, 333)
    parts.append(f.skirt(0.580, 0.175, [(0, 0.000), (0.35, 0.018), (1, 0.062)], P, off=0.0275, rows=17, n=120, arc=arc, pleat=(6, 0.004), weights=hang(0.580, 0.175)))
    parts.append(f.frill(0.985, 0.010, A, waves=0, amp=0, flare=0.002, extra=0.0015, n=120, arc=arc))
    pt = f.skirt_point
    for s, a in ((1, arc[0]), (-1, arc[1])):  # lined edge from the hem to the lapel
        low = [pt(a * DEG, k, 0.001) for k in (1.0, 0.8, 0.6, 0.4, 0.2)]
        up = [V((s * (0.052 + 0.010 * q), front_y(f, 0.055, z, 0.029), z)) for q, z in ((0.5, 0.575), (0.0, 0.620), (-0.3, 0.665))]
        line = catmull(low + up, 44)
        parts.append(set_weights(strap("edge", line, 0.0050, 0.0040, A, lambda i, line=line: out(line[i]), 8), lambda c: f.skirt_weights(c) if c.z < 0.57 else f.bw.at(c, CHEST | {"hips"})))
        parts.append(f.patch([(s * 0.050, 0.776), (s * 0.044, 0.726), (s * 0.044, 0.632)], [(s * 0.076, 0.770), (s * 0.096, 0.728), (s * 0.056, 0.628)], P, on=[b], lift=0.004, thick=0.0045, rows=14, cols=7))
        parts.append(f.patch([(s * 0.050, 0.780), (s * 0.048, 0.744)], [(s * 0.080, 0.774), (s * 0.096, 0.738)], P, on=[b], lift=0.009, thick=0.004, rows=7, cols=6))
        parts += [f.button(s * 0.080, z, [b], METAL, 0.0070) for z in (0.655, 0.615)]
        parts.append(f.patch([(s * 0.074, 0.506), (s * 0.076, 0.492)], [(s * 0.124, 0.500), (s * 0.126, 0.486)], P, on=[parts[1]], lift=0.003, thick=0.004, rows=4, cols=7, weights=f.skirt_weights))
        # turned back cuff with its line and button
        parts.append(f.sleeve(s, [(0.200, 0.010), (0.202, 0.0330), (0.246, 0.0345), (0.248, 0.008)], P))
        parts.append(f.sleeve(s, [(0.199, 0.012), (0.200, 0.0345), (0.206, 0.0345), (0.207, 0.012)], A))
    nape = catmull([V((-0.066, -0.020, 0.786)), V((-0.056, 0.036, 0.798)), V((0, 0.070, 0.794)), V((0.056, 0.036, 0.798)), V((0.066, -0.020, 0.786))], 24)
    parts.append(f.weigh(strap("nape", nape, 0.022, 0.007, P, lambda i: (out(nape[i]) + V((0, 0, 0.35))).normalized(), 12), CHEST))
    belt = [p for p in f.ring(0.592, 0.0345, 96)][33:64]
    parts.append(f.weigh(strap("belt", belt, 0.013, 0.004, P, lambda i: out(belt[i]), 8), {"hips", "spine"}))
    parts += [f.weigh(made(ellipsoid("btn", belt[i] + out(belt[i]) * 0.005, (0.0065, 0.0045, 0.0065), None, 12, 8), METAL), {"hips", "spine"}) for i in (3, 27)]
    return f.lap(finish(parts, "Overcoat"), 0.036)


# ================================================================== office
def suit(f):
    """Double breasted jacket with square shoulders."""
    shirt = f.shell(["torso"], 0.0045, [above(0.60)], S)

    def off(c):
        return 0.0120 + 0.003 * ss(0.12, 0.2, abs(c.x)) + _shoulders(c, 0.008) + 0.0075 * ss(0.655, 0.612, c.z)
    jac = _v_neck(f, ["torso", "pelvis", "upper_arm", "forearm"], off, both(0.326) + [above(0.545)], 0.662, P, 0.056)
    parts = [shirt, jac]
    parts.append(f.skirt(0.560, 0.468, [(0, 0.001), (1, 0.004)], off=0.0195, rows=7, arc=(3, 357), weights=hang(0.560, 0.380, 0.7, 0.2)))
    # the left side crosses over the right one
    parts.append(f.patch([(-0.022, 0.664), (-0.034, 0.620), (-0.034, 0.552)], [(0.012, 0.664), (0.020, 0.620), (0.020, 0.552)], P, on=[jac], lift=0.001, thick=0.003, rows=12, cols=6))
    parts += _lapels(f, [jac, shirt], low=0.664, w=0.046)
    parts.append(f.collar(S, flap=0.026, point=0.016, off=0.0075, gap=7))
    parts += _tie(f, [shirt], A, 0.646)
    parts += [f.button(x, z, [jac, parts[3]], METAL, 0.0066) for x in (-0.026, 0.034) for z in (0.632, 0.594)]
    parts.append(f.patch([(0.050, 0.700), (0.056, 0.690)], [(0.076, 0.704), (0.076, 0.692)], S, on=[jac], lift=0.003, rows=3, cols=6))
    for s in (1, -1):
        parts.append(f.patch([(s * 0.056, 0.560), (s * 0.058, 0.546)], [(s * 0.100, 0.556), (s * 0.102, 0.542)], P, on=[jac], lift=0.006, rows=4, cols=7))
    parts += _cuffs(f, 0.244, 0.263, 0.0085, S)
    return finish(parts, "Suit")


def dress_shirt(f):
    """Shirt with an open collar and rolled sleeves, tucked in."""
    b = f.shell(["torso", "upper_arm", "forearm", "pelvis"], lambda c: 0.0080 + 0.006 * ss(0.10, 0.16, abs(c.x)) + 0.002 * ss(0.62, 0.70, c.z), both(0.222) + [above(0.560)], P, 10)
    parts = [b, f.patch([(-0.008, 0.742), (-0.008, 0.566)], [(0.008, 0.742), (0.008, 0.566)], P, on=[b], lift=0.0008, thick=0.0022, rows=18, cols=3)]
    parts += [f.button(0, z, [parts[1]], S, 0.0046) for z in (0.722, 0.690, 0.658, 0.626, 0.594)]
    parts.append(f.patch([(0.034, 0.700), (0.036, 0.658), (0.050, 0.648)], [(0.072, 0.700), (0.070, 0.658), (0.056, 0.648)], P, on=[b], lift=0.001, thick=0.0025, rows=7, cols=6))
    parts.append(f.collar(P, flap=0.036, point=0.018, off=0.0095, gap=16))
    for s in (1, -1):
        parts.append(f.sleeve(s, [(0.126, 0.003), (0.128, 0.0175), (0.139, 0.0185), (0.152, 0.0175), (0.154, 0.003)], P))
        parts.append(f.sleeve(s, [(0.121, 0.006), (0.122, 0.0165), (0.130, 0.0165), (0.131, 0.006)], S))
    return finish(parts, "DressShirt")


# ================================================================== casual
def polo(f):
    b = f.shell(["torso", "pelvis", "upper_arm"], lambda c: 0.0100 + 0.0085 * ss(0.655, 0.600, c.z) + 0.004 * ss(0.10, 0.16, abs(c.x)), both(0.172) + [above(0.515)], P, 12)
    parts = [b, f.band(0.519, 0.010, 0.0185, P, 0.002)]
    parts.append(f.patch([(-0.010, 0.746), (-0.010, 0.672)], [(0.010, 0.746), (0.010, 0.672)], P, on=[b], lift=0.001, thick=0.003, rows=9, cols=3))
    parts += [f.button(0, z, [parts[2]], S, 0.0046) for z in (0.724, 0.700, 0.682)]
    parts.append(f.collar(S, flap=0.034, point=0.012, off=0.0110, gap=13))
    parts.append(f.patch([(0.046, 0.694), (0.046, 0.680)], [(0.062, 0.694), (0.062, 0.680)], A, on=[b], lift=0.001, thick=0.002, rows=4, cols=4))
    for s in (1, -1):
        parts.append(f.sleeve(s, [(0.082, 0.003), (0.083, 0.0150), (0.097, 0.0145), (0.098, 0.002)], S))
    return finish(parts, "Polo")


def tank_top(f):
    b = f.shell(["torso", "pelvis"], lambda c: 0.0080 + 0.0085 * ss(0.655, 0.600, c.z), [above(0.515)] + [((s * 0.078, 0, 0.775), (s, 0, 0.55)) for s in (1, -1)], P, 8, vneck=(0.050, 0.715, 0.800))
    parts = [b, f.band(0.519, 0.010, 0.0165, S, 0.002)]
    parts += [f.band(z, 0.013, o, A, 0.0030) for z, o in ((0.652, 0.0100), (0.630, 0.0150))]
    return finish(parts, "TankTop")


def varsity(f):
    """College jacket worn open: sleeves of another colour, striped ribs, a letter."""
    def off(c):
        return 0.0225 + 0.006 * ss(0.62, 0.55, c.z) + 0.005 * ss(0.13, 0.2, abs(c.x)) + _shoulders(c, 0.003)
    regs = ["torso", "pelvis", "upper_arm", "forearm"]
    b = _v_neck(f, regs, off, both(0.112) + [above(0.545)], -1.50, P, 0.054, 0.80)
    parts = [b]
    for s in (1, -1):
        parts.append(f.shell(["torso", "upper_arm", "forearm"], off, [((s * 0.108, 0, 0), (-s, 0, 0)), ((s * 0.330, 0, 0), (s, 0, 0))], S, 8, hem=0.4))
        for d, w, o, m in ((0.238, 0.034, 0.0285, P), (0.246, 0.006, 0.0305, A), (0.258, 0.006, 0.0300, A)):
            parts.append(f.sleeve(s, [(d, 0.004), (d + 0.001, o), (d + w - 0.001, o - 0.002), (d + w, 0.004)], m))
    for z, w, r, m in ((0.538, 0.016, 0.031, P), (0.545, 0.0028, 0.0365, A), (0.531, 0.0028, 0.0365, A)):
        ring = f.ring(z, r, 96)[8:-7]
        parts.append(f.weigh(strap("rib", ring, w, 0.0055 if m == P else 0.0020, m, lambda i, ring=ring: out(ring[i]), 10), {"hips", "spine"}))
    for s in (1, -1):
        line = catmull([V((s * 0.060, front_y(f, 0.058, 0.535, 0.029), 0.527)), V((s * 0.056, front_y(f, 0.03, 0.58, 0.027), 0.580)), V((s * 0.052, front_y(f, 0.03, 0.65, 0.026), 0.650)), V((s * 0.047, front_y(f, 0.03, 0.71, 0.026), 0.715)), V((s * 0.052, -0.040, 0.772))], 36)
        parts.append(f.weigh(strap("placket", line, 0.0075, 0.0045, P, lambda i, line=line: (out(line[i]) + V((0, 0, 1.0 * ss(0.73, 0.79, line[i].z)))).normalized(), 10)))
        if s == 1:
            parts += [f.weigh(made(ellipsoid("snap", line[i] + out(line[i]) * 0.005, (0.0055, 0.0035, 0.0055), None, 12, 8), METAL), CHEST | {"hips"}) for i in (3, 10, 17, 24)]
        parts.append(f.patch([(s * 0.072, 0.606), (s * 0.084, 0.566)], [(s * 0.080, 0.608), (s * 0.092, 0.568)], S, on=[b], lift=0.002, thick=0.003, rows=6, cols=3))
    for z, r, m in ((0.786, 0.0165, P), (0.792, 0.0195, A)):
        nape = catmull([V((-0.056, -0.034, z - 0.012)), V((-0.060, 0.010, z + 0.004)), V((-0.044, 0.050, z)), V((0, 0.070, z - 0.004)), V((0.044, 0.050, z)), V((0.060, 0.010, z + 0.004)), V((0.056, -0.034, z - 0.012))], 30)
        parts.append(f.weigh(strap("collar", nape, 0.015 if m == P else 0.0028, 0.0065 if m == P else 0.0082, m, lambda i, nape=nape: (out(nape[i]) + V((0, 0, 0.5))).normalized(), 12), CHEST))
    for a, c in (([(0.070, 0.698), (0.070, 0.660)], [(0.077, 0.698), (0.077, 0.660)]), ([(0.090, 0.698), (0.090, 0.660)], [(0.097, 0.698), (0.097, 0.660)]),
                 ([(0.077, 0.698), (0.080, 0.680)], [(0.081, 0.698), (0.0835, 0.688)]), ([(0.0835, 0.688), (0.0835, 0.676)], [(0.0905, 0.698), (0.087, 0.680)])):  # M
        parts.append(f.patch(a, c, A, on=[b], lift=0.001, thick=0.0025, rows=5, cols=3))
    return finish(parts, "Varsity")


def cargo_pants(f):
    b = _legs(f, 0.080, lambda c: 0.0105 + 0.009 * ss(0.44, 0.26, c.z), P, 11)
    parts = [b, f.band(0.594, 0.022, 0.0100, P, 0.003), f.band(0.594, 0.013, 0.0125, S, 0.0015)]
    for s in (1, -1):
        parts.append(_leg_ring(f, s, 0.080, 0.026, 0.0125, P, 0.004))
        parts.append(f.patch([(s * 0.052, 0.574), (s * 0.092, 0.530)], [(s * 0.056, 0.574), (s * 0.097, 0.533)], S, on=[b], lift=0.001, thick=0.0018, rows=8, cols=2))
        legs = ("hips", "thigh.L", "thigh.R")
        parts.append(f.patch([(s * 0.078, 0.392), (s * 0.078, 0.322)], [(s * 0.122, 0.392), (s * 0.120, 0.322)], P, on=[b], lift=0.003, thick=0.007, rows=8, cols=7, only=legs))
        parts.append(f.patch([(s * 0.076, 0.398), (s * 0.077, 0.374)], [(s * 0.124, 0.398), (s * 0.123, 0.374)], P, on=[b, parts[-1]], lift=0.002, thick=0.004, rows=4, cols=7, only=legs))
        parts.append(f.button(s * 0.100, 0.380, [parts[-1]], METAL, 0.0050, bone=legs))
        parts.append(f.patch([(s * 0.056, 0.286), (s * 0.057, 0.236)], [(s * 0.086, 0.286), (s * 0.086, 0.236)], P, on=[b], lift=0.001, thick=0.0025, rows=7, cols=5, only=("thigh.L", "thigh.R", "shin.L", "shin.R")))
    return tucked(finish(parts, "CargoPants", legs=True))


def swim_trunks(f):
    b = _legs(f, 0.300, lambda c: 0.0085 + 0.011 * ss(0.45, 0.35, c.z) * ss(0.030, 0.075, abs(c.x)), P, 10)
    parts = [b, f.band(0.594, 0.020, 0.0085, S, 0.0015)]
    for s in (1, -1):
        parts.append(_leg_ring(f, s, 0.305, 0.009, 0.0105, S, 0.003))
        parts.append(f.patch([(s * 0.108, 0.560), (s * 0.112, 0.325)], [(s * 0.122, 0.560), (s * 0.128, 0.325)], S, on=[b], lift=0.004, thick=0.004, rows=16, cols=4, only=("hips", "thigh.L", "thigh.R")))
    return finish(parts, "SwimTrunks", legs=True)


# ================================================================== shoes
def _front(ob, x, z):
    """y of the front of a boot shaft."""
    tree = BVHTree.FromPolygons([v.co for v in ob.data.vertices], [tuple(p.vertices) for p in ob.data.polygons])
    h = tree.ray_cast(V((x, -0.4, z)), V((0, 1, 0)), 0.6)
    return h[0].y if h[0] is not None else -0.03


def menshoes(f, kind):
    parts = []
    for _t, s in SIDES:
        x0 = s * 0.0705
        if kind == "oxfords":
            sh = _shoe(f, s, 0.060, 0.007, 0.016, 0.020, P, DARK, 0.005, open_front=0.006)
            for y in (-0.028, -0.040, -0.052):
                pts = catmull([V((x0 + x, y + abs(x) * 0.3, _over(sh[:1], s, x, y + abs(x) * 0.3) + 0.0012)) for x in (-0.015, -0.007, 0, 0.007, 0.015)], 9)
                sh.append(strap("lace", pts, 0.0034, 0.0022, DARK, V((0, -0.5, 0.85)), 6))
            pts = catmull([V((x0 + x, -0.076 + abs(x) * 0.30, _over(sh[:1], s, x, -0.076 + abs(x) * 0.30) + 0.0008)) for x in (-0.036, -0.022, 0, 0.022, 0.036)], 14)
            sh.append(strap("cap", pts, 0.0026, 0.0022, S, V((0, -0.4, 0.9)), 6))
        else:  # combat boots
            sh = _shoe(f, s, 0.158, 0.010, 0.022, 0.024, P, DARK, 0.0115)
            for z in (0.056, 0.074, 0.092, 0.110, 0.128):
                pts = catmull([V((x0 + 0.001 * s + x, _front(sh[0], x0 + 0.001 * s + x, z) - 0.001, z)) for x in (-0.020, -0.010, 0, 0.010, 0.020)], 9)
                sh.append(strap("lace", pts, 0.0036, 0.0032, S, V((0, -0.85, 0.5)), 6))
            ring = [V((s * 0.0755 + math.sin(math.tau * k / 24) * 0.0575, 0.027 - math.cos(math.tau * k / 24) * 0.0575, 0.156)) for k in range(25)]
            sh.append(made(tube("top", ring, [(0.0085, 0.0060)] * 25, 10, normal=V((0, 0, 1)), cap=False), P))
            sh.append(made(tube("pull", [V((s * 0.0755, 0.088, 0.150)), V((s * 0.0755, 0.094, 0.166)), V((s * 0.0755, 0.084, 0.172))], [(0.007, 0.002)] * 3, 6, normal=V((0, 1, 0))), S))
        parts += sh
    for p in parts:
        set_weights(p, _shoe_weights)
    return finish(parts, "Shoes")


OUTFITS = {k.__name__: k for k in (butler, waistcoat, overcoat, suit, dress_shirt, polo, tank_top, varsity, cargo_pants, swim_trunks)}
SHOES = ["oxfords", "combat_boots"]
