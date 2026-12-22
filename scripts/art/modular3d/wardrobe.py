"""The wardrobe: maid, office, casual, pool and bath, winter and sleep, plus shoes.

Every function takes a Fit (the measured body) and returns one object. Colours:
Tint_primary / Tint_secondary / Tint_accent follow the look, Fixed_* keep their own.
"""
from __future__ import annotations

import math

from fit import DEG, M, V, Matrix, ball, bow, closed, finish, hang, made, out, outward, ss, strap, tucked
from common import ANKLE, SIDES, arm_frame, catmull, ellipsoid, join, loft, rigid, set_mat, set_weights, tube

P, S, A = "Tint_primary", "Tint_secondary", "Tint_accent"
METAL, WHITE, DARK, WOOD = "Fixed_Metal", "Fixed_White", "Fixed_Dark", "Fixed_Wood"
UP, DOWN, FWD, BACK = (0, 0, 1), (0, 0, -1), (0, -1, 0), (0, 1, 0)
CHEST = {"chest", "spine", "neck"}


def both(x):
    """Cuts both arms at |x|."""
    return [((x, 0, 0), (1, 0, 0)), ((-x, 0, 0), (-1, 0, 0))]


def above(z):  # keeps what is above z
    return ((0, 0, z), DOWN)


def below(z):
    return ((0, 0, z), UP)


def cuffs(f, d0, d1, off, mat, gathers=0):
    return [f.sleeve(s, [(d0, off * 0.2), (d0, off), (d1, off), (d1, off * 0.2)], mat, gathers, 0.03) for _t, s in SIDES]


def bonded(ob, *bones):
    return set_weights(ob, lambda _c: {b: 1 / len(bones) for b in bones})


def front_y(f, x, z, extra=0.0):
    a = math.atan2(x, 0.08)
    return -f.radius(a, z) * math.cos(a) - extra


def ruffle_straps(f, w=0.026, wave=0.0045):
    parts = []
    for s in (1, -1):
        pts = [V((s * 0.050, front_y(f, 0.05, z, 0.013), z)) for z in (0.622, 0.655, 0.688, 0.715)]
        pts += [V((s * 0.052, -0.036, 0.774)), V((s * 0.053, 0.004, 0.790)), V((s * 0.051, 0.044, 0.764)), V((s * 0.047, 0.066, 0.70)), V((s * 0.040, 0.066, 0.625))]
        line = catmull(pts, 50)
        g = []
        for q in range(4):
            row = []
            for j, p in enumerate(line):
                top = ss(0.70, 0.775, p.z)  # flat on the shoulder, standing out on the chest
                fade = min(1.0, j / 6, (49 - j) / 6)
                row.append(p + V((s * (0.003 + w * q / 3 * fade), 0, 0.006 * q / 3 * top)) + (V((0, -1 if p.y < 0 else 1, 0)) * (1 - top) + V((0, 0, 1)) * top) * wave * q / 3 * math.cos(j * 1.25))
            g.append(row)
        parts.append(f.weigh(made(outward(loft("ruffle", g, closed=False), lambda c: V((0, 0, 0.66))), S), CHEST))
    return parts


# ================================================================== maid
def maid_classic(f):
    """Short puffed sleeves, heart bib, scalloped apron and a big bow behind."""
    bod = f.shell(["torso", "upper_arm"], 0.0075, both(0.112) + [above(0.598)])
    parts = [bod, f.skirt(0.610, 0.372, [(0, 0.002), (0.18, 0.034), (0.55, 0.076), (1, 0.108)], pleat=(14, 0.008))]
    parts.append(f.frill(0.95, 0.034, S))
    # petticoat: a second ruffle under the first
    parts.append(f.frill(0.93, 0.052, S, waves=22, extra=-0.012, amp=0.006))
    parts += f.apron(46, 0.02, 0.80, S)
    bib = f.patch([(-0.050, 0.704), (-0.054, 0.66), (-0.044, 0.606)], [(0.050, 0.704), (0.054, 0.66), (0.044, 0.606)], S, on=[bod], lift=0.003)
    parts.append(bib)
    parts += ruffle_straps(f)
    parts.append(f.band(0.612, 0.024, 0.0085, S, 0.0045))
    for _t, s in SIDES:
        parts.append(f.sleeve(s, [(-0.012, 0.004), (0.006, 0.017), (0.026, 0.025), (0.050, 0.025), (0.070, 0.015), (0.080, 0.003)], P, 10, 0.05))
        parts.append(f.sleeve(s, [(0.072, 0.002), (0.074, 0.0075), (0.088, 0.0075), (0.098, 0.012), (0.099, 0.004)], S, 12, 0.04))
    parts.append(f.collar(S, flap=0.034, point=0.008, off=0.0105, round_=0.006))
    parts.append(bonded(bow((0, front_y(f, 0, 0.728, 0.020), 0.728), 0.032), "chest"))
    parts.append(bonded(bow((0, f.radius(math.pi, 0.612) + 0.024, 0.612), 0.066, S, 1.3, math.pi), "hips", "spine"))
    parts += [f.button(0, z, [bib], A) for z in (0.684, 0.660, 0.636)]
    return f.lap(finish(parts, "MaidClassic"))


def maid_victorian(f):
    """The housekeeper: long sleeves, high collar with a brooch, ankle skirt, full apron."""
    bod = f.shell(["torso", "upper_arm", "forearm"], lambda c: 0.0075 + 0.004 * ss(0.30, 0.18, abs(c.x)) * ss(0.12, 0.2, abs(c.x)), both(0.334) + [above(0.598)])
    parts = [bod, f.skirt(0.610, 0.140, [(0, 0.002), (0.12, 0.026), (0.4, 0.056), (1, 0.092)], pleat=(16, 0.007), rows=16)]
    parts.append(f.frill(0.97, 0.022, S, waves=34, amp=0.005, flare=0.006))
    parts += f.apron(50, 0.015, 0.80, S, rows=24, round_=0.2)
    bib = f.patch([(-0.054, 0.716), (-0.058, 0.67), (-0.044, 0.606)], [(0.054, 0.716), (0.058, 0.67), (0.044, 0.606)], S, on=[bod], lift=0.003)
    parts.append(bib)
    parts += ruffle_straps(f, 0.034, 0.005)
    for _t, s in SIDES:
        o, d, u = arm_frame(s)
        parts.append(f.sleeve(s, [(0.232, 0.002), (0.234, 0.0105), (0.262, 0.0120), (0.264, 0.004)], S))
        parts.append(rigid(ball(o + d * 0.250 + V((0, -0.0405, 0)), 0.0055, METAL), f"forearm.{_t}"))
    parts.append(f.band(0.611, 0.030, 0.0085, S, 0.0045))
    parts.append(f.band(0.778, 0.022, 0.004, S, 0.003, only={"neck", "chest"}))
    brooch = (0, front_y(f, 0, 0.752, 0.014), 0.750)
    parts += [bonded(bow((0, brooch[1] + 0.004, 0.748), 0.030, P, 1.2), "chest"), rigid(made(ellipsoid("gem", brooch, (0.0085, 0.006, 0.0105), None, 12, 8), A), "chest")]
    parts.append(bonded(bow((0, f.radius(math.pi, 0.612) + 0.024, 0.612), 0.078, S, 1.9, math.pi), "hips", "spine"))
    return f.lap(finish(parts, "MaidVictorian"))


def maid_wa(f):
    """Taisho cafe: kimono sleeves and crossed neckline over a pleated hakama, with apron."""
    bod = f.shell(["torso", "upper_arm"], 0.0085, both(0.130) + [above(0.585)])
    parts = [bod, f.skirt(0.632, 0.150, [(0, 0.004), (0.2, 0.026), (0.6, 0.052), (1, 0.074)], A, pleat=(20, 0.007), rows=15, sharp=False)]
    for _t, s in SIDES:  # wide sleeves that hang below the arm
        o, d, u = arm_frame(s)
        rows = []
        for dist, w, drop in ((-0.004, 0.040, 0.0), (0.03, 0.047, 0.006), (0.09, 0.050, 0.030), (0.15, 0.052, 0.062), (0.205, 0.053, 0.084), (0.212, 0.050, 0.082)):
            row = []
            for k in range(36):
                a = math.tau * k / 36
                up = math.cos(a)
                row.append(o + d * dist + u * (up * 0.043 if up > 0 else up * (0.043 + drop)) + V(FWD) * math.sin(a) * w * (1 - 0.35 * max(0.0, -up) * min(1, drop / 0.05)))
            rows.append(row)
        parts.append(f.weigh(made(outward(loft("sode", rows), lambda c, o=o, d=d: o + d * (c - o).dot(d) - V((0, 0, 0.02))), P)))
        edge = [[p + d * e + (p - (o + d * 0.21)).normalized() * 0.002 for p in rows[4]] for e in (-0.012, 0.010)]
        parts.append(f.weigh(made(outward(loft("trim", edge), lambda c, o=o, d=d: o + d * (c - o).dot(d) - V((0, 0, 0.02))), S)))
    # crossed collar: her left side over the right one
    for s, lift in ((-1, 0.002), (1, 0.005)):
        parts.append(f.patch([(s * 0.044, 0.772), (s * 0.024, 0.716), (-s * 0.018, 0.640)], [(s * 0.064, 0.768), (s * 0.046, 0.712), (s * 0.004, 0.636)], S, on=[bod], lift=lift, rows=12, cols=5))
    nape = catmull([V((-0.053, -0.028, 0.772)), V((-0.050, 0.020, 0.782)), V((0, 0.052, 0.778)), V((0.050, 0.020, 0.782)), V((0.053, -0.028, 0.772))], 20)
    parts.append(f.weigh(strap("eri", nape, 0.013, 0.005, S, lambda i: (out(nape[i]) + V((0, 0, 0.35))).normalized()), CHEST))
    parts += f.apron(42, 0.02, 0.66, S, rows=24, round_=0.45)
    parts.append(f.band(0.634, 0.036, 0.0095, S, 0.0045))
    parts.append(f.band(0.634, 0.010, 0.0150, A, 0.003))
    parts.append(bonded(bow((0, f.radius(math.pi, 0.634) + 0.026, 0.640), 0.070, S, 1.5, math.pi), "spine"))
    return f.lap(finish(parts, "MaidWa"))


# ================================================================== office
def _lapels(f, on, top=0.768, low=0.640, w=0.034, mat=P, lift=0.0035, notch=True):
    out_ = []
    for s in (1, -1):
        a = [(s * 0.040, top), (s * 0.030, (top + low) / 2 + 0.018), (s * 0.002, low)]
        b = [(s * 0.058, top - 0.006), (s * (0.036 + w), (top + low) / 2 + 0.026), (s * 0.012, low + 0.002)]
        out_.append(f.patch(a, b, mat, on=on, lift=lift, rows=14, cols=6))
        if notch:
            out_.append(f.patch([(s * 0.042, top + 0.002), (s * 0.044, top - 0.030)], [(s * 0.066, top - 0.008), (s * (0.044 + w), top - 0.036)], mat, on=on, lift=lift + 0.0015, rows=6, cols=5))
    return out_


def _v_neck(f, regions, off, planes, depth, mat, half=0.044, top=0.79):
    """Garment with a V opening down to `depth`."""
    return f.shell(regions, off, planes, mat, vneck=(half, depth, top))


def _shirt(f, x=0.128, off=0.0055, mat=S, z=0.600, extra=()):
    return f.shell(["torso", "upper_arm", "forearm", "pelvis"], off, both(x) + [above(z)] + list(extra), mat)


def _tie(f, on, mat=A, end=0.622):
    knot = f.patch([(-0.0105, 0.752), (-0.0065, 0.735)], [(0.0105, 0.752), (0.0065, 0.735)], mat, on=on, lift=0.006, thick=0.006, rows=4, cols=5)
    blade = f.patch([(-0.006, 0.737), (-0.011, 0.69), (-0.015, end + 0.018), (-0.001, end)], [(0.006, 0.737), (0.011, 0.69), (0.015, end + 0.018), (0.001, end)], mat, on=on, lift=0.004, rows=16, cols=5)
    return [knot, blade]


def office_blazer(f):
    """Fitted blazer over a shirt and tie; peplum hem, gold buttons."""
    shirt = f.shell(["torso"], 0.0045, [above(0.60)], S)

    def off(c):
        return 0.0115 + 0.0025 * ss(0.12, 0.2, abs(c.x)) + 0.0075 * ss(0.655, 0.612, c.z)  # closes over the waistband
    jac = _v_neck(f, ["torso", "pelvis", "upper_arm", "forearm"], off, both(0.326) + [above(0.545)], 0.636, P, 0.060)
    parts = [shirt, jac]
    parts.append(f.skirt(0.560, 0.482, [(0, 0.004), (1, 0.014)], off=0.0195, rows=6, arc=(7, 353), weights=lambda c: {"hips": 0.8, "thigh.L" if c.x > 0 else "thigh.R": 0.2} if c.z < 0.54 else {"hips": 1.0}))
    parts += _lapels(f, [jac, shirt], low=0.642)
    parts.append(f.collar(S, flap=0.026, point=0.016, off=0.0075, gap=7))
    parts += _tie(f, [shirt], A, 0.628)
    parts += [f.button(0.003, z, [jac], METAL, 0.0068) for z in (0.624, 0.596)]
    parts.append(f.patch([(0.046, 0.688), (0.046, 0.680)], [(0.074, 0.692), (0.074, 0.684)], S, on=[jac], lift=0.002, rows=3, cols=6))  # pocket square
    for s in (1, -1):
        parts.append(f.patch([(s * 0.052, 0.560), (s * 0.054, 0.546)], [(s * 0.098, 0.556), (s * 0.100, 0.542)], P, on=[jac], lift=0.006, rows=4, cols=7))
        parts.append(f.sleeve(s, [(0.244, -0.002), (0.246, 0.0085), (0.262, 0.0085), (0.263, 0.002)], S))
    return finish(parts, "OfficeBlazer")


def office_vest(f):
    """Shirt with rolled sleeves under a knitted vest, with a ribbon at the neck."""
    shirt = f.shell(["torso", "upper_arm", "forearm"], lambda c: 0.0055 + 0.006 * ss(0.10, 0.16, abs(c.x)), both(0.218) + [above(0.60)], S)
    vest = _v_neck(f, ["torso", "pelvis"], lambda c: 0.0125 + 0.0070 * ss(0.655, 0.612, c.z), [above(0.532)], 0.690, P, 0.046)
    parts = [shirt, vest, f.band(0.540, 0.020, 0.0195, A, 0.003)]
    for s in (1, -1):
        parts.append(f.patch([(s * 0.050, 0.776), (s * 0.030, 0.735), (0, 0.686)], [(s * 0.060, 0.772), (s * 0.041, 0.733), (s * 0.010, 0.678)], A, on=[vest, shirt], lift=0.002, rows=12, cols=4))
        parts.append(f.sleeve(s, [(0.128, 0.003), (0.130, 0.0155), (0.152, 0.0155), (0.154, 0.003)], S))
    parts.append(f.collar(S, flap=0.032, point=0.012, off=0.0095, gap=8))
    parts.append(bonded(bow((0, front_y(f, 0, 0.736, 0.018), 0.738), 0.030, A, 1.5), "chest"))
    parts += [f.button(0, z, [vest], S, 0.005) for z in (0.662, 0.634, 0.606, 0.578)]
    return finish(parts, "OfficeVest")


def office_blouse(f):
    """Soft blouse with bishop sleeves and a pussy bow, tucked in."""
    b = f.shell(["torso", "upper_arm", "pelvis"], lambda c: 0.0070 + 0.003 * ss(0.62, 0.70, c.z), both(0.112) + [above(0.560)], P)
    parts = [b]
    for _t, s in SIDES:
        parts.append(f.sleeve(s, [(-0.004, 0.005), (0.03, 0.010), (0.10, 0.013), (0.17, 0.019), (0.225, 0.025), (0.246, 0.018), (0.256, 0.004)], P, 9, 0.045))
        parts.append(f.sleeve(s, [(0.250, 0.001), (0.252, 0.0065), (0.274, 0.0065), (0.276, 0.001)], S))
    parts.append(f.band(0.778, 0.020, 0.004, A, 0.0035, only=CHEST))
    parts.append(bonded(bow((0, front_y(f, 0, 0.742, 0.020), 0.744), 0.040, A, 1.6), "chest"))
    parts += [f.button(0, z, [b], S, 0.0048) for z in (0.690, 0.664, 0.638, 0.612)]
    return finish(parts, "OfficeBlouse")


def pencil_skirt(f):
    parts = [f.skirt(0.606, 0.318, [(0, 0.001), (0.5, 0.0), (1, -0.010)], P, off=0.0075, rows=14, weights=hang(0.606, 0.318, 0.80, 0.15))]
    parts.append(f.frill(1.0, 0.004, P, waves=0, amp=0, flare=-0.006))
    parts.append(f.band(0.600, 0.020, 0.0085, P, 0.003))
    parts.append(f.patch([(0.028, 0.594), (0.036, 0.46), (0.040, 0.330)], [(0.032, 0.594), (0.040, 0.46), (0.044, 0.330)], A, on=[parts[0]], lift=0.001, thick=0.0015, cols=2, rows=14, weights=hang(0.606, 0.318, 0.80, 0.15)))
    parts += [f.button(0.030 + 0.022 * i, 0.600, [parts[2]], METAL, 0.0055) for i in (0,)]
    return f.lap(finish(parts, "PencilSkirt"))


def _legs(f, z_end, off, mat, smooth=8, top=0.602):
    regs = ["pelvis", "torso", "thigh_top", "thigh"] + (["shin"] if z_end < 0.27 else [])
    return f.shell(regs, off, [above(z_end), below(top)] + both(0.16), mat, smooth=smooth)


def _ankles(f, z0, z1, off, mat, n=32):
    """Straight ends for long trousers: the cloth falls from the calf instead of following the ankle."""
    parts = []
    for _t, s in SIDES:
        tree, rows = f.side_tree(s, ("shin",)), []
        cy = 0.028
        dirs = [V((math.sin(math.tau * k / n), -math.cos(math.tau * k / n), 0)) for k in range(n)]
        hits = [tree.ray_cast(V((s * 0.0705, cy, z0)), d, 0.2) for d in dirs]
        rad = [h[3] if h[0] is not None else 0.045 for h in hits]
        for i in range(8):
            t = i / 6
            z, g = (z0 + (z1 - z0) * t, off) if i < 7 else (z1 + 0.002, off - 0.006)
            rows.append([V((s * 0.0705, cy, z)) + d * (r + g) for d, r in zip(dirs, rad)])
        parts.append(f.weigh(made(outward(loft("ankle", rows), lambda c, s=s: V((s * 0.0705, cy, c.z))), mat), {"shin.L", "shin.R"}))
    return parts


def _leg_ring(f, s, z, h, off, mat, thick=0.004, n=32):
    tree = f.side_tree(s, ("thigh_top", "thigh", "shin", "foot"))
    cx = 0.0705
    rows = []
    for dz, g in ((-0.5, -1.0), (-0.5, 0.7), (-0.2, 1.0), (0.2, 1.0), (0.5, 0.7), (0.5, -1.0)):
        row = []
        zz = z + dz * h
        cy = 0.028 * ss(0.30, 0.18, zz)
        for k in range(n):
            a = math.tau * k / n
            d = V((math.sin(a), -math.cos(a), 0))
            r = []
            for zq in (zz,):
                hit = tree.ray_cast(V((s * cx, cy, zq)), d, 0.2)
                r.append(hit[3] if hit[0] is not None else 0.045)
            row.append(V((s * cx, cy, zz)) + d * (max(r) + off + thick * g))
        rows.append(row)
    return f.weigh(made(outward(loft("legring", rows), lambda c: V((s * cx, 0.01, c.z))), mat))


def office_trousers(f):
    t = _legs(f, 0.042, lambda c: 0.0085 + 0.007 * ss(0.36, 0.16, c.z), P, 10)
    parts = [t, *_ankles(f, 0.128, 0.040, 0.0160, P), f.band(0.594, 0.020, 0.0095, P, 0.003), f.band(0.594, 0.012, 0.0135, DARK, 0.0025)]
    parts.append(f.button(0, 0.594, [parts[2]], METAL, 0.008))
    for s in (1, -1):  # pressed crease
        parts.append(f.patch([(s * 0.066, 0.50), (s * 0.070, 0.30), (s * 0.0695, 0.090)], [(s * 0.069, 0.50), (s * 0.073, 0.30), (s * 0.0725, 0.090)], P, on=[t], lift=0.0008, thick=0.0022, rows=18, cols=2,
                             only=("hips", "thigh.L", "thigh.R", "shin.L", "shin.R")))
    return tucked(finish(parts, "OfficeTrousers", legs=True))


# ================================================================== casual
def tee(f):
    """Loose tee with a big print."""
    b = f.shell(["torso", "pelvis", "upper_arm"], lambda c: 0.0105 + 0.0085 * ss(0.655, 0.600, c.z) + 0.004 * ss(0.10, 0.16, abs(c.x)), both(0.172) + [above(0.520), below(0.768)], P, 12)
    parts = [b, f.band(0.772, 0.014, 0.0070, S, 0.0035, only=CHEST), f.band(0.524, 0.010, 0.0190, S, 0.002)]
    for s in (1, -1):
        parts.append(f.sleeve(s, [(0.086, 0.004), (0.087, 0.0155), (0.097, 0.0155), (0.098, 0.004)], S))
    # a star on the chest
    star = []
    for i in range(5):
        a = math.tau * i / 5
        c = (0.0, 0.672)

        def q(r, b, c=c):
            return (c[0] + math.sin(b) * r, c[1] + math.cos(b) * r)
        star.append(f.patch([q(0.001, a), q(0.017, a - 0.63)], [q(0.017, a + 0.63), q(0.040, a)], A, on=[b], lift=0.0012, thick=0.0022, rows=4, cols=4))
    return finish(parts + star, "Tee")


def hoodie(f):
    b = f.shell(["torso", "pelvis", "upper_arm", "forearm"], lambda c: 0.0140 + 0.005 * ss(0.62, 0.50, c.z) * ss(0.12, 0.10, abs(c.x)) + 0.004 * ss(0.14, 0.30, abs(c.x)), both(0.330) + [above(0.494)], P, 12)
    parts = [b, f.band(0.490, 0.030, 0.0150, S, 0.0045)]
    for _t, s in SIDES:
        parts.append(f.sleeve(s, [(0.246, 0.002), (0.248, 0.0130), (0.276, 0.0105), (0.278, 0.001)], S))
        y = front_y(f, 0.026, 0.72)
        cord = catmull([V((s * 0.024, y - 0.012, 0.744)), V((s * 0.028, y - 0.024, 0.722)), V((s * 0.027, y - 0.036, 0.690)), V((s * 0.028, y - 0.036, 0.658))], 8)
        parts.append(rigid(made(tube("cord", cord, [0.0032] * 7 + [0.0056], 8, normal=V(FWD)), S), "chest"))
    # hood: thick roll round the neck, pouch behind
    rows = []
    for i in range(29):
        t = -1 + 2 * i / 28
        a = t * 170 * DEG
        q = 1 - ss(0, 0.85, abs(t))
        c = V((math.sin(a) * (0.066 + 0.016 * q), math.cos(a) * (0.060 + 0.030 * q) + 0.006, 0.764 - 0.014 * q))
        n, h = 0.013 + 0.017 * q, 0.017 + 0.022 * q
        d = V((math.sin(a), math.cos(a), 0))
        rows.append([c + d * math.cos(k * math.tau / 14) * n + V((0, 0, 1)) * math.sin(k * math.tau / 14) * h for k in range(14)])
    parts.append(rigid(made(loft("hood", rows, True, True, True), P), "chest"))
    closed(parts[-1])
    pouch = []
    for i in range(9):
        t = i / 8
        w = 0.082 * math.sin(math.pi * (0.32 + 0.60 * t)) ** 0.8
        z, y = 0.768 - 0.122 * t, 0.072 + 0.026 * math.sin(math.pi * min(1, 0.25 + 0.75 * t))
        pouch.append([V((math.cos(k * math.tau / 20) * w, y + math.sin(k * math.tau / 20) * (0.022 + 0.010 * math.sin(math.pi * t)), z)) for k in range(20)])
    parts.append(rigid(made(outward(loft("pouch", pouch, True, True, True), lambda c: V((0, 0.085, c.z))), P), "chest"))
    parts.append(f.patch([(-0.040, 0.600), (-0.066, 0.560), (-0.068, 0.520)], [(0.040, 0.600), (0.066, 0.560), (0.068, 0.520)], A, on=[b], lift=0.003, thick=0.004, rows=8, cols=10))
    return finish(parts, "Hoodie")


def cardigan(f):
    """Oversized cropped cardigan, worn open over any top; skirts swing free below it."""
    def off(c):
        return 0.0225 + 0.006 * ss(0.62, 0.55, c.z) + 0.004 * ss(0.13, 0.2, abs(c.x))
    b = _v_neck(f, ["torso", "pelvis", "upper_arm", "forearm"], off, both(0.330) + [above(0.545)], -1.50, P, 0.056, 0.80)
    parts = [b]
    ring = [p for p in f.ring(0.540, 0.031, 96)]
    keep = [p for i, p in enumerate(ring[8:-7])]
    parts.append(f.weigh(strap("rib", keep, 0.015, 0.0055, S, lambda i: out(keep[i]), 10), {"hips", "spine"}))
    edge = [V((0.036, front_y(f, 0.03, z, 0.026), z)) for z in (0.57, 0.62, 0.67, 0.71)]
    for s in (1, -1):
        pts = [V((s * 0.060, front_y(f, 0.058, 0.535, 0.030), 0.527))] + [V((s * (0.056 - 0.010 * i / 3), p.y, p.z)) for i, p in enumerate(edge)] + [V((s * 0.052, -0.040, 0.772)), V((s * 0.060, 0.0, 0.790))]
        line = catmull(pts, 40)
        parts.append(f.weigh(strap("placket", line, 0.013, 0.0055, S, lambda i, line=line: (out(line[i]) + V((0, 0, 1.4 * ss(0.73, 0.79, line[i].z)))).normalized(), 10)))
        parts.append(f.sleeve(s, [(0.236, 0.004), (0.238, 0.0300), (0.272, 0.0270), (0.274, 0.004)], S))
        parts.append(f.patch([(s * 0.070, 0.606), (s * 0.071, 0.566)], [(s * 0.098, 0.606), (s * 0.102, 0.566)], P, on=[b], lift=0.002, thick=0.003, rows=6, cols=6))
        parts.append(f.patch([(s * 0.070, 0.608), (s * 0.070, 0.598)], [(s * 0.098, 0.608), (s * 0.099, 0.598)], S, on=[b], lift=0.005, thick=0.003, rows=3, cols=6))
        for z in (0.560, 0.604, 0.648):
            i = min(range(40), key=lambda q: abs(line[q].z - z))
            if s == 1:
                parts.append(f.weigh(made(ellipsoid("btn", line[i] + out(line[i]) * 0.006, (0.0060, 0.0042, 0.0060), None, 12, 8), A), CHEST | {"hips"}))
    nape = catmull([V((-0.060, 0.0, 0.790)), V((-0.046, 0.048, 0.785)), V((0, 0.070, 0.778)), V((0.046, 0.048, 0.785)), V((0.060, 0.0, 0.790))], 20)
    parts.append(f.weigh(strap("nape", nape, 0.013, 0.0055, S, lambda i: (out(nape[i]) + V((0, 0, 1.0))).normalized(), 10), CHEST))
    return finish(parts, "Cardigan")


def sundress(f):
    """Light summer dress with straps and two tiers."""
    def off(c):
        return 0.0070
    b = f.shell(["torso"], off, [above(0.600), below(0.682)] + both(0.100), P)
    parts = [b, f.skirt(0.612, 0.300, [(0, 0.002), (0.25, 0.030), (0.6, 0.058), (1, 0.088)], P, pleat=(11, 0.007), rows=13, wave=0.004)]
    parts.append(f.frill(0.62, 0.022, S, waves=30, amp=0.005, flare=0.008, extra=0.002))
    parts.append(f.frill(0.98, 0.026, S, waves=30, amp=0.006, flare=0.008))
    parts.append(f.band(0.614, 0.018, 0.0080, A, 0.004))
    parts += [f.band(0.672, 0.012, 0.0070, S, 0.0035, only=CHEST), f.patch([(-0.050, 0.716), (-0.062, 0.684)], [(0.050, 0.716), (0.062, 0.684)], P, on=[b], lift=0.001, thick=0.005, rows=8, cols=12), f.patch([(-0.051, 0.719), (-0.052, 0.709)], [(0.051, 0.719), (0.052, 0.709)], S, on=[b], lift=0.0055, thick=0.004, rows=4, cols=12)]
    for s in (1, -1):
        line = catmull([V((s * 0.052, front_y(f, 0.052, 0.72, 0.008), 0.722)), V((s * 0.056, -0.046, 0.758)), V((s * 0.056, 0.0, 0.779)), V((s * 0.052, 0.040, 0.762)), V((s * 0.046, 0.058, 0.722)), V((s * 0.044, 0.062, 0.688))], 20)
        parts.append(f.weigh(strap("strap", line, 0.0085, 0.0045, P, lambda i, line=line: (V((0, line[i].y, line[i].z - 0.70))).normalized()), CHEST))
        parts.append(bonded(bow((s * 0.054, front_y(f, 0.052, 0.72, 0.016), 0.728), 0.017, A, 0.9), "chest"))
    parts.append(bonded(bow((0, f.radius(math.pi, 0.614) + 0.020, 0.614), 0.052, A, 1.3, math.pi), "hips", "spine"))
    return f.lap(finish(parts, "Sundress"))


def overalls(f):
    b = _legs(f, 0.300, lambda c: 0.0105 + 0.010 * ss(0.42, 0.32, c.z), P, 10, top=0.612)
    parts = [b, f.band(0.604, 0.018, 0.0125, P, 0.003)]
    bib = f.patch([(-0.048, 0.700), (-0.054, 0.652), (-0.064, 0.602)], [(0.048, 0.700), (0.054, 0.652), (0.064, 0.602)], P, on=[b], lift=0.0145, thick=0.004)
    parts += [bib, f.patch([(-0.028, 0.672), (-0.028, 0.632)], [(0.028, 0.672), (0.028, 0.632)], S, on=[bib], lift=0.002, thick=0.002, rows=7, cols=7)]
    for s in (1, -1):
        line = catmull([V((s * 0.042, front_y(f, 0.042, 0.69, 0.024), 0.690)), V((s * 0.050, front_y(f, 0.05, 0.73, 0.022), 0.735)), V((s * 0.054, -0.030, 0.782)), V((s * 0.054, 0.012, 0.794)), V((s * 0.046, 0.058, 0.756)),
                        V((s * 0.030, 0.072, 0.69)), V((s * -0.010, 0.070, 0.606))], 34)
        parts.append(f.weigh(strap("brace", line, 0.0095, 0.004, P, lambda i, line=line: (V((0, line[i].y + 0.004, max(0, line[i].z - 0.70)))).normalized()), {"chest", "spine", "hips"}))
        parts.append(rigid(ball(line[0] + V((0, -0.006, 0)), (0.0095, 0.004, 0.0095), METAL), "chest"))
        parts.append(_leg_ring(f, s, 0.306, 0.024, 0.0205, S, 0.004))
        parts.append(f.patch([(s * 0.060, 0.556), (s * 0.062, 0.500)], [(s * 0.100, 0.548), (s * 0.098, 0.500)], S, on=[b], lift=0.002, thick=0.002, rows=6, cols=6))
    return finish(parts, "Overalls", legs=True)


def shorts(f):
    b = _legs(f, 0.345, lambda c: 0.0095 + 0.010 * ss(0.45, 0.36, c.z), P, 10)
    parts = [b, f.band(0.594, 0.020, 0.0105, S, 0.003)]
    for s in (1, -1):
        parts.append(_leg_ring(f, s, 0.350, 0.024, 0.0195, S, 0.004))
        parts.append(f.patch([(s * 0.058, 0.572), (s * 0.090, 0.520)], [(s * 0.062, 0.572), (s * 0.096, 0.524)], S, on=[b], lift=0.001, thick=0.002, rows=8, cols=2))
    parts.append(f.button(0, 0.594, [parts[1]], METAL, 0.0068))
    return finish(parts, "Shorts", legs=True)


def jeans(f):
    b = _legs(f, 0.092, lambda c: 0.0080 + 0.006 * ss(0.30, 0.12, c.z), P, 10)
    parts = [b, f.band(0.594, 0.022, 0.0090, P, 0.003), f.button(0, 0.594, [b], METAL, 0.0068)]
    for s in (1, -1):
        parts.append(_leg_ring(f, s, 0.098, 0.034, 0.0140, S, 0.004))
        parts.append(f.patch([(s * 0.050, 0.576), (s * 0.094, 0.532)], [(s * 0.053, 0.576), (s * 0.098, 0.535)], A, on=[b], lift=0.001, thick=0.0016, rows=8, cols=2))
        parts.append(f.patch([(s * 0.030, 0.536), (s * 0.034, 0.486), (s * 0.056, 0.470)], [(s * 0.082, 0.536), (s * 0.080, 0.486), (s * 0.058, 0.470)], S, on=[b], back=True, lift=0.002, thick=0.002, rows=7, cols=7))
    return tucked(finish(parts, "Jeans", legs=True))


def pleated_skirt(f):
    parts = [f.skirt(0.600, 0.385, [(0, 0.002), (0.25, 0.030), (0.6, 0.060), (1, 0.090)], P, pleat=(22, 0.0065), rows=10, n=176, sharp=False)]
    parts.append(f.band(0.598, 0.022, 0.0085, S, 0.0035))
    parts += [f.button(x, 0.598, [parts[1]], METAL, 0.0055) for x in (0.034, 0.054)]
    return f.lap(finish(parts, "PleatedSkirt"))


# ================================================================== pool and bath
def swim_set(f):
    """Long sleeved rash guard with a zip and swim shorts."""
    b = f.shell(["torso", "pelvis", "upper_arm", "forearm", "neck"], 0.0050, both(0.300) + [above(0.520), below(0.776)], P, 6)
    parts = [b, f.band(0.779, 0.020, 0.0030, S, 0.003, only=CHEST), f.band(0.526, 0.012, 0.0065, S, 0.002)]
    parts.append(f.patch([(-0.0028, 0.762), (-0.0028, 0.640)], [(0.0028, 0.762), (0.0028, 0.640)], S, on=[b], lift=0.001, thick=0.002, rows=12, cols=2))
    parts.append(rigid(ball((0, front_y(f, 0, 0.745, 0.012), 0.742), (0.004, 0.004, 0.009), METAL), "chest"))
    for s in (1, -1):
        parts.append(f.patch([(s * 0.074, 0.752), (s * 0.052, 0.690), (s * 0.066, 0.530)], [(s * 0.084, 0.742), (s * 0.066, 0.690), (s * 0.082, 0.530)], A, on=[b], lift=0.0008, thick=0.0016, rows=18, cols=4))
        parts.append(f.sleeve(s, [(0.208, 0.001), (0.209, 0.0075), (0.223, 0.0075), (0.224, 0.001)], S))
    sh = _legs(f, 0.330, lambda c: 0.0075 + 0.012 * ss(0.44, 0.34, c.z), A, 8, 0.560)
    parts.append(sh)
    for s in (1, -1):
        parts.append(_leg_ring(f, s, 0.336, 0.012, 0.0195, S, 0.0025))
    return finish(parts, "SwimSet")


def bathrobe(f):
    """Thick terry robe with a shawl collar."""
    def off(c):
        return 0.0200 + 0.006 * ss(0.12, 0.2, abs(c.x))
    b = _v_neck(f, ["torso", "pelvis", "upper_arm", "forearm"], off, both(0.300) + [above(0.590)], 0.640, P, 0.050)
    parts = [f.shell(["torso"], 0.004, [above(0.6)], S), b, f.skirt(0.606, 0.200, [(0, 0.004), (0.3, 0.018), (1, 0.052)], P, off=0.018, rows=14, wave=0.003, pleat=(7, 0.004))]
    parts.append(f.frill(1.0, 0.012, S, waves=7, amp=0.003, flare=0.003))
    for s in (-1, 1):
        parts.append(f.patch([(s * 0.036, 0.782), (s * 0.026, 0.71), (-s * 0.012, 0.616)], [(s * 0.076, 0.772), (s * 0.072, 0.71), (s * 0.026, 0.612)], S, on=[b], lift=0.003 + 0.004 * (s > 0), thick=0.008, rows=14, cols=6))
        parts.append(f.sleeve(s, [(0.196, 0.004), (0.198, 0.031), (0.232, 0.031), (0.234, 0.006)], S))
    nape = catmull([V((-0.060, -0.022, 0.782)), V((-0.054, 0.030, 0.790)), V((0, 0.066, 0.782)), V((0.054, 0.030, 0.790)), V((0.060, -0.022, 0.782))], 20)
    parts.append(f.weigh(strap("nape", nape, 0.024, 0.010, S, lambda i: (out(nape[i]) + V((0, 0, 0.6))).normalized(), 12), CHEST))
    parts.append(f.band(0.606, 0.026, 0.0230, A, 0.0045))
    parts.append(bonded(bow((0.030, front_y(f, 0.03, 0.606, 0.036), 0.606), 0.030, A, 2.4), "hips"))
    parts.append(f.patch([(0.056, 0.52), (0.058, 0.46)], [(0.104, 0.52), (0.108, 0.46)], S, on=[parts[2]], lift=0.003, thick=0.004, rows=6, cols=6, weights=f.skirt_weights))
    return f.lap(finish(parts, "Bathrobe"))


# ================================================================== winter and sleep
def turtleneck(f):
    b = f.shell(["torso", "pelvis", "upper_arm", "forearm"], lambda c: 0.0115 + 0.005 * ss(0.62, 0.50, c.z) * ss(0.12, 0.1, abs(c.x)) + 0.005 * ss(0.14, 0.30, abs(c.x)), both(0.334) + [above(0.505)], P, 12)
    parts = [b, f.band(0.506, 0.026, 0.0140, S, 0.004), f.band(0.7785, 0.026, 0.0065, S, 0.0095, only=CHEST)]
    for s in (1, -1):
        parts.append(f.sleeve(s, [(0.230, 0.003), (0.232, 0.0200), (0.264, 0.0175), (0.266, 0.002)], S))
    for x in (-0.034, 0.0, 0.034):  # cable stitch
        for sgn in (1, -1):
            pts = [V((x + sgn * 0.0052 * math.sin(i * 0.9), front_y(f, x, 0.535 + i * 0.0085, 0.0155 + 0.0022 * sgn * math.cos(i * 0.9)), 0.535 + i * 0.0085)) for i in range(25)]
            parts.append(f.weigh(made(tube("cable", pts, [0.0036] * 25, 6, normal=V(FWD)), P), {"chest", "spine", "hips"}))
    return finish(parts, "Turtleneck")


def duffle_coat(f):
    """Duffle coat with toggles and a fluffy trim."""
    def off(c):
        return 0.0240 + 0.004 * ss(0.12, 0.2, abs(c.x))
    b = f.shell(["torso", "pelvis", "upper_arm", "forearm"], off, both(0.322) + [above(0.560)], P, 14)
    parts = [b, f.skirt(0.580, 0.330, [(0, 0.002), (0.4, 0.018), (1, 0.052)], P, off=0.0235, rows=11, pleat=(5, 0.003))]
    hem = f.skirt_point
    parts.append(f.frill(0.97, 0.022, S, waves=0, amp=0, flare=0.002, extra=0.005))
    parts.append(f.patch([(-0.016, 0.752), (-0.016, 0.56), (-0.018, 0.350)], [(0.016, 0.752), (0.016, 0.56), (0.018, 0.350)], P, on=parts[:2], lift=0.002, thick=0.004, rows=20, cols=4, weights=lambda c: f.skirt_weights(c) if c.z < 0.56 else f.bw.at(c, CHEST | {"hips"})))
    for z in (0.700, 0.640, 0.580, 0.515):
        y = min(front_y(f, 0, z, 0.034), hem(0, max(0.0, (0.580 - z) / 0.25)).y - 0.009)
        w = "chest" if z > 0.66 else "spine" if z > 0.6 else "hips"
        for s in (1, -1):
            loop = catmull([V((s * 0.006, y - 0.002, z)), V((s * 0.024, y + 0.001, z + 0.008)), V((s * 0.036, y + 0.005, z)), V((s * 0.024, y + 0.001, z - 0.008)), V((s * 0.006, y - 0.002, z))], 16)
            parts.append(rigid(made(tube("loop", loop, [0.0024] * 16, 6, normal=V(FWD)), A), w))
        parts.append(rigid(made(ellipsoid("toggle", (0, y - 0.006, z), (0.016, 0.0055, 0.0058), None, 12, 8), WOOD), w))
    for s in (1, -1):
        parts.append(f.sleeve(s, [(0.222, 0.006), (0.224, 0.0350), (0.236, 0.0390), (0.250, 0.0350), (0.252, 0.006)], S, 11, 0.05))
        parts.append(f.patch([(s * 0.058, 0.500), (s * 0.060, 0.430)], [(s * 0.116, 0.500), (s * 0.122, 0.430)], P, on=[parts[1]], lift=0.003, thick=0.004, rows=6, cols=6, weights=f.skirt_weights))
    # fluffy collar
    rows = []
    for i in range(41):
        a = math.tau * i / 40
        d = V((math.sin(a), -math.cos(a), 0))
        c = d * (0.074 if math.cos(a) > 0 else 0.080) + V((0, 0.004, 0.768 - 0.010 * math.cos(a)))
        r = 0.022 + 0.0022 * math.cos(i * 2.3) + 0.0018 * math.cos(i * 5.1)
        rows.append([c + d * math.cos(k * math.tau / 14) * r * (1 + 0.06 * math.cos(k * 3 + i)) + V((0, 0, 1)) * math.sin(k * math.tau / 14) * r * 0.9 for k in range(14)])
    parts.append(rigid(made(loft("fluff", rows), S), "chest"))
    closed(parts[-1])
    return f.lap(finish(parts, "DuffleCoat"), 0.036)


def pajamas(f):
    b = f.shell(["torso", "pelvis", "upper_arm", "forearm"], lambda c: 0.0120 + 0.007 * ss(0.62, 0.50, c.z) * ss(0.12, 0.1, abs(c.x)) + 0.005 * ss(0.14, 0.30, abs(c.x)), both(0.310) + [above(0.505)], P, 12)
    legs = _legs(f, 0.085, lambda c: 0.0095 + 0.010 * ss(0.34, 0.12, c.z), P, 12)
    parts = [b, legs, f.collar(S, flap=0.040, point=0.004, off=0.0155, gap=9, round_=0.010)]
    parts.append(f.patch([(-0.008, 0.744), (-0.008, 0.512)], [(0.008, 0.744), (0.008, 0.512)], S, on=[b], lift=0.001, thick=0.0025, rows=18, cols=3))
    parts += [f.button(0, z, [parts[3]], A, 0.0058) for z in (0.712, 0.662, 0.612, 0.562)]
    parts.append(f.patch([(0.034, 0.690), (0.036, 0.644)], [(0.070, 0.690), (0.070, 0.644)], S, on=[b], lift=0.002, thick=0.003, rows=6, cols=6))
    for s in (1, -1):
        parts.append(f.sleeve(s, [(0.216, 0.003), (0.218, 0.0210), (0.238, 0.0210), (0.240, 0.003)], S))
        parts.append(_leg_ring(f, s, 0.092, 0.020, 0.0185, S, 0.004))
    return tucked(finish(parts, "Pajamas", legs=True))


# ================================================================== shoes
def _foot_outline(f, s, z=0.012, n=40):
    tree = f.side_tree(s, ("foot", "toes"))
    c = V((s * 0.0705, -0.020, z))
    pts = []
    for k in range(n):
        a = math.tau * k / n
        d = V((math.sin(a), -math.cos(a), 0))
        best = 0.0
        for zz in (0.006, 0.014, 0.024, 0.036):
            h = tree.ray_cast(V((c.x, c.y, zz)) + d * 0.2, -d, 0.2)
            if h[0] is not None:
                best = max(best, 0.2 - h[3])
        pts.append((d, best or 0.045))
    r = [q for _d, q in pts]
    for _ in range(4):
        r = [max(b, (a + e) / 2) for a, b, e in zip(r[-1:] + r[:-1], r, r[1:] + r[:1])]
        r = [(a + 2 * b + e) / 4 for a, b, e in zip(r[-1:] + r[:-1], r, r[1:] + r[:1])]
    return c, [(d, q) for (d, _q), q in zip(pts, r)]


def _shoe(f, s, top, grow, sole_h, toe_h, mat, sole="Fixed_Sole", collar=0.006, heel=0.0, open_front=0.0):
    """Shoe body: outline of the foot at the sole rising to the ankle ring at `top`."""
    c, ol = _foot_outline(f, s)
    n = len(ol)
    tree = f.side_tree(s, ("shin", "foot"))
    ac = V((s * 0.0715, 0.020, 0))
    rows = []
    for i in range(11):
        t = i / 10
        row = []
        for d, q in ol:
            fr = max(0.0, -d.y)
            low = V((c.x, c.y, 0)) + d * (q + grow)
            # vamp: the front closes over the toes, the back goes straight up
            zt = top - open_front * fr
            h = tree.ray_cast(V((ac.x, ac.y, max(0.055, zt))), d, 0.12)
            hi = V((ac.x, ac.y, 0)) + d * ((h[3] if h[0] is not None else 0.042) + collar)
            k = ss(0.12, 1.0, t) if fr < 0.05 else (1 - fr) * ss(0.12, 1.0, t) + fr * ss(0.0, 1.0, max(0, (t - 0.30) / 0.70)) ** 0.85
            p = low.lerp(hi, k)
            zz = sole_h + (toe_h * min(1, t / 0.34) * (1 - 0.0) + (zt - sole_h - toe_h) * max(0, (t - 0.34) / 0.66) ** (1 + 0.5 * fr)) if fr > 0.05 else sole_h + (zt - sole_h) * t
            p.z = zz
            bulge = 0.004 * math.sin(math.pi * min(1, t * 2.2)) if t < 0.45 else 0
            row.append(p + d * bulge)
        rows.append(row)
    inner = [V((p.x, p.y, p.z - 0.004)) + (V((ac.x, ac.y, p.z)) - p).normalized() * 0.006 for p in rows[-1]]
    rows.append(inner)
    parts = [made(outward(loft("upper", rows), lambda q: V((s * 0.0705, 0, 0.02))), mat)]
    sr = []
    for z, g in ((0.0, -0.002), (0.0015, 0.001), (sole_h - 0.001, 0.0025), (sole_h + 0.002, -0.001)):
        sr.append([V((c.x, c.y, z)) + d * (q + grow + g + 0.001) for d, q in ol])
    parts.append(made(outward(loft("sole", sr, True, True, True), lambda q: V((s * 0.0705, -0.02, sole_h / 2))), sole))
    return parts


def _shoe_weights(co):
    tag = "L" if co.x > 0 else "R"
    t = 1.0 - ss(-0.070, -0.040, co.y)
    a = ss(0.050, 0.100, co.z) * (1 - t)
    return {f"toes.{tag}": t, f"shin.{tag}": a, f"foot.{tag}": 1 - t - a}


def _over(ob_parts, s, x, y):
    """Top of the shoe at (x, y)."""
    from mathutils.bvhtree import BVHTree
    best = 0.0
    for ob in ob_parts:
        t = BVHTree.FromPolygons([v.co for v in ob.data.vertices], [tuple(p.vertices) for p in ob.data.polygons])
        h = t.ray_cast(V((s * 0.0705 + x, y, 0.2)), V((0, 0, -1)), 0.2)
        if h[0] is not None:
            best = max(best, h[0].z)
    return best


def shoes(f, kind):
    parts = []
    for _t, s in SIDES:
        if kind == "mary_jane":
            sh = _shoe(f, s, 0.052, 0.006, 0.012, 0.020, P, DARK, 0.004, open_front=0.018)
            line = [V((s * 0.0705 + x, -0.030 + 0.006 * abs(x) / 0.04, 0)) for x in (-0.046, -0.036, -0.022, 0, 0.022, 0.036, 0.046)]
            for p in line:
                k = abs(p.x - s * 0.0705) / 0.046
                p.z = 0.064 - 0.034 * k ** 2.4
            line = catmull(line, 18)
            sh.append(strap("strap", line, 0.0085, 0.0036, P, lambda i, line=line, s=s: V((line[i].x - s * 0.0705, -0.01, 0.034)).normalized()))
            sh.append(ball((s * (0.0705 + 0.036), -0.034, 0.048), (0.006, 0.006, 0.006), METAL))
        elif kind == "sneakers":
            sh = _shoe(f, s, 0.082, 0.009, 0.019, 0.020, P, "Fixed_Sole", 0.010, open_front=0.004)
            for y in (-0.030, -0.043, -0.056):
                pts = catmull([V((s * 0.0705 + x, y + abs(x) * 0.3, _over(sh[:1], s, x, y + abs(x) * 0.3) + 0.0015)) for x in (-0.020, -0.010, 0, 0.010, 0.020)], 9)
                sh.append(strap("lace", pts, 0.0046, 0.0028, S, V((0, -0.5, 0.85)), 6))
            for sx in (1, -1):
                z = _over(sh[:1], s, 0, -0.026)
                sh.append(bow((s * 0.0705, -0.030, z + 0.004), 0.011, S, 0.0) if sx == 1 else ball((s * 0.0705, 0.066, 0.066), (0.012, 0.006, 0.017), A))
        elif kind == "loafers":
            sh = _shoe(f, s, 0.056, 0.007, 0.016, 0.020, P, DARK, 0.005, open_front=0.012)
            pts = catmull([V((s * 0.0705 + x, -0.050 + abs(x) * 0.25, _over(sh[:1], s, x, -0.050 + abs(x) * 0.25) + 0.002)) for x in (-0.034, -0.020, 0, 0.020, 0.034)], 14)
            sh.append(strap("saddle", pts, 0.0105, 0.0034, P, V((0, -0.35, 0.93))))
            sh.append(made(ellipsoid("bit", (s * 0.0705, -0.051, pts[7].z + 0.003), (0.012, 0.006, 0.003), None, 12, 8), METAL))
        elif kind == "boots":
            sh = _shoe(f, s, 0.150, 0.010, 0.020, 0.024, P, DARK, 0.010)
            rows = []
            for i in range(7):
                b = math.tau * i / 7
            ring = [V((s * 0.0755 + math.sin(math.tau * k / 24) * 0.060, 0.027 - math.cos(math.tau * k / 24) * 0.060, 0.152)) for k in range(25)]
            sh.append(made(tube("fluff", ring, [0.0135 + 0.0018 * math.cos(k * 2.7) for k in range(25)], 12, normal=V((0, 0, 1)), cap=False), S))
            for z in (0.062, 0.086):
                pts = catmull([V((s * 0.0715 + x, -0.030 - (0.086 - z) * 0.9 + abs(x) * 0.35, z)) for x in (-0.020, 0, 0.020)], 7)
                sh.append(strap("lace", pts, 0.0050, 0.0034, S, V((0, -0.8, 0.6)), 6))
        else:  # bunny slippers
            sh = _shoe(f, s, 0.050, 0.014, 0.012, 0.030, P, S, 0.012, open_front=0.0)
            top = _over(sh[:1], s, 0, -0.066)
            for e in (1, -1):
                pts = catmull([V((s * 0.0705 + e * 0.012, -0.048, top)), V((s * 0.0705 + e * 0.018, -0.040, top + 0.030)), V((s * 0.0705 + e * 0.024, -0.020, top + 0.046)), V((s * 0.0705 + e * 0.028, 0.0, top + 0.044))], 10)
                rad = [(0.0105 * math.sin(math.pi * (0.25 + 0.68 * i / 9)), 0.0045) for i in range(10)]
                sh.append(made(tube("ear", pts, rad, 10, normal=V((0, -0.6, 0.8))), P))
                sh.append(ball((s * 0.0705 + e * 0.014, -0.095, _over(sh[:1], s, e * 0.014, -0.093) + 0.000), 0.0042, DARK, 10, 8))
            sh.append(ball((s * 0.0705, -0.110, 0.030), (0.005, 0.004, 0.0035), A, 10, 8))
        parts += sh
    for p in parts:
        set_weights(p, _shoe_weights)
    return finish(parts, "Shoes")
