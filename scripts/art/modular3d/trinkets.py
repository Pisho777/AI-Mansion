"""Accessories: hats, glasses, earrings, neckwear, legwear, ears and tail.

Attached ones return (object, socket) and hang from the rig contract; worn ones return a
skinned object. Hats follow salon.hat_line, so they fit every hair (shape key "hat").
"""
from __future__ import annotations

import math

import bpy

from common import SIDES, V, catmull, ellipsoid, join, loft, rigid, set_weights, tube
from fit import DEG, Matrix, ball, bow, closed, finish, made, out, outward, ss, strap
from salon import HALF, MID, Scalp, chain_weights, hat_line, normal
from wardrobe import A, CHEST, DARK, METAL, P, S, WHITE, _leg_ring, front_y

EYE = (0.0971, 0.926)


def face_y(f, x, z):
    h = f.head_tree.ray_cast(V((x, -0.5, z)), V((0, 1, 0)), 0.6)
    return h[0].y if h[0] is not None else -0.12


def shell_hat(sc, off, extra=0.0, drop=0.0, rows=12, seg=64, top=None):
    """Dome over the scalp down to the hat line. off(k, ang) from crown (0) to brim (1)."""
    g = []
    for i in range(rows + 1):
        k = i / rows
        row = []
        for j in range(seg):
            a = 360 * j / seg
            y = -math.cos(a * DEG) * 0.22
            zb = hat_line(y) + extra
            t0, t1 = math.asin(0.9995), math.asin(max(-0.9, (zb - MID) / HALF))
            t = math.sin(t0 + (t1 - t0) * k)
            row.append(sc.at(a, t, off(k, a)))
        g.append(row)
    return g


def dome(g, mat):
    return made(closed(loft("dome", g[::-1], True, False, True)), mat)


def brim_line(sc, off, extra=0.0, seg=72):
    pts = []
    for j in range(seg + 1):
        a = (180 + 360 * j / seg) % 360  # its seam stays at the back
        z = hat_line(-math.cos(a * DEG) * 0.22) + extra
        pts.append(sc.at(a, (z - MID) / HALF, off))
    return pts


# ------------------------------------------------------------------ head
def beanie(f, sc):
    g = shell_hat(sc, lambda k, a: 0.024 + 0.010 * math.sin(math.pi * k) + 0.0035 * abs(math.cos(a * DEG * 15)) * ss(0.05, 0.4, k) + 0.018 * (1 - k) ** 3)
    parts = [dome(g, P)]
    line = brim_line(sc, 0.031, 0.016)
    parts.append(made(tube("cuff", line, [(0.034, 0.0100 + 0.0022 * math.cos(j * math.tau * 30 / (len(line) - 1))) for j in range(len(line))], 12, normal=lambda i: normal(line[i]), cap=False), S))
    c = sc.at(0, 0.9999, 0.0) + V((0, 0.010, 0.070))
    pom = ellipsoid("pom", c, (0.046, 0.046, 0.044), None, 24, 16)
    for v in pom.data.vertices:  # fluffy
        d = v.co - c
        v.co += d.normalized() * 0.0045 * math.sin(d.x * 330) * math.sin(d.y * 310 + 1) * math.sin(d.z * 320 + 2) * 1.6
    parts.append(made(pom, A))
    return join(parts, "Beanie"), "head_top"


def beret(f, sc):
    def off(k, a):
        puff = math.sin(math.pi * min(1.0, k * 1.02)) ** 0.8
        return 0.022 + puff * (0.040 + 0.030 * math.cos((a - 118) * DEG)) + 0.010 * (1 - k)
    parts = [dome(shell_hat(sc, off, 0.045, rows=14), P)]
    line = brim_line(sc, 0.026, 0.050)
    parts.append(made(tube("band", line, [(0.013, 0.006)] * len(line), 10, normal=lambda i: normal(line[i]), cap=False), S))
    top = sc.at(0, 0.9999, 0.034)
    parts.append(made(tube("stem", [top, top + V((0.004, 0, 0.018)), top + V((0.012, 0, 0.030))], [0.007, 0.006, 0.005], 8), P))
    p = sc.at(-46, (hat_line(-0.15) + 0.090 - MID) / HALF, 0.058)
    parts.append(made(ellipsoid("pin", p, (0.012, 0.012, 0.012), None, 12, 8), METAL))
    return join(parts, "Beret"), "head_top"


def sun_hat(f, sc):
    parts = [dome(shell_hat(sc, lambda k, a: 0.028 + 0.012 * (1 - k), 0.040), P)]
    seg, rows = 96, []
    line = brim_line(sc, 0.029, 0.034, seg)[:-1]
    for i, (e, dz) in enumerate(((0.0, 0.0), (0.045, -0.006), (0.095, -0.020), (0.140, -0.044), (0.146, -0.050), (0.138, -0.050), (0.093, -0.027), (0.044, -0.013), (0.0, -0.008))):
        row = []
        for j, p in enumerate(line):
            a = math.tau * j / seg
            row.append(p + out(p) * e + V((0, 0, dz + 0.012 * (e / 0.14) ** 2 * math.cos(a * 3 + 0.5))))
        rows.append(row)
    parts.append(closed(made(loft("brim", rows), P)))
    rib = brim_line(sc, 0.036, 0.062)
    parts.append(made(tube("ribbon", rib, [(0.019, 0.004)] * len(rib), 8, normal=lambda i: normal(rib[i]), cap=False), A))
    b = bow((0, 0, 0), 0.056, A, 1.2, math.pi)
    b.data.transform(Matrix.Translation(sc.at(180, (hat_line(0.2) + 0.066 - MID) / HALF, 0.052)))
    parts.append(b)
    for i in range(3):  # daisies
        c = sc.at(52 + 17 * i, (hat_line(-0.1) + 0.070 - MID) / HALF, 0.044)
        n = normal(c)
        x = n.cross(V((0, 0, 1))).normalized()
        y = x.cross(n)
        for q in range(6):
            a = math.tau * q / 6
            parts.append(ball(c + (x * math.cos(a) + y * math.sin(a)) * 0.0115, (0.0072, 0.0072, 0.0072), WHITE, 8, 6))
        parts.append(ball(c + n * 0.004, 0.0072, METAL, 8, 6))
    return join(parts, "SunHat"), "head_top"


def cap(f, sc):
    """Baseball cap."""
    parts = [dome(shell_hat(sc, lambda k, a: 0.024 + 0.010 * math.sin(math.pi * min(1, k * 0.9)) + 0.004 * (1 - k), 0.012), P)]
    line = brim_line(sc, 0.026, 0.016)
    parts.append(made(tube("band", line, [(0.011, 0.0045)] * len(line), 10, normal=lambda i: normal(line[i]), cap=False), P))
    rows, seg = [], 40
    for e, dz in ((0.0, 0.000), (0.035, 0.002), (0.075, -0.004), (0.112, -0.016), (0.118, -0.020), (0.112, -0.022), (0.075, -0.011), (0.035, -0.005), (0.0, -0.007)):
        row = []
        for j in range(seg + 1):
            a = -62 + 124 * j / seg
            q = math.cos(a / 62 * math.pi / 2) ** 0.55
            z = hat_line(-math.cos(a * DEG) * 0.22) + 0.014
            p = sc.at(a, (z - MID) / HALF, 0.024)
            row.append(p + V((0.22 * math.sin(a * DEG), -1, 0)) * e * q + V((0, 0, dz * q - 0.55 * p.x * p.x * e / 0.11)))
        rows.append(row)
    parts.append(closed(made(loft("visor", rows, closed=False), A)))
    for a in (0, 60, 120, 180, 240, 300):  # seams of the panels
        seam = [sc.at(a, math.sin(t * DEG), 0.0245 + 0.0135 * math.sin(math.pi * (90 - t) / 90 * 0.9)) for t in (88, 74, 60, 46, 32)]
        parts.append(made(tube("seam", seam, [0.0022] * 5, 6), S))
    parts.append(ball(sc.at(0, 0.9999, 0.031), (0.012, 0.012, 0.007), S))
    return join(parts, "Cap"), "head_top"


def fedora(f, sc):
    """Soft felt hat with a pinched crown."""
    def off(k, a):
        front = max(0.0, math.cos(a * DEG))
        dent = 0.050 * math.exp(-((math.sin(a * DEG) * k / 0.26) ** 2)) * ss(0.85, 0.25, k)
        pinch = 0.040 * front * math.exp(-(((abs((a + 180) % 360 - 180) - 42) / 20) ** 2)) * ss(0.95, 0.45, k) * ss(0.05, 0.3, k)
        return 0.029 + 0.052 * ss(0.80, 0.25, k) - dent - pinch
    parts = [dome(shell_hat(sc, off, 0.028, rows=16), P)]
    seg, rows = 96, []
    line = brim_line(sc, 0.029, 0.034, seg)[:-1]
    for e, dz in ((0.0, 0.0), (0.030, -0.004), (0.060, -0.006), (0.078, -0.002), (0.081, -0.004), (0.077, -0.008), (0.058, -0.013), (0.030, -0.011), (0.0, -0.008)):
        row = []
        for j, p in enumerate(line):
            c = math.cos(math.tau * j / seg)  # the seam is behind: +1 back, -1 front
            row.append(p + out(p) * e + V((0, 0, dz + (0.024 * max(0.0, c) - 0.016 * max(0.0, -c)) * (e / 0.08) ** 1.5)))
        rows.append(row)
    parts.append(closed(made(loft("brim", rows), P)))
    rib = brim_line(sc, 0.035, 0.058)
    parts.append(made(tube("ribbon", rib, [(0.017, 0.004)] * len(rib), 8, normal=lambda i: normal(rib[i]), cap=False), A))
    p = sc.at(74, (hat_line(-0.06) + 0.062 - MID) / HALF, 0.041)
    parts.append(made(ellipsoid("knot", p, (0.006, 0.012, 0.018), None, 12, 8), A))
    return join(parts, "Fedora"), "head_top"


def goggles(f, sc):
    """Aviator goggles pushed up over the fringe."""
    line = brim_line(sc, 0.043, 0.100)
    parts = [made(tube("strap", line, [(0.015, 0.0045)] * len(line), 10, normal=lambda i: normal(line[i]), cap=False), P)]
    mids = []
    for s in (1, -1):
        c = sc.at(s * 21, 0.60, 0.058)
        n = (normal(c) + V((0, -0.35, 0))).normalized()
        x = V((0, 0, 1)).cross(n).normalized()
        y = n.cross(x)

        def ring(r, d, c=c, n=n, x=x, y=y):
            return [c + n * d + (x * math.cos(math.tau * k / 32) * 1.08 + y * math.sin(math.tau * k / 32)) * r for k in range(32)]
        parts.append(closed(made(loft("cup", [ring(r, d) for r, d in ((0.030, -0.030), (0.052, -0.026), (0.056, -0.004), (0.050, 0.006), (0.030, 0.006))], True, True), P)))
        rim = ring(0.049, 0.007)
        parts.append(made(tube("rim", rim + rim[:1], [0.0080] * 33, 10, normal=n, cap=False), METAL))
        parts.append(closed(made(loft("lens", [ring(r, d) for r, d in ((0.045, 0.004), (0.043, 0.011), (0.030, 0.016), (0.012, 0.018))], True, True), A)))
        mids.append(c + n * 0.002 - x * 0.046 * s)
    parts.append(made(tube("bridge", catmull([mids[0], (mids[0] + mids[1]) / 2 + V((0, -0.006, 0.004)), mids[1]], 8), [0.0075] * 8, 10), METAL))
    return join(parts, "Goggles"), "head_top"


def towel_wrap(f, sc):
    """Bath towel twisted over the hair."""
    parts = [dome(shell_hat(sc, lambda k, a: 0.026 + 0.012 * math.sin(math.pi * k) + 0.006 * math.cos((a + k * 220) * DEG * 3) * ss(0, 0.3, k)), P)]
    line = brim_line(sc, 0.030, 0.012)
    parts.append(made(tube("roll", line, [(0.024, 0.014 + 0.003 * math.cos(j * math.tau * 8 / (len(line) - 1))) for j in range(len(line))], 12, normal=lambda i: normal(line[i]), cap=False), P))
    c = sc.at(0, 0.9999, 0.0) + V((0, -0.010, 0.020))
    for q in range(2):
        pts = [c + V((math.cos(i * 0.62 + q * math.pi) * (0.066 - 0.006 * i), math.sin(i * 0.62 + q * math.pi) * (0.066 - 0.006 * i), 0.010 * i)) for i in range(10)]
        parts.append(made(tube("twist", pts, [0.030 - 0.0018 * i for i in range(10)], 12, normal=V((0, 0, 1))), P if q == 0 else S))
    return join(parts, "TowelWrap"), "head_top"


def headphones(f, sc):
    line = []
    for a in range(-90, 91, 5):
        line.append(V((math.sin(a * DEG) * 0.272, 0.012, 1.000 + math.cos(a * DEG) * 0.296)))
    parts = [made(tube("arc", line, [(0.017, 0.0075)] * len(line), 10, normal=lambda i: (line[i] - V((0, 0.012, 1.0))).normalized()), P)]
    pad = line[8:-8]
    parts.append(made(tube("pad", [p - (p - V((0, 0.012, 1.0))).normalized() * 0.010 for p in pad], [(0.014, 0.008)] * len(pad), 10, normal=lambda i: (pad[i] - V((0, 0.012, 1.0))).normalized()), S))
    for s in (1, -1):
        c = V((s * 0.262, 0.018, 0.945))
        for dx, r, th, m in ((-0.014, 0.056, 0.018, S), (0.004, 0.060, 0.017, P), (0.020, 0.036, 0.006, A)):
            parts.append(made(ellipsoid("cup", c + V((s * dx, 0, 0)), (th, r, r * 1.08), None, 22, 14), m))
        parts.append(made(tube("arm", [V((s * 0.272, 0.012, 1.02)), V((s * 0.270, 0.014, 0.985))], [0.011, 0.011], 10), METAL))
    return join(parts, "Headphones"), "head_top"


def maid_headband(f, sc):
    parts, rows = [], []
    line = [sc.at(s, t, 0.027) for s, t in [(90, x / 40) for x in range(0, 40)]]
    arc = []
    for i in range(61):  # over the head from ear to ear, slightly forward of the crown
        a = (-86 + 172 * i / 60) * DEG
        d = V((math.sin(a), -0.10 - 0.10 * math.cos(a), math.cos(a))).normalized()
        h = f.head_tree.ray_cast(V((0, 0.005, MID)), d, 0.5)
        arc.append((V((0, 0.005, MID)) + d * ((h[3] if h[0] is not None else 0.23) + 0.030), d))
    parts.append(made(tube("band", [p for p, _ in arc], [(0.015, 0.006)] * len(arc), 10, normal=lambda i: arc[i][1]), P))
    for lay, (y, hgt, wv) in enumerate(((-0.004, 0.044, 17), (0.010, 0.034, 15))):
        g = []
        for q in range(5):
            t = q / 4
            g.append([p + V((0, y, 0)) + (d + V((0, -0.35 if lay == 0 else 0.30, 0))) * hgt * t * min(1.0, 0.15 + min(i, 60 - i) / 12) + V((0, 1, 0)) * 0.0075 * t * math.cos(i * 0.105 * wv) for i, (p, d) in enumerate(arc)])
        parts.append(made(loft("frill", g, closed=False), S))
    for s in (1, -1):
        parts.append(bow(arc[8 if s < 0 else 52][0] + V((s * 0.012, -0.022, 0)), 0.027, A, 1.3))
    return join(parts, "MaidHeadband"), "head_top"


def head_bow(f, sc):
    b = bow((0, 0, 0), 0.105, P, 0.7)
    b.data.transform(Matrix.Translation(sc.at(38, 0.80, 0.052)) @ Matrix.Rotation(0.42, 4, "Y") @ Matrix.Rotation(0.2, 4, "Z"))
    return join([b], "HeadBow"), "head_top"


def cat_ears(f, sc):
    parts = []
    for s in (1, -1):
        c = sc.at(s * 62, 0.80, 0.010)
        ax = V((s * 0.36, -0.02, 0.93)).normalized()
        w = V((s * 0.93, 0.10, -0.36)).normalized()
        for mat, wd, th, y, k in ((P, 0.064, 0.026, 0.0, 1.0), ("Fixed_Inner", 0.043, 0.018, -0.0135, 0.82)):
            dy = V((0, y, 0))
            pts = [c - ax * 0.022, c + ax * 0.030, c + ax * 0.078 * k, c + ax * 0.118 * k, c + ax * 0.138 * k]
            line = catmull([p + dy * (1 - 0.3 * i / 4) for i, p in enumerate(pts)], 12)
            rad = [(wd * (1 - (i / 11) ** 1.7 * 0.93), th * (1 - 0.75 * i / 11)) for i in range(12)]
            parts.append(made(tube("ear", line, rad, 18, normal=V((0, -1, 0))), mat))
        for q in range(3):  # tuft
            parts.append(made(tube("tuft", catmull([c + w * (0.010 * (q - 1)) + V((0, -0.020, 0)) - ax * 0.005, c + w * (0.014 * (q - 1)) + V((0, -0.030, 0)) + ax * 0.026, c + w * (0.022 * (q - 1)) + V((0, -0.026, 0)) + ax * 0.050], 7),
                                   [(0.009 * (1 - i / 7), 0.004) for i in range(7)], 8, normal=V((0, -1, 0))), S))
    return join(parts, "CatEars"), "head_top"


def bunny_ears(f, sc):
    parts = []
    for s in (1, -1):
        c = sc.at(s * 50, 0.90, 0.008)
        tip = 0.7 if s > 0 else 0.0  # one ear folds
        pts = [c - V((0, 0, 0.02)), c + V((s * 0.012, 0.004, 0.070)), c + V((s * 0.028, 0.010, 0.150)), c + V((s * (0.040 + 0.035 * tip), 0.010 - 0.050 * tip, 0.205 - 0.020 * tip)), c + V((s * (0.044 + 0.052 * tip), 0.008 - 0.085 * tip, 0.245 - 0.085 * tip))]
        line = catmull(pts, 22)
        for mat, k, y in ((P, 1.0, 0.0), ("Fixed_Inner", 0.62, -0.0095)):
            rad = [(0.036 * k * (0.50 + 0.62 * math.sin(math.pi * (0.12 + 0.80 * i / 21))) * (1 if i < 21 else 0.4), 0.0125 * k) for i in range(22)]
            parts.append(made(tube("ear", [p + V((0, y, 0.0)) for p in line], rad, 14, normal=V((0, -1, 0))), mat))
    return join(parts, "BunnyEars"), "head_top"


# ------------------------------------------------------------------ face
def _frames(f, rx, rz, thick, power=2.0, mat=P, lens=None, drop=0.0):
    parts = []
    for s in (1, -1):
        cx, cz = s * EYE[0], EYE[1] - 0.002 + drop
        rim = []
        y0 = min(face_y(f, cx + s * dx, cz + dz) for dx in (-rx, 0, rx * 0.8) for dz in (-rz, 0, rz)) - 0.012
        for k in range(41):
            a = math.tau * k / 40
            c, q = math.cos(a), math.sin(a)
            x = cx + math.copysign(abs(c) ** (2 / power), c) * rx
            z = cz + math.copysign(abs(q) ** (2 / power), q) * rz
            # the lens turns a little with the face
            rim.append(V((x, y0 + 0.30 * max(0.0, abs(x) - 0.085) + 0.02 * abs(abs(x) - 0.085), z)))
        parts.append(made(tube("rim", rim, [thick] * 41, 10, normal=V((0, -1, 0)), cap=False), mat))
        if lens:
            mid = sum(rim[:-1], V()) / 40
            parts.append(made(loft("lens", [[mid + (p - mid) * k + V((0, -0.006 * (1 - k * k), 0)) for p in rim[:-1]] for k in (0.98, 0.7, 0.4, 0.05)][::-1], True, True), lens))
            outward(parts[-1], lambda c, m=mid: m + V((0, 0.1, 0)))
        hinge = V((s * (abs(cx) + rx), y0 + 0.30 * max(0.0, abs(cx) + rx - 0.085), cz + rz * 0.35))
        ear = V((s * 0.217, 0.010, 0.972))
        parts.append(made(tube("temple", catmull([hinge, hinge.lerp(ear, 0.5) + V((s * 0.012, 0, 0)), ear, V((s * 0.216, 0.070, 0.950))], 14), [thick * 0.8] * 14, 8, normal=V((0, 0, 1))), mat))
    x = EYE[0] - rx
    y = min(face_y(f, 0, EYE[1]) - 0.010, y0 + 0.004)
    parts.append(made(tube("bridge", catmull([V((-x, y0 + 0.001, EYE[1] + 0.012)), V((0, y - 0.002, EYE[1] + 0.022)), V((x, y0 + 0.001, EYE[1] + 0.012))], 10), [thick * 0.9] * 10, 8, normal=V((0, -1, 0))), mat))
    return parts


def glasses_round(f, sc):
    return join(_frames(f, 0.068, 0.064, 0.0040), "GlassesRound"), "face"


def glasses_office(f, sc):
    """Half frame: strong line above, thin wire below."""
    parts = _frames(f, 0.070, 0.050, 0.0030, 3.2, METAL)
    for s in (1, -1):
        rim = parts[0 if s == 1 else 2].data
        ring = [sum((rim.vertices[i * 10 + q].co for q in range(10)), V()) / 10 for i in range(41)]
        parts.append(made(tube("brow", ring[1:20], [0.0062] * 19, 10, normal=V((0, -1, 0))), P))
    return join(parts, "GlassesOffice"), "face"


def monocle(f, sc):
    """Gold rim on the left eye, with a short drop."""
    cx, cz, r = EYE[0], EYE[1] - 0.002, 0.063
    y0 = min(face_y(f, cx + dx, cz + dz) for dx in (-r, 0, r * 0.8) for dz in (-r, 0, r)) - 0.012
    rim = [V((cx + math.cos(q) * r, y0 + 0.30 * max(0.0, cx + math.cos(q) * r - 0.085), cz + math.sin(q) * r)) for q in [math.tau * k / 40 for k in range(41)]]
    parts = [made(tube("rim", rim, [0.0046] * 41, 10, normal=V((0, -1, 0)), cap=False), P)]
    e = rim[36] + V((0.004, 0, -0.004))
    chain = [e + V((0.0012 * i, 0.0012 * i, -0.0050 * i)) for i in range(9)]
    parts.append(made(tube("chain", chain, [0.0016 + 0.0010 * (i % 2) for i in range(9)], 6), P))
    parts.append(ball(chain[-1], 0.0058, P, 10, 8))
    parts.append(ball(e, 0.0052, P, 10, 8))
    return join(parts, "Monocle"), "face"


def sunglasses(f, sc):
    """Heart sunglasses, pushed up over the fringe line."""
    parts = []
    for s in (1, -1):
        cx, cz = s * EYE[0], EYE[1]
        y0 = min(face_y(f, cx + dx, cz + dz) for dx in (-0.05, 0, 0.05) for dz in (-0.05, 0, 0.05)) - 0.014
        ring = []
        for k in range(48):
            a = math.tau * k / 48
            x = 16 * math.sin(a) ** 3 / 16 * 0.071
            z = (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)) / 16 * 0.066 + 0.004
            ring.append(V((cx + x, y0 + 0.30 * max(0.0, abs(cx + x) - 0.085), cz + z)))
        parts.append(made(tube("rim", ring + ring[:1], [0.0056] * 49, 10, normal=V((0, -1, 0)), cap=False), P))
        mid = V((cx, y0 + 0.004, cz))
        lens = loft("lens", [[mid + (p - mid) * k + V((0, -0.005 * (1 - k * k), 0)) for p in ring] for k in (0.05, 0.4, 0.7, 0.98)], True, True)
        parts.append(outward(made(lens, DARK), lambda c, m=mid: m + V((0, 0.1, 0))))
        hinge = V((s * 0.166, y0 + 0.026, cz + 0.024))
        parts.append(made(tube("temple", catmull([hinge, V((s * 0.204, -0.070, 0.965)), V((s * 0.217, 0.010, 0.972)), V((s * 0.216, 0.070, 0.950))], 14), [0.0042] * 14, 8, normal=V((0, 0, 1))), P))
    y = min(face_y(f, 0, 0.93) - 0.010, y0 + 0.004)
    parts.append(made(tube("bridge", [V((-0.028, y, 0.944)), V((0, y - 0.003, 0.948)), V((0.028, y, 0.944))], [0.0046] * 3, 8, normal=V((0, -1, 0))), P))
    return join(parts, "Sunglasses"), "face"


# ------------------------------------------------------------------ earrings
LOBE = V((0.2045, 0.060, 0.856))


def earrings(f, sc, kind):
    parts = []
    for s in (1, -1):
        p = V((s * (LOBE.x + 0.004), LOBE.y - 0.006, LOBE.z))
        if kind == "pearl":
            parts += [ball(p, 0.0085, WHITE), ball(p + V((0, 0, -0.022)), 0.0125, P, 16, 12), made(tube("wire", [p, p + V((0, 0, -0.014))], [0.0018] * 2, 6), METAL)]
        elif kind == "hoop":
            c = p + V((s * 0.003, 0, -0.026))
            ring = [c + V((s * 0.006 * math.cos(math.tau * q / 24), math.sin(math.tau * q / 24) * 0.026, math.cos(math.tau * q / 24) * 0.026)) for q in range(25)]
            parts.append(made(tube("hoop", ring, [0.0034] * 25, 8, normal=V((1, 0, 0)), cap=False), P))
        else:  # star on a chain
            parts.append(ball(p, 0.0065, METAL))
            parts.append(made(tube("chain", [p, p + V((0, 0, -0.030))], [0.0016] * 2, 6), METAL))
            c = p + V((s * 0.001, 0, -0.046))
            rows = []
            for x, k in ((-0.004, 0.55), (-0.003, 1.0), (0.003, 1.0), (0.004, 0.55)):
                rows.append([c + V((x, math.sin(math.tau * q / 10) * (0.019 if q % 2 == 0 else 0.009) * k, math.cos(math.tau * q / 10) * (0.019 if q % 2 == 0 else 0.009) * k)) for q in range(10)])
            parts.append(closed(made(loft("star", rows, True, True, True), P)))
    return join(parts, "Earrings"), "head_top"


# ------------------------------------------------------------------ neck
def scarf(f):
    parts = []
    for lay, (z, r, th, tilt) in enumerate(((0.764, 0.030, 0.024, 0.10), (0.782, 0.022, 0.019, -0.10))):
        line = []
        for i in range(49):
            a = math.tau * i / 48
            d = V((math.sin(a), -math.cos(a), 0))
            n = f.radius(a, 0.782, ("neck",))
            line.append(d * (n + r) + V((0, 0.004, z + tilt * 0.06 * math.sin(a) - 0.012 * math.cos(a))))
        parts.append(rigid(made(tube("wrap", line, [(th * 0.86, th * (1 + 0.05 * math.cos(i * 1.9)))[::-1] for i in range(49)], 14, normal=lambda i: V((0, 0, 1)), cap=False), P), "chest" if lay == 0 else "neck"))
    chains = {}
    for k, (x, z1, y1) in enumerate(((0.040, 0.545, -0.150), (0.010, 0.590, -0.158))):
        pts = [V((x * 0.6, -0.082, 0.765)), V((x, -0.122, 0.725)), V((x * 1.1, -0.146, 0.660)), V((x * 1.2, y1 - 0.008, 0.62 - 0.02 * k)), V((x * 1.2, y1 - 0.012, z1))]
        line = catmull(pts, 22)
        if k == 0:
            names = ["cloth_scarf_1", "cloth_scarf_2", "cloth_scarf_3"]
            P_ = [pts[0], pts[2], pts[3], pts[4]]
            w = chain_weights(P_, names, "chest", 0.4)
            chains["cloth_scarf"] = (names, P_, "chest")
        parts.append(set_weights(made(tube("end", line, [(0.027 + 0.004 * i / 21, 0.0085) for i in range(22)], 12, normal=V((0, -1, 0.1))), P), w))
        for q in (0.72, 0.84):  # stripes
            i = int(q * 21)
            parts.append(set_weights(made(tube("stripe", line[i:i + 2], [(0.0305, 0.0100)] * 2, 12, normal=V((0, -1, 0.1))), S), w))
        for q in range(6):  # fringe
            e = line[-1] + V((-0.025 + 0.010 * q, 0, 0.002))
            parts.append(set_weights(made(tube("fringe", [e, e + V((0, 0, -0.012)), e + V((0.001, 0, -0.026))], [0.0038, 0.0042, 0.0026], 6), S), w))
    return finish(parts, "Scarf"), chains


def choker(f):
    parts = [f.band(0.777, 0.012, 0.0022, P, 0.0025, only={"neck", "chest"})]
    y = -f.radius(0, 0.777, ("neck",)) - 0.013
    c = V((0, y, 0.766))
    parts += [rigid(ball(c, (0.0125, 0.0125, 0.0120), METAL, 16, 12), "neck"), rigid(made(ellipsoid("slit", c + V((0, -0.0115, -0.004)), (0.0062, 0.0024, 0.0016), None, 8, 6), DARK), "neck")]
    return finish(parts, "Choker"), {}


def satchel(f):
    """Leather bag worn across the body, over a coat."""
    from wardrobe import front_y
    front, back = [], []
    for i in range(9):
        t = i / 8
        x, z = -0.066 + 0.196 * t, 0.768 - 0.262 * t
        e = 0.030 + 0.006 * math.sin(math.pi * t)
        front.append(V((x, front_y(f, x, z, e), z)))
        back.append(V((x, -front_y(f, x, z, e), z)))
    top = [V((-0.068, -0.020, 0.803)), V((-0.066, 0.030, 0.802))]
    line = catmull(front[::-1] + top + back, 60)
    parts = [f.weigh(strap("strap", line, 0.0085, 0.0028, P, lambda i: (out(line[i]) + V((0, 0, 1.4 * ss(0.75, 0.80, line[i].z)))).normalized(), 8), CHEST | {"hips"})]
    c = (front[-1] + back[-1]) / 2 + V((0.052, -0.030, -0.030))

    def box(w, h, d, off, m, r=0.012):
        ring = [(sx * (h - r) + qx * r, sz * (w - r) + qz * r) for sx, sz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for qx, qz in [(math.cos((a0 + a) * DEG), math.sin((a0 + a) * DEG)) for a in (0, 45, 90)]]
        return closed(made(loft("bag", [[c + off + V((x, v * k, u * k)) for u, v in ring] for x, k in ((-d, 0.92), (-d * 0.8, 1), (d * 0.8, 1), (d, 0.92))], True, True), m))
    parts.append(rigid(box(0.050, 0.040, 0.021, V((0, 0, 0)), P), "hips"))
    parts.append(rigid(box(0.053, 0.023, 0.024, V((0.002, 0, 0.019)), S), "hips"))
    parts.append(rigid(made(ellipsoid("buckle", c + V((0.027, 0, 0.002)), (0.004, 0.008, 0.009), None, 12, 8), METAL), "hips"))
    return finish(parts, "Satchel"), {}


def badge(f):
    """Office lanyard with an ID card."""
    from wardrobe import front_y
    parts = []
    for s in (1, -1):
        line = catmull([V((s * 0.040, 0.050, 0.776)), V((s * 0.052, 0.0, 0.793)), V((s * 0.045, -0.052, 0.768)), V((s * 0.030, front_y(f, 0.03, 0.70, 0.024), 0.705)), V((s * 0.005, front_y(f, 0, 0.64, 0.030), 0.634))], 26)
        parts.append(f.weigh(strap("lanyard", line, 0.0050, 0.0018, P, lambda i, line=line: (out(line[i]) + V((0, 0, 1.2 * ss(0.74, 0.79, line[i].z)))).normalized(), 6), CHEST))
    y = front_y(f, 0, 0.61, 0.034)
    parts.append(made(ellipsoid("clip", (0, y, 0.632), (0.006, 0.004, 0.007), None, 10, 8), METAL))
    for w, h, d, m, z in ((0.027, 0.036, 0.0022, WHITE, 0.590), (0.0275, 0.009, 0.0026, P, 0.6135), (0.011, 0.012, 0.0032, A, 0.588)):
        c = V((0, y - 0.001, z))
        parts.append(closed(made(loft("card", [[c + V((sx * w, yy, sz * h)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for yy in (-d, d)], True, True, True), m)))
        for p in parts[-1].data.polygons:
            p.use_smooth = False
    for p in parts[2:]:
        rigid(p, "spine")
    return finish(parts, "Badge"), {}


# ------------------------------------------------------------------ legwear (the skin shader paints the fabric)
def leg_bands(f, kind):
    parts = []
    for tag, s in SIDES:
        if kind == "stockings":  # lace garter
            parts.append(_leg_ring(f, s, 0.348, 0.014, 0.0020, P, 0.0022))
            tree = f.side_tree(s, ("thigh_top", "thigh"))
            rows = []
            for q in range(4):
                row = []
                for k in range(72):
                    a = math.tau * k / 72
                    d = V((math.sin(a), -math.cos(a), 0))
                    h = tree.ray_cast(V((s * 0.0705, 0, 0.352)), d, 0.2)
                    row.append(V((s * 0.0705, 0, 0.353 + 0.013 * q / 3)) + d * ((h[3] if h[0] is not None else 0.055) + 0.003 + (0.004 + 0.0032 * math.cos(k * math.tau / 6)) * q / 3))
                rows.append(row)
            parts.append(f.weigh(outward(made(loft("lace", rows), S), lambda c, s=s: V((s * 0.0705, 0, c.z)))))
            parts.append(rigid(bow((s * 0.0705, -0.074, 0.349), 0.012, A, 1.0), f"thigh.{tag}"))
        elif kind == "socks":
            parts += [_leg_ring(f, s, 0.112, 0.022, 0.0018, P, 0.0028), _leg_ring(f, s, 0.112, 0.006, 0.0040, S, 0.0014)]
        elif kind == "leg_warmers":
            rows = []
            for i in range(13):
                rows.append((0.075 + 0.0125 * i, 0.0125 + 0.0045 * abs(math.sin(i * 1.3))))
            for z, o in rows:
                parts.append(_leg_ring(f, s, z, 0.0155, o, P, 0.0035))
            parts.append(_leg_ring(f, s, 0.232, 0.018, 0.0145, S, 0.004))
    return finish(parts, "Legwear")


def cat_tail(f):
    pts = [V(p) for p in ((0, 0.088, 0.505), (0, 0.150, 0.470), (0, 0.215, 0.480), (0, 0.262, 0.540), (0, 0.272, 0.620), (0, 0.250, 0.690))]
    y0 = f.radius(math.pi, 0.515) - 0.012
    line = catmull([V((0, y0, 0.515))] + pts, 28)
    names = [f"tail_{k + 1}" for k in range(5)]
    w = chain_weights(pts, names, "hips", 0.2)
    ob = made(tube("CatTail", line[:23], [0.0165 + 0.0065 * math.sin(math.pi * i / 27) for i in range(23)], 14, normal=V((1, 0, 0))), P)
    tip = made(tube("tip", line[21:], [0.0215, 0.0215, 0.0200, 0.0175, 0.0140, 0.0095, 0.0030], 14, normal=V((1, 0, 0))), S)
    return finish([set_weights(ob, w), set_weights(tip, w)], "CatTail"), {"tail": (names, pts, "hips")}


HEAD = {"maid_headband": maid_headband, "beanie": beanie, "beret": beret, "sun_hat": sun_hat, "towel_wrap": towel_wrap, "headphones": headphones, "head_bow": head_bow, "cat_ears": cat_ears, "bunny_ears": bunny_ears,
        "glasses": glasses_round, "glasses_office": glasses_office, "monocle": monocle, "cap": cap, "goggles": goggles, "fedora": fedora, "sunglasses": sunglasses,
        "earrings_pearl": lambda f, sc: earrings(f, sc, "pearl"), "earrings_hoop": lambda f, sc: earrings(f, sc, "hoop"), "earrings_star": lambda f, sc: earrings(f, sc, "star")}
CHAINED = {"scarf": scarf, "choker": choker, "badge": badge, "satchel": satchel, "cat_tail": cat_tail}
LEGS = {k: (lambda f, k=k: leg_bands(f, k)) for k in ("stockings", "socks", "leg_warmers")}
