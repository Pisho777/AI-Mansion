"""First ten pieces: living room and office."""
import math
import random

import bmesh
from mathutils import Vector

from kit import add, box, curve, cushion, handle, lathe, leg, tube


def dining_chair():
    for sx in (-1, 1):
        leg(sx * 0.205, -0.19, 0.42, 0.052)
        tube(curve([(sx * 0.205, 0.235, 0.05), (sx * 0.205, 0.195, 0.40), (sx * 0.200, 0.195, 0.62), (sx * 0.190, 0.235, 1.03)], 4),
             [0.019 + 0.011 * min(1, i / 5) - 0.006 * max(0, (i - 7) / 5) for i in range(13)], "wood", 10)
        tube([(sx * 0.205, 0.240, 0.0), (sx * 0.205, 0.239, 0.008), (sx * 0.205, 0.234, 0.055)], [0.020, 0.0235, 0.0245], "brass", 10)
    box((0.46, 0.44, 0.065), (0, 0, 0.415), "wood", 0.02)
    cushion((0.495, 0.47, 0.105), (0, -0.012, 0.475), "green", 0.045, 0.014)
    cushion((0.43, 0.075, 0.40), (0, 0.190, 0.85), "green", 0.036, 0.016, rot=(-0.10, 0, 0), axis="y")
    box((0.36, 0.032, 0.05), (0, 0.196, 0.60), "wood", 0.012)


def armchair():
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.36, sy * 0.29, 0.13, 0.085, splay=0.012)
        # arm: upright panel with a thick roll on top
        cushion((0.17, 0.68, 0.40), (sx * 0.375, -0.035, 0.32), "red", 0.05, 0.006, axis="x")
        prof = [(0, -0.365), (0.055, -0.365), (0.088, -0.352), (0.098, -0.32), (0.098, 0.20), (0.09, 0.28), (0.05, 0.31), (0, 0.312)]
        lathe(prof, (sx * 0.380, -0.03, 0.585), "red", 18, rot=(-math.pi / 2, 0, 0), grain="z")
        lathe([(0, -0.014), (0.040, -0.014), (0.052, -0.006), (0.052, 0.01)], (sx * 0.380, -0.396, 0.585), "wood", 18, rot=(-math.pi / 2, 0, 0))
    box((0.80, 0.70, 0.17), (0, 0.0, 0.205), "red", 0.03)
    box((0.86, 0.74, 0.05), (0, 0.0, 0.135), "wood", 0.018)
    cushion((0.585, 0.60, 0.19), (0, -0.075, 0.405), "red", 0.065, 0.014)
    # back: arched pad inside a carved wooden rim
    arch(0.76, 0.42, 1.04, 0.29, 0.16, "red", 0.30, rim="wood")
    for x, z in ((-0.13, 0.80), (0.13, 0.80), (0, 0.70), (-0.24, 0.70), (0.24, 0.70)):
        lathe([(0, -0.012), (0.012, -0.009), (0.017, 0.0), (0.017, 0.012)], (x, 0.180, z), "brass", 10, rot=(-math.pi / 2, 0, 0))


def arch(width, z0, z1, y, depth, mat, rise, rim=None, puff=0.02, n=10, rows=6):
    """Upholstered back with an arched top, crowned to the front."""
    bm = bmesh.new()
    front, back = [], []
    def top(x):
        return z1 - rise * (1 - math.sqrt(max(0, 1 - (2 * x / width) ** 2 * 0.86))) * 0.62
    for j in range(rows + 1):
        fr, bk = [], []
        for i in range(n + 1):
            u = math.sin((i / n * 2 - 1) * math.pi / 2)
            x = u * width / 2
            v = j / rows
            z = z0 + (top(x) - z0) * v
            edge = min(1, (1 - abs(u)) * 5) * min(1, (1 - v) * 5 + 0.0)
            d = math.sqrt(max(0, 1 - (1 - edge) ** 2))
            fr.append(bm.verts.new((x, y - depth / 2 * (0.35 + 0.65 * d) - puff * (1 - u * u), z)))
            bk.append(bm.verts.new((x, y + depth / 2 * (0.45 + 0.55 * d), z)))
        front.append(fr)
        back.append(bk)
    for j in range(rows):
        for i in range(n):
            bm.faces.new((front[j][i], front[j][i + 1], front[j + 1][i + 1], front[j + 1][i]))
            bm.faces.new((back[j][i + 1], back[j][i], back[j + 1][i], back[j + 1][i + 1]))
        for i in (0, n):
            bm.faces.new((front[j][i], front[j + 1][i], back[j + 1][i], back[j][i]))
    for i in range(n):
        bm.faces.new((front[rows][i], front[rows][i + 1], back[rows][i + 1], back[rows][i]))
        bm.faces.new((front[0][i + 1], front[0][i], back[0][i], back[0][i + 1]))
    add(bm, mat)
    if rim:
        path = [(-width / 2 - 0.004, y, z0 + 0.12)] + [(math.sin((i / 14 * 2 - 1) * math.pi / 2) * (width / 2 + 0.004), y,
                top(math.sin((i / 14 * 2 - 1) * math.pi / 2) * width / 2) + 0.006) for i in range(15)] + [(width / 2 + 0.004, y, z0 + 0.12)]
        tube(path, 0.026, rim, 8)


def sofa():
    for x in (-0.98, 0, 0.98):
        for sy in (-1, 1):
            leg(x if x else 0.0001, sy * 0.33, 0.12, 0.085, splay=0.01)
    box((2.10, 0.80, 0.05), (0, 0.0, 0.125), "wood", 0.018)
    box((2.06, 0.76, 0.18), (0, 0.0, 0.215), "green", 0.035)
    for sx in (-1, 1):
        cushion((0.19, 0.78, 0.40), (sx * 0.99, -0.01, 0.32), "green", 0.055, 0.006, axis="x")
        prof = [(0, -0.42), (0.06, -0.42), (0.10, -0.405), (0.112, -0.37), (0.112, 0.27), (0.10, 0.36), (0.05, 0.385), (0, 0.387)]
        lathe(prof, (sx * 1.0, 0.0, 0.575), "green", 18, rot=(-math.pi / 2, 0, 0))
        lathe([(0, -0.014), (0.046, -0.014), (0.060, -0.006), (0.060, 0.01)], (sx * 1.0, -0.421, 0.575), "brass", 18, rot=(-math.pi / 2, 0, 0))
    for x in (-0.596, 0, 0.596):
        cushion((0.592, 0.62, 0.20), (x, -0.105, 0.385), "green", 0.065, 0.012)
        cushion((0.592, 0.19, 0.47), (x, 0.245, 0.675), "green", 0.085, 0.03, rot=(-0.13, 0, 0), axis="y")
    box((1.98, 0.09, 0.62), (0, 0.375, 0.53), "green", 0.035)
    tube(curve([(-0.99, 0.385, 0.80), (-0.6, 0.385, 0.875), (0, 0.385, 0.900), (0.6, 0.385, 0.875), (0.99, 0.385, 0.80)], 4), 0.030, "wood", 10)


def drawer_block(cx, w, d, z0, z1, yf, n):
    box((w, d, z1 - z0), (cx, yf + d / 2, (z0 + z1) / 2), "wood", 0.018, grain="z")
    gap = 0.035
    h = (z1 - z0 - gap * (n + 1)) / n
    for i in range(n):
        z = z0 + gap + h / 2 + i * (h + gap)
        box((w - 0.07, 0.035, h), (cx, yf - 0.006, z), "wood_light", 0.012, grain="x")
        handle(cx, yf - 0.024, z + 0.01, min(0.16, w * 0.3))


def exec_desk():
    box((2.80, 1.08, 0.075), (0, 0, 0.8225), "wood", 0.032, 3)
    box((2.70, 0.98, 0.035), (0, 0, 0.772), "wood_dark", 0.012)
    for sx in (-1, 1):
        drawer_block(sx * 0.99, 0.62, 0.92, 0.10, 0.757, -0.46, 3)
        box((0.66, 0.96, 0.05), (sx * 0.99, 0, 0.10), "wood_dark", 0.016)
        for dx in (-0.25, 0.25):
            for sy in (-1, 1):
                leg(sx * 0.99 + dx, sy * 0.38, 0.09, 0.085, splay=0.0)
    box((1.38, 0.04, 0.50), (0, 0.36, 0.50), "wood", 0.012)
    box((1.38, 0.04, 0.11), (0, -0.42, 0.70), "wood_light", 0.014)
    handle(0, -0.442, 0.71, 0.18)


def office_chair():
    for i in range(5):
        a = math.radians(90 + 72 * i)
        c, s = math.cos(a), math.sin(a)
        tube([(c * 0.02, s * 0.02, 0.115), (c * 0.13, s * 0.13, 0.095), (c * 0.225, s * 0.225, 0.072)], [0.030, 0.024, 0.017], "black", 8)
        lathe([(0, -0.02), (0.020, -0.02), (0.029, -0.013), (0.029, 0.013), (0.020, 0.02), (0, 0.02)], (c * 0.225, s * 0.225, 0.029),
              "black", 12, rot=(math.pi / 2, 0, a))
    lathe([(0, 0.075), (0.042, 0.075), (0.045, 0.12), (0.028, 0.14), (0.028, 0.30), (0.040, 0.31), (0.040, 0.36), (0, 0.36)], (0, 0, 0), "metal", 14)
    box((0.26, 0.26, 0.04), (0, 0.01, 0.375), "black", 0.012)
    cushion((0.47, 0.47, 0.125), (0, -0.01, 0.450), "leather", 0.052, 0.014)
    cushion((0.44, 0.115, 0.50), (0, 0.205, 0.735), "leather", 0.052, 0.02, rot=(-0.10, 0, 0), axis="y")
    box((0.09, 0.03, 0.30), (0, 0.262, 0.50), "black", 0.012, rot=(-0.10, 0, 0))
    for sx in (-1, 1):
        tube(curve([(sx * 0.16, 0.0, 0.385), (sx * 0.262, 0.0, 0.40), (sx * 0.272, 0.0, 0.50), (sx * 0.268, 0.0, 0.625)], 4), 0.015, "black", 8)
        cushion((0.065, 0.29, 0.055), (sx * 0.262, -0.01, 0.645), "leather", 0.026, 0.004, n=3)
    for x in (-0.1, 0.1):
        for z in (0.66, 0.82):
            lathe([(0, -0.01), (0.008, -0.007), (0.012, 0), (0.012, 0.012)], (x, 0.132 + (z - 0.66) * 0.10, z), "wood", 8, rot=(-math.pi / 2, 0, 0))


def bookshelf():
    W, D, H = 2.06, 0.46, 2.72
    y = 0.02
    box((2.10, 0.54, 0.09), (0, 0, 0.045), "wood_dark", 0.02)
    box((2.10, 0.54, 0.10), (0, 0, H + 0.025), "wood_dark", 0.03, 3)
    box((2.02, 0.49, 0.05), (0, 0, H - 0.045), "brass", 0.012)
    for x in (-1, 1):
        box((0.075, D, H - 0.13), (x * (W / 2 - 0.0375), y, 0.08 + (H - 0.13) / 2), "wood", 0.016)
    box((0.055, D - 0.02, H - 0.75), (0, y + 0.01, 0.70 + (H - 0.75) / 2), "wood", 0.014)
    box((W - 0.1, 0.03, H - 0.13), (0, y + D / 2 - 0.02, 0.08 + (H - 0.13) / 2), "wood_dark", 0.006, 1, grain="z")
    # cabinet with doors
    box((W - 0.12, D - 0.03, 0.58), (0, y + 0.01, 0.37), "wood_dark", 0.01, 1)
    for i in range(4):
        cx = -0.7275 + i * 0.485
        box((0.455, 0.035, 0.54), (cx, y - D / 2 + 0.018, 0.37), "wood", 0.012, grain="z")
        box((0.335, 0.02, 0.42), (cx, y - D / 2 - 0.004, 0.37), "wood_light", 0.012, grain="z")
        kx = cx + (0.195 if i % 2 == 0 else -0.195)
        lathe([(0, -0.036), (0.014, -0.033), (0.021, -0.022), (0.014, -0.010), (0.009, 0.0)], (kx, y - D / 2, 0.42), "brass", 10, rot=(-math.pi / 2, 0, 0))
    levels = [0.69 + i * 0.50 for i in range(4)]
    for z in levels:
        box((W - 0.12, D - 0.03, 0.045), (0, y, z), "wood", 0.013)
    rnd = random.Random(11)
    cols = ["book_red", "book_green", "book_yellow", "blue", "book_purple", "cream"]
    for zi, z in enumerate(levels):
        for side in (-1, 1):
            x = -0.955 if side < 0 else 0.045
            end = x + 0.91
            special = (zi, side) in ((1, 1), (2, -1), (3, 1), (0, -1))
            stop = end - (0.34 if special else 0.05)
            last = None
            while x < stop:
                w = rnd.uniform(0.048, 0.085)
                h = rnd.uniform(0.29, 0.385)
                d = rnd.uniform(0.25, 0.30)
                c = rnd.choice([k for k in cols if k != last])
                last = c
                if x + w > stop:
                    break
                bz = z + 0.0225
                box((w, d, h), (x + w / 2, y - 0.03, bz + h / 2), c, 0.012, 2, grain="z")
                box((w * 0.70, d * 0.9, 0.006), (x + w / 2, y - 0.02, bz + h + 0.001), "page", 0.002, 1)
                if rnd.random() < 0.6:
                    box((w + 0.004, 0.012, 0.022), (x + w / 2, y - 0.03 - d / 2 + 0.002, bz + h * 0.78), "brass", 0.003, 1)
                x += w + 0.004
            cx, bz = end - 0.17, z + 0.0225
            if (zi, side) == (3, 1):  # little globe
                lathe([(0, 0), (0.075, 0), (0.075, 0.018), (0.018, 0.03), (0.014, 0.07), (0, 0.07)], (cx, y - 0.05, bz), "brass", 14)
                lathe([(0, 0.06)] + [(0.105 * math.sin(math.pi * k / 8), 0.165 - 0.105 * math.cos(math.pi * k / 8)) for k in range(1, 8)] + [(0, 0.27)],
                      (cx, y - 0.05, bz), "blue", 16)
            elif (zi, side) == (2, -1):  # potted plant
                lathe([(0, 0), (0.055, 0), (0.075, 0.10), (0.082, 0.10), (0.082, 0.125), (0.06, 0.125), (0.06, 0.11), (0, 0.11)], (cx, y - 0.05, bz), "cream", 14)
                for k in range(7):
                    leaf((cx, y - 0.05, bz + 0.10), math.radians(51 * k), 0.13, 0.075, 0.9 if k % 2 else 0.5, "leaf" if k % 2 else "leaf_light", 0.05)
            elif special:  # books lying down
                hz = bz
                for k in range(4):
                    t = rnd.uniform(0.045, 0.065)
                    box((0.27 - k * 0.015, 0.22, t), (cx, y - 0.05, hz + t / 2), cols[(k + zi) % 5], 0.012, 2, rot=(0, 0, rnd.uniform(-0.12, 0.12)))
                    hz += t


def leaf(base, yaw, length, width, lift, mat, stem=0.0, notches=False, thick=0.006):
    """One arched leaf leaving `base` towards `yaw`; notches cut it like a monstera."""
    bm = bmesh.new()
    n = 13 if notches else 5
    rows = []
    d = Vector((math.cos(yaw), math.sin(yaw), 0))
    s = Vector((-math.sin(yaw), math.cos(yaw), 0))
    start = Vector(base) + d * stem * 0.6 + Vector((0, 0, stem * lift * 1.6))
    for i in range(n + 1):
        t = i / n
        if notches:
            w = width / 2 * (0.62 + 0.38 * math.cos((t - 0.30) * 2.2)) * math.sqrt(max(0, 1 - max(0, (t - 0.42) / 0.58) ** 2.2))
        else:
            w = width / 2 * math.sin(math.pi * (0.12 + 0.88 * t) ** 0.8)
        w = max(w, 0.004)
        c = start + d * length * t * (1 - 0.18 * t) + Vector((0, 0, length * (lift * t - (0.55 + lift * 0.3) * t * t)))
        back = 0.10 * length if notches and i == 0 else 0
        cut = 0.58 if notches and i in (4, 7, 10) else 1.0
        rows.append([bm.verts.new(c + s * w * k * (cut if abs(k) == 1 else 1) - d * back * abs(k) + Vector((0, 0, abs(k) * w * 0.22)))
                     for k in (-1, -0.5, 0, 0.5, 1)])
    faces = [bm.faces.new((a[k], a[k + 1], b[k + 1], b[k])) for a, b in zip(rows, rows[1:]) for k in range(4)]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    bmesh.ops.solidify(bm, geom=faces, thickness=thick)
    if stem:
        tube(curve([Vector(base) - Vector((0, 0, 0.02)), Vector(base) + d * stem * 0.15 + Vector((0, 0, stem * lift * 0.9)), start + d * 0.01], 4),
             max(0.006, thick * 1.2), "stem", 6)
    return add(bm, mat)


def plant():
    lathe([(0, 0), (0.125, 0), (0.14, 0.012), (0.172, 0.20), (0.187, 0.205), (0.194, 0.225), (0.194, 0.265), (0.186, 0.28), (0.166, 0.28), (0.160, 0.262), (0.160, 0.24), (0, 0.247)],
          (0, 0, 0), "cream", 24)
    lathe([(0.163, 0.150), (0.173, 0.153), (0.177, 0.175), (0.171, 0.178)], (0, 0, 0), "brass", 24)
    lathe([(0.161, 0.244), (0.11, 0.262), (0, 0.270)], (0, 0, 0), "soil", 24)
    rnd = random.Random(5)
    for k in range(9):
        inner = k >= 6
        yaw = math.radians((k * 60 if not inner else k * 120 + 30) + rnd.uniform(-8, 8))
        L = rnd.uniform(0.225, 0.25) if not inner else rnd.uniform(0.20, 0.22)
        leaf((math.cos(yaw) * 0.03, math.sin(yaw) * 0.03, 0.262), yaw, L, L * 1.02, 0.75 if not inner else 1.0,
             "leaf_light" if k % 3 == 0 else "leaf", (0.10 + 0.05 * (k % 2)) if not inner else 0.20, True, 0.008)


def floor_lamp():
    lathe([(0, 0), (0.16, 0), (0.172, 0.012), (0.172, 0.042), (0.158, 0.058), (0.06, 0.066), (0, 0.066)], (0, 0, 0), "wood", 24)
    lathe([(0.055, 0.062), (0.058, 0.082), (0.03, 0.10), (0.036, 0.12), (0.019, 0.145), (0.017, 1.16), (0.034, 1.18), (0.048, 1.22), (0.034, 1.26),
           (0.018, 1.28), (0.018, 1.70), (0, 1.70)], (0, 0, 0), "brass", 16)
    lathe([(0.226, 1.345), (0.236, 1.335), (0.240, 1.350), (0.212, 1.42), (0.178, 1.54), (0.150, 1.70), (0.146, 1.722), (0.136, 1.722), (0.139, 1.70),
           (0.166, 1.54), (0.200, 1.42), (0.226, 1.345)], (0, 0, 0), "shade", 28)
    for z, r in ((1.345, 0.239), (1.712, 0.150)):
        lathe([(r - 0.004, z - 0.010), (r + 0.006, z - 0.006), (r + 0.006, z + 0.006), (r - 0.004, z + 0.010)], (0, 0, 0), "brass", 28)
    lathe([(0, 1.80), (0.012, 1.795), (0.018, 1.78), (0.010, 1.765), (0.008, 1.70)], (0, 0, 0), "brass", 10)
    for a in (0, math.pi / 2):
        c, s = math.cos(a), math.sin(a)
        tube([(-c * 0.142, -s * 0.142, 1.705), (c * 0.142, s * 0.142, 1.705)], 0.006, "brass", 6)


def coffee_machine():
    # it always stands on a counter, so it brings none of its own
    x, z = 0.0, 0.0
    for dx in (-0.2, 0.2):
        for dy in (-0.16, 0.18):
            lathe([(0, 0), (0.028, 0), (0.032, 0.03), (0, 0.03)], (x + dx, dy, z), "copper", 10)
    box((0.52, 0.46, 0.075), (x, 0.0, z + 0.06), "cream", 0.025, 3)
    box((0.42, 0.21, 0.012), (x, -0.10, z + 0.100), "metal", 0.005, 1)
    for i in range(6):
        box((0.018, 0.17, 0.008), (x - 0.16 + i * 0.064, -0.10, z + 0.107), "black", 0.003, 1)
    box((0.48, 0.20, 0.30), (x, 0.12, z + 0.22), "cream", 0.025, 3)
    box((0.53, 0.45, 0.185), (x, 0.005, z + 0.405), "cream", 0.04, 3)
    box((0.535, 0.455, 0.018), (x, 0.005, z + 0.335), "copper", 0.008)
    box((0.42, 0.34, 0.02), (x, 0.01, z + 0.503), "metal", 0.008)
    lathe([(0, -0.02), (0.045, -0.02), (0.058, -0.012), (0.060, 0.01)], (x, -0.222, z + 0.415), "copper", 18, rot=(-math.pi / 2, 0, 0))
    lathe([(0, -0.025), (0.042, -0.025), (0.042, -0.015)], (x, -0.222, z + 0.415), "white", 18, rot=(-math.pi / 2, 0, 0))
    box((0.006, 0.006, 0.034), (x + 0.008, -0.248, z + 0.425), "book_red", 0.002, 1, rot=(0, 0.6, 0))
    for sx in (-1, 1):
        lathe([(0, -0.045), (0.026, -0.045), (0.032, -0.038), (0.032, -0.012), (0.036, 0)], (x + sx * 0.165, -0.222, z + 0.415), "copper", 14, rot=(-math.pi / 2, 0, 0))
    lathe([(0, 0), (0.045, 0), (0.050, 0.012), (0.050, 0.05), (0.036, 0.075), (0, 0.075)], (x, -0.10, z + 0.255), "metal", 16)
    tube([(x, -0.13, z + 0.275), (x, -0.20, z + 0.268)], 0.012, "metal", 8)
    tube([(x, -0.19, z + 0.268), (x, -0.215, z + 0.266), (x, -0.30, z + 0.258), (x, -0.315, z + 0.257)], [0.014, 0.020, 0.022, 0.014], "wood_dark", 10)
    tube([(x, -0.10, z + 0.26), (x, -0.10, z + 0.225)], [0.016, 0.010], "metal", 8)
    tube(curve([(x + 0.19, -0.16, z + 0.33), (x + 0.20, -0.19, z + 0.27), (x + 0.215, -0.20, z + 0.16)], 4), 0.009, "metal", 8)
    cup(x, -0.10, z + 0.11)
    lathe([(0.05, 0), (0.075, 0.015), (0.082, 0.07), (0.075, 0.075)], (x - 0.12, 0.05, z + 0.512), "glass", 16)
    lathe([(0, 0.105), (0.02, 0.10), (0.075, 0.092), (0.088, 0.085), (0.088, 0.072), (0, 0.072)], (x - 0.12, 0.05, z + 0.512), "copper", 16)
    for k, (cx, cy) in enumerate(((0.06, -0.06), (0.15, 0.05), (0.06, 0.13))):  # warming on top
        cup(cx, cy, z + 0.512, k * 2.0)


def cup(x, y, z, turn=0.3):
    lathe([(0, 0), (0.026, 0), (0.040, 0.02), (0.046, 0.065), (0.041, 0.065), (0.035, 0.03), (0, 0.024)], (x, y, z), "white", 14)
    lathe([(0.040, 0.052), (0, 0.054)], (x, y, z), "soil", 14)
    c, s = math.cos(turn), math.sin(turn)
    tube(curve([(x + c * 0.040, y + s * 0.040, z + 0.052), (x + c * 0.066, y + s * 0.066, z + 0.046), (x + c * 0.062, y + s * 0.062, z + 0.024), (x + c * 0.036, y + s * 0.036, z + 0.018)], 3), 0.006, "white", 6)


def round_table():
    lathe([(0, 0), (0.29, 0), (0.31, 0.014), (0.31, 0.045), (0.285, 0.065), (0.12, 0.085), (0.085, 0.10), (0.10, 0.13), (0.10, 0.15), (0.062, 0.18), (0.060, 0.22),
           (0.088, 0.34), (0.092, 0.40), (0.070, 0.50), (0.056, 0.55), (0.085, 0.58), (0.085, 0.61), (0.062, 0.63), (0.11, 0.69), (0.20, 0.72), (0, 0.72)],
          (0, 0, 0), "wood", 24)
    lathe([(0, 0.715), (0.55, 0.715), (0.575, 0.725), (0.575, 0.78), (0.56, 0.788), (0, 0.79)], (0, 0, 0), "wood_light", 40, grain="x")
    lathe([(0.560, 0.722), (0.598, 0.724), (0.604, 0.735), (0.604, 0.775), (0.598, 0.788), (0.580, 0.796), (0.564, 0.788)], (0, 0, 0), "brass", 40)

PIECES = [dining_chair, armchair, sofa, bookshelf, exec_desk, office_chair, plant, floor_lamp, coffee_machine, round_table]
