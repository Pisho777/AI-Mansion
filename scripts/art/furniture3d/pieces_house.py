"""The rest of the house: bedrooms, kitchen, library, halls and garden."""
import math
import random

import bmesh
from mathutils import Matrix, Vector

from kit import PARTS, add, box, curve, cushion, handle, lathe, leg, tube
from pieces_office import drawer_block, leaf

FRONT = (-math.pi / 2, 0, 0)  # turns a lathe so its bottom looks to the front


# --------------------------------------------------------------------------- helpers
def ball(loc, r, mat, scale=(1, 1, 1), rot=(0, 0, 0), seg=16):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2), radius=r)
    for v in bm.verts:
        v.co = Vector([v.co[i] * scale[i] for i in range(3)])
    return add(bm, mat, loc, rot)


def slab(outline, z0, z1, mat, r=0.012, loc=(0, 0, 0), rot=(0, 0, 0), grain="x"):
    """Board cut to any outline [(x, y), ...], with round rims."""
    bm = bmesh.new()
    low = bm.faces.new([bm.verts.new((x, y, z0)) for x, y in outline])
    up = bmesh.ops.extrude_face_region(bm, geom=[low])
    for v in up["geom"]:
        if isinstance(v, bmesh.types.BMVert):
            v.co.z = z1
    bm.normal_update()
    rims = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
    bmesh.ops.bevel(bm, geom=rims, offset=r, segments=2, profile=0.5, affect="EDGES")
    return add(bm, mat, loc, rot, grain)


def knob(x, y, z, r=0.018):
    lathe([(0, -r * 1.8), (r * 0.7, -r * 1.65), (r, -r * 1.05), (r * 0.7, -r * 0.4), (r * 0.45, 0)], (x, y, z), "brass", 10, rot=FRONT)


def ring(r, z, thick, mat, seg=32, loc=(0, 0, 0), rot=(0, 0, 0)):
    lathe([(r - thick, z), (r, z - thick), (r + thick, z), (r, z + thick), (r - thick, z)], loc, mat, seg, rot=rot)


def frame(w, h, y, z, t, d, mat, r=0.012):
    """Picture-frame of four boards around (0, z), facing the front."""
    for sx in (-1, 1):
        box((t, d, h - 2 * t + 0.02), (sx * (w - t) / 2, y, z), mat, r, grain="z")
    for sz in (-1, 1):
        box((w, d * 1.06, t), (0, y, z + sz * (h - t) / 2), mat, r)


def cloth(width, z0, z1, folds, amp, mat, x=0.0, y=0.0, pinch=None, rows=16, thick=0.02):
    """Hanging fabric. `pinch` = (height, share of the width kept, side it is pulled to)."""
    bm = bmesh.new()
    n = folds * 6
    grid = []
    for j in range(rows + 1):
        z = z0 + (z1 - z0) * j / rows
        keep, shift = 1.0, 0.0
        if pinch:
            d = (z - pinch[0]) / (z1 - pinch[0] if z > pinch[0] else (pinch[0] - z0) * 1.9)
            k = 1 - min(1, abs(d)) ** 1.5
            keep = 1 - (1 - pinch[1]) * (1 - (1 - k) ** 1.0)
            shift = pinch[2] * width * (1 - keep) / 2
        grid.append([bm.verts.new((x + shift + (i / n - 0.5) * width * keep, y + amp * math.cos(i / n * folds * 2 * math.pi) * (0.55 + 0.45 * keep), z))
                     for i in range(n + 1)])
    faces = [bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])) for a, b in zip(grid, grid[1:]) for i in range(n)]
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    bmesh.ops.solidify(bm, geom=faces, thickness=thick)
    return add(bm, mat)


def flame(x, y, z, h=0.07, mat="flame"):
    r = h * 0.26
    lathe([(0, 0), (r * 0.8, h * 0.12), (r, h * 0.32), (r * 0.55, h * 0.66), (0, h)], (x, y, z), mat, 8)


def candle(x, y, z, h=0.13):
    lathe([(0, -0.03), (0.018, -0.028), (0.05, 0.0), (0.056, 0.012), (0, 0.014)], (x, y, z), "brass", 12)
    lathe([(0, 0.01), (0.019, 0.01), (0.019, h), (0, h + 0.004)], (x, y, z), "linen", 10)
    flame(x, y, z + h + 0.002)


# --------------------------------------------------------------------------- kitchen
def counter(props):
    box((2.02, 0.90, 0.09), (0, 0, 0.05), "wood_dark", 0.01)
    box((2.10, 0.94, 0.78), (0, 0, 0.475), "wood", 0.02)
    box((2.22, 1.06, 0.06), (0, 0, 0.89), "marble", 0.024, 3)
    for sy in (-1, 1):
        for i in range(3):
            cx = (i - 1) * 0.68
            box((0.63, 0.03, 0.15), (cx, sy * 0.475, 0.765), "wood_light", 0.012, grain="x")
            box((0.63, 0.03, 0.53), (cx, sy * 0.475, 0.405), "wood_light", 0.012, grain="z")
            box((0.47, 0.016, 0.38), (cx, sy * 0.492, 0.405), "wood", 0.007, grain="z")
            if sy < 0:
                handle(cx, -0.488, 0.77, 0.17)
                knob(cx + (0.25 if i != 2 else -0.25), -0.488, 0.52)
            else:
                tube([(cx - 0.08, 0.505, 0.768), (cx + 0.08, 0.505, 0.768)], 0.0085, "brass", 8)
    if not props:
        return
    z = 0.92
    lathe([(0, 0), (0.13, 0), (0.142, 0.015), (0.142, 0.13), (0.150, 0.136), (0.142, 0.146), (0, 0.146)], (-0.52, -0.06, z), "copper", 24)
    lathe([(0.140, 0.146), (0.10, 0.168), (0.02, 0.176), (0.018, 0.195), (0.026, 0.205), (0.015, 0.215), (0, 0.216)], (-0.52, -0.06, z), "copper", 24)
    for sx in (-1, 1):
        tube(curve([(-0.52 + sx * 0.138, -0.10, z + 0.11), (-0.52 + sx * 0.185, -0.085, z + 0.115), (-0.52 + sx * 0.185, -0.035, z + 0.115), (-0.52 + sx * 0.138, -0.02, z + 0.11)], 3), 0.009, "brass", 6)
    box((0.42, 0.28, 0.028), (0.32, -0.12, z + 0.014), "wood_light", 0.012)
    for dx, m in ((-0.08, "book_red"), (0.02, "book_red"), (0.11, "leaf_light")):
        ball((0.32 + dx, -0.12 + dx * 0.4, z + 0.062), 0.038, m, (1, 1, 0.9), seg=12)
    lathe([(0, 0), (0.10, 0), (0.17, 0.05), (0.185, 0.085), (0.17, 0.085), (0.10, 0.03), (0, 0.025)], (-0.10, 0.18, z), "blue", 22)
    for k in range(5):
        a = k * 1.257
        ball((-0.10 + 0.085 * math.cos(a), 0.18 + 0.085 * math.sin(a), z + 0.075), 0.045, ("book_yellow", "leather")[k % 2], seg=12)
    ball((-0.10, 0.18, z + 0.115), 0.045, "book_yellow", seg=12)


def kitchen_counter():
    counter(False)


def kitchen_island():
    counter(True)


def storage_shelf():
    """Open shelf for the pantry, laundry and towels: 1.64 x 0.46 x 2.14."""
    small_shelf(False)


def bookcase():
    """Low bookshelf, same body, full of books."""
    small_shelf(True)


def small_shelf(books):
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((0.07, 0.06, 2.08), (sx * 0.775, sy * 0.19, 1.04), "wood", 0.014, grain="z")
        box((0.03, 0.34, 1.90), (sx * 0.775, 0, 1.05), "wood_light", 0.008, grain="z")
    box((1.64, 0.46, 0.06), (0, 0, 2.11), "wood_dark", 0.018)
    box((1.50, 0.02, 1.96), (0, 0.20, 1.07), "wood_dark", 0.006, 1, grain="z")
    levels = [0.12, 0.62, 1.12, 1.62]
    for z in levels:
        box((1.52, 0.42, 0.045), (0, 0, z), "wood_light", 0.012)
    rnd = random.Random(4)
    cols = ["linen", "mint", "pink", "lilac", "cream"]
    for li, z in enumerate(levels):
        top = z + 0.0225
        if books:
            x, last = -0.72, None
            while x < (0.68 if li % 2 else 0.40):
                w, h, d = rnd.uniform(0.045, 0.08), rnd.uniform(0.27, 0.39), rnd.uniform(0.22, 0.27)
                last = rnd.choice([c for c in ("book_red", "book_green", "book_yellow", "blue", "book_purple", "cream") if c != last])
                box((w, d, h), (x + w / 2, -0.02, top + h / 2), last, 0.012, 2, grain="z")
                box((w * 0.7, d * 0.9, 0.006), (x + w / 2, -0.01, top + h + 0.001), "page", 0.002, 1)
                box((w + 0.004, 0.012, 0.022), (x + w / 2, -0.018 - d / 2, top + h * 0.78), "brass", 0.003, 1)
                x += w + 0.004
            if li % 2 == 0:  # a plant or a vase at the end
                lathe([(0, 0), (0.05, 0), (0.075, 0.07), (0.07, 0.12), (0.045, 0.15), (0.055, 0.17), (0, 0.165)], (0.60, -0.02, top), ("mint", "copper")[li // 2], 16)
                for q in range(7):
                    leaf((0.60, -0.02, top + 0.16), q * 0.9, 0.12, 0.06, 1.2 if q % 2 else 0.6, "leaf" if q % 2 else "leaf_light", 0.03)
            continue
        for k in range(3):
            cx = -0.49 + k * 0.49
            kind = (li + k * 2) % 3
            if kind == 0:  # folded towels
                h = top
                for t in range(4):
                    cushion((0.36, 0.30, 0.075), (cx, -0.02, h + 0.0375), cols[(t + k + li) % 5], 0.034, 0.004, n=2)
                    h += 0.073
            elif kind == 1:  # basket
                lathe([(0, 0), (0.15, 0), (0.165, 0.02), (0.19, 0.20), (0.20, 0.215), (0.19, 0.232), (0.175, 0.22), (0.15, 0.06), (0, 0.05)], (cx, -0.01, top), "sand", 18, scale=(1, 0.86))
                for r in (0.07, 0.13):
                    lathe([(0.168 + r * 0.12, r - 0.012), (0.182 + r * 0.12, r), (0.168 + r * 0.12, r + 0.012)], (cx, -0.01, top), "leather", 18, scale=(1, 0.86))
                cushion((0.27, 0.23, 0.10), (cx, -0.01, top + 0.20), cols[rnd.randrange(5)], 0.045, 0.02, n=2)
            else:  # jars
                for q, c in enumerate(("cream", "copper", "mint")):
                    x = cx - 0.13 + q * 0.13
                    h = 0.17 + 0.05 * ((q + li) % 2)
                    lathe([(0, 0), (0.048, 0), (0.056, 0.012), (0.056, h - 0.03), (0.042, h), (0, h)], (x, -0.02, top), c, 14)
                    lathe([(0, h - 0.004), (0.047, h - 0.004), (0.050, h + 0.012), (0.042, h + 0.028), (0, h + 0.03)], (x, -0.02, top), "wood_dark", 14)


# --------------------------------------------------------------------------- bedroom and desks
def wardrobe():
    box((1.60, 0.42, 0.10), (0, 0.01, 0.05), "wood_dark", 0.016)
    box((1.56, 0.40, 1.92), (0, 0.02, 1.05), "wood", 0.018, grain="z")
    box((1.64, 0.46, 0.07), (0, 0, 2.03), "wood_dark", 0.024, 3)
    box((1.58, 0.43, 0.025), (0, 0, 1.985), "brass", 0.008)
    tube(curve([(-0.72, 0.0, 2.065), (-0.35, 0.0, 2.085), (0, 0.0, 2.115), (0.35, 0.0, 2.085), (0.72, 0.0, 2.065)], 4), 0.024, "wood_dark", 8)
    for sx in (-1, 1):
        box((0.735, 0.035, 1.38), (sx * 0.385, -0.19, 1.25), "wood_light", 0.014, grain="z")
        box((0.735, 0.035, 0.34), (sx * 0.385, -0.19, 0.31), "wood_light", 0.014, grain="x")
        handle(sx * 0.385, -0.208, 0.33, 0.18)
        for z, h in ((1.56, 0.62), (0.88, 0.52)):
            box((0.56, 0.018, h), (sx * 0.385, -0.207, z), "wood", 0.008, grain="z")
        tube([(sx * 0.055, -0.21, 1.16), (sx * 0.055, -0.235, 1.18), (sx * 0.055, -0.235, 1.32), (sx * 0.055, -0.21, 1.34)], 0.009, "brass", 8)


def tall(piece):
    """The same piece at the size of the tall bookshelf (2.10 x 0.54 x 2.72)."""
    first = len(PARTS)
    piece()
    for o in PARTS[first:]:
        o.data.transform(Matrix.Diagonal((1.28, 1.15, 1.27, 1.0)))


def wardrobe_tall():
    tall(wardrobe)


def storage_tall():
    tall(storage_shelf)


def desk():
    box((1.60, 0.80, 0.055), (0, 0, 0.7525), "wood_light", 0.022, 3)
    box((1.50, 0.72, 0.03), (0, 0, 0.715), "wood_dark", 0.01)
    drawer_block(0.54, 0.42, 0.66, 0.09, 0.70, -0.34, 3)
    box((1.05, 0.62, 0.09), (-0.21, 0.0, 0.66), "wood", 0.014)
    for x in (-0.69, 0.37, 0.71):
        for sy in (-1, 1):
            if x < 0:
                leg(x, sy * 0.30, 0.70, 0.062, splay=0.02)
            else:
                leg(x, sy * 0.27, 0.10, 0.06, splay=0.0)
    box((0.62, 0.03, 0.075), (-0.30, -0.312, 0.66), "wood_light", 0.012)
    handle(-0.30, -0.328, 0.665, 0.14)
    box((1.02, 0.03, 0.34), (-0.20, 0.27, 0.50), "wood", 0.01)


def vanity():
    y = 0.02
    box((1.24, 0.50, 0.045), (0, y, 0.7775), "wood", 0.02, 3)
    box((1.16, 0.44, 0.15), (0, y, 0.685), "cream", 0.018)
    box((1.18, 0.46, 0.018), (0, y, 0.612), "brass", 0.007)
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.53, y + sy * 0.18, 0.62, 0.055, "cream", splay=0.015)
    for i in range(3):
        cx = (i - 1) * 0.375
        box((0.345, 0.022, 0.115), (cx, y - 0.225, 0.69), "linen", 0.01)
        knob(cx, y - 0.235, 0.69, 0.014)
    # oval mirror, tilted back a little
    turn = (math.pi / 2 - 0.10, 0, 0)
    c = (0, 0.19, 1.18)
    lathe([(0.262, -0.018), (0.298, -0.024), (0.312, 0.0), (0.298, 0.024), (0.262, 0.018), (0.262, -0.018)], c, "brass", 32, rot=turn, scale=(0.86, 1.05))
    lathe([(0, 0.004), (0.272, 0.004), (0.272, -0.012), (0, -0.012)], c, "mirror", 32, rot=turn, scale=(0.86, 1.05))
    for sx in (-1, 1):
        lathe([(0, 0), (0.030, 0), (0.030, 0.015), (0.014, 0.035), (0.014, 0.36), (0.024, 0.38), (0.024, 0.40), (0.010, 0.42), (0, 0.43)], (sx * 0.325, 0.20, 0.80), "brass", 10)
        tube([(sx * 0.325, 0.20, 1.17), (sx * 0.262, 0.19, 1.18)], 0.010, "brass", 8)
    ball((0, 0.16, 1.51), 0.030, "brass", (1.3, 0.7, 1))
    # bottles and a brush tray
    for x, r, h, m in ((-0.46, 0.030, 0.10, "pink"), (-0.38, 0.024, 0.14, "lilac"), (0.43, 0.034, 0.08, "mint")):
        lathe([(0, 0), (r, 0), (r * 1.1, h * 0.3), (r * 0.9, h * 0.7), (r * 0.4, h * 0.8), (r * 0.4, h), (0, h)], (x, 0.02, 0.80), m, 12)
        ball((x, 0.02, 0.80 + h + 0.008), r * 0.55, "brass", seg=8)
    # stool
    sy0 = -0.44
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.155, sy0 + sy * 0.125, 0.37, 0.042, "cream", splay=0.015)
    box((0.40, 0.34, 0.05), (0, sy0, 0.375), "cream", 0.014)
    box((0.41, 0.35, 0.014), (0, sy0, 0.402), "brass", 0.006)
    cushion((0.40, 0.34, 0.085), (0, sy0, 0.440), "red", 0.038, 0.012)


def bedding(w, y0, y1, z, cover, trim, n_pillows=2):
    """Mattress, turned-down cover and pillows; head at y1."""
    L = y1 - y0
    cy = (y0 + y1) / 2
    cushion((w, L, 0.22), (0, cy, z + 0.11), "linen", 0.07, 0.01)
    cushion((w + 0.05, L * 0.66, 0.27), (0, y0 + L * 0.33 - 0.015, z + 0.115), cover, 0.085, 0.022, n=6)
    cushion((w + 0.06, 0.17, 0.275), (0, y0 + L * 0.66 - 0.05, z + 0.12), trim, 0.075, 0.012)
    pw = w / n_pillows - 0.05
    for i in range(n_pillows):
        x = (i - (n_pillows - 1) / 2) * (pw + 0.04)
        cushion((pw, 0.36, 0.13), (x, y1 - 0.24, z + 0.275), "linen", 0.062, 0.035, rot=(0.22, 0, 0))


def bed():
    for sx in (-1, 1):
        lathe([(0, 0), (0.05, 0), (0.058, 0.03), (0.046, 0.07), (0.040, 0.12), (0, 0.12)], (sx * 0.62, -0.95, 0), "wood_dark", 12)
        lathe([(0, 0), (0.05, 0), (0.058, 0.03), (0.046, 0.07), (0.040, 0.12), (0, 0.12)], (sx * 0.62, 0.93, 0), "wood_dark", 12)
        box((0.05, 1.92, 0.20), (sx * 0.67, 0, 0.22), "wood", 0.016)
    box((1.32, 1.90, 0.10), (0, 0, 0.23), "wood_dark", 0.01)
    bedding(1.28, -0.92, 0.94, 0.27, "lilac", "linen")
    # curved head and foot boards
    for y, z1, rise in ((0.985, 0.90, 0.06), (-0.985, 0.50, 0.03)):
        pts = [(-0.70, 0.10)] + [(x, z1 + rise * math.cos(x / 0.70 * math.pi / 2)) for x in [-0.70 + 0.1 * k for k in range(15)]] + [(0.70, 0.10)]
        slab([(x, z) for x, z in pts], -0.03, 0.03, "wood", 0.014, loc=(0, y, 0), rot=(math.pi / 2, 0, 0))
        tube([(p[0] * 1.01, y, p[1] + 0.004) for p in pts[1:-1]], 0.030, "wood_light", 8)
        for sx in (-1, 1):
            ball((sx * 0.70, y, z1 + 0.030), 0.040, "brass", seg=12)
    box((1.10, 0.02, 0.24), (0, 0.948, 0.74), "wood_light", 0.009)


def bed_canopy():
    box((1.74, 2.22, 0.24), (0, 0, 0.27), "wood", 0.02)
    box((1.77, 2.25, 0.025), (0, 0, 0.375), "brass", 0.008)
    bedding(1.62, -1.02, 0.98, 0.38, "red", "gold_cloth")
    cushion((0.95, 0.17, 0.17), (0, 0.50, 0.72), "gold_cloth", 0.08, 0.004)
    # head board, padded
    pts = [(-0.80, 0.30)] + [(x, 1.24 + 0.14 * math.cos(x / 0.80 * math.pi / 2)) for x in [-0.80 + 0.1 * k for k in range(17)]] + [(0.80, 0.30)]
    slab(pts, -0.035, 0.035, "wood", 0.014, loc=(0, 1.075, 0), rot=(math.pi / 2, 0, 0))
    for i in range(4):
        cushion((0.35, 0.07, 0.62), (-0.54 + i * 0.36, 1.025, 0.92), "red", 0.034, 0.014, axis="y")
    box((1.70, 0.06, 0.40), (0, -1.09, 0.44), "wood", 0.02)
    tube([(-0.85, -1.09, 0.645), (0.85, -1.09, 0.645)], 0.026, "wood_light", 8)
    # four posts, open top so the bed is seen from above
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 0.85, sy * 1.09
            lathe([(0, 0), (0.055, 0), (0.060, 0.03), (0.050, 0.10), (0.050, 0.62), (0.062, 0.65), (0.062, 0.68), (0.036, 0.74), (0.034, 1.30), (0.042, 1.70),
                   (0.032, 2.20), (0.045, 2.24), (0.045, 2.33), (0, 2.33)], (x, y, 0), "wood", 14)
            lathe([(0, 0), (0.03, 0), (0.038, 0.03), (0.026, 0.065), (0.010, 0.085), (0, 0.10)], (x, y, 2.33), "brass", 12)
            ring(0.075, 1.12, 0.014, "brass", 14, loc=(x - sx * 0.02, y - sy * 0.02, 0))
            # gathered curtain around the post
            prof = [(0.105, 0.62), (0.095, 0.85), (0.058, 1.12), (0.085, 1.40), (0.110, 1.90), (0.105, 2.24)]
            bm = bmesh.new()
            seg = 40
            rows = [[bm.verts.new((r * (1 + 0.16 * math.cos(t * 8)) * math.cos(t), r * (1 + 0.16 * math.cos(t * 8)) * math.sin(t), z))
                     for t in (2 * math.pi * i / seg for i in range(seg))] for r, z in prof]
            for a, b in zip(rows, rows[1:]):
                for i in range(seg):
                    bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
            bm.faces.new(rows[0][::-1])
            bm.faces.new(rows[-1])
            add(bm, "linen", (x - sx * 0.02, y - sy * 0.02, 0))
        box((0.06, 2.20, 0.09), (sx * 0.85, 0, 2.285), "wood", 0.016)
    for sy in (-1, 1):
        box((1.70, 0.06, 0.09), (0, sy * 1.09, 2.285), "wood", 0.016)
    # swags between the posts
    def swag(p, q, drop):
        p, q = Vector(p), Vector(q)
        for k, (d, r) in enumerate(((drop, 0.040), (drop * 0.62, 0.036), (drop * 0.28, 0.032))):
            tube([p.lerp(q, t / 10) - Vector((0, 0, d * 4 * (t / 10) * (1 - t / 10))) for t in range(11)], [r * (0.6 + 1.6 * (t / 10) * (1 - t / 10)) for t in range(11)], "linen", 8)
    for sy in (-1, 1):
        for a, b in ((-0.80, 0.0), (0.0, 0.80)):
            swag((a, sy * 1.09, 2.235), (b, sy * 1.09, 2.235), 0.15)
    for sx in (-1, 1):
        for a, b in ((-1.04, 0.0), (0.0, 1.04)):
            swag((sx * 0.85, a, 2.235), (sx * 0.85, b, 2.235), 0.15)


# --------------------------------------------------------------------------- seats
def loveseat():
    """Light sofa: 2.00 x 0.84 x 0.91."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.86, sy * 0.33, 0.12, 0.07, cap=False, splay=0.02)
        cushion((0.22, 0.82, 0.48), (sx * 0.89, 0, 0.40), "mint", 0.10, 0.012, axis="x")
    box((1.86, 0.78, 0.20), (0, 0, 0.21), "mint", 0.05, 3)
    for sx in (-1, 1):
        cushion((0.775, 0.62, 0.17), (sx * 0.39, -0.085, 0.385), "mint", 0.07, 0.014)
        cushion((0.775, 0.20, 0.44), (sx * 0.39, 0.215, 0.655), "mint", 0.09, 0.03, rot=(-0.14, 0, 0), axis="y")
        cushion((0.30, 0.13, 0.30), (sx * 0.60, 0.02, 0.605), "gold_cloth", 0.062, 0.035, rot=(-0.32, 0, sx * -0.35), axis="y", n=3)
    cushion((1.80, 0.17, 0.60), (0, 0.335, 0.57), "mint", 0.08, 0.004, axis="y")


def bar_stool():
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.155, sy * 0.155, 0.44, 0.044, splay=0.035)
    for sx in (-1, 1):
        tube([(sx * 0.178, -0.178, 0.16), (sx * 0.178, 0.178, 0.16)], 0.011, "brass", 8)
        tube([(-0.178, sx * 0.178, 0.16), (0.178, sx * 0.178, 0.16)], 0.011, "brass", 8)
    lathe([(0, 0.415), (0.20, 0.415), (0.215, 0.43), (0.215, 0.455), (0, 0.46)], (0, 0, 0), "wood", 24)
    lathe([(0, 0.45), (0.205, 0.45), (0.232, 0.468), (0.236, 0.49), (0.215, 0.516), (0.12, 0.526), (0, 0.528)], (0, 0, 0), "red", 24)
    ring(0.226, 0.455, 0.008, "brass", 24)
    # low curved back
    arc = [math.radians(a) for a in range(25, 156, 13)]
    for x in (0.12, -0.12):
        tube([(x, 0.180, 0.44), (x * 1.05, 0.205, 0.62), (x * 1.05, 0.215, 0.80)], 0.013, "wood", 8)
    tube([(0.235 * math.cos(a), 0.235 * math.sin(a), 0.80) for a in arc], [0.020] + [0.044] * (len(arc) - 2) + [0.020], "red", 10)


def hall_bench():
    """Padded bench for halls and dressing rooms: 1.50 x 0.48, seat at 0.47."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg(sx * 0.64, sy * 0.165, 0.34, 0.06, splay=0.02)
        box((0.045, 0.30, 0.045), (sx * 0.655, 0, 0.13), "wood", 0.012)
        lathe([(0, -0.225), (0.045, -0.225), (0.060, -0.21), (0.060, 0.21), (0.045, 0.225), (0, 0.225)], (sx * 0.675, 0, 0.505), "red", 14, rot=FRONT)
        for sy in (-1, 1):
            ball((sx * 0.675, sy * 0.226, 0.505), 0.022, "brass", (1, 0.5, 1), seg=10)
    tube([(-0.65, 0, 0.13), (0.65, 0, 0.13)], 0.016, "wood", 8)
    box((1.44, 0.44, 0.07), (0, 0, 0.355), "wood", 0.018)
    box((1.45, 0.45, 0.016), (0, 0, 0.388), "brass", 0.006)
    cushion((1.42, 0.45, 0.085), (0, 0, 0.422), "red", 0.036, 0.008)


def garden_bench():
    for sx in (-1, 1):
        x = sx * 0.64
        tube(curve([(x, -0.215, 0.0), (x, -0.19, 0.20), (x, -0.205, 0.43)], 4), 0.022, "iron", 8)
        tube(curve([(x, 0.235, 0.0), (x, 0.17, 0.22), (x, 0.185, 0.46), (x, 0.225, 0.70), (x, 0.245, 0.92)], 4), 0.022, "iron", 8)
        tube([(x, -0.205, 0.425), (x, 0.185, 0.425)], 0.020, "iron", 8)
        tube(curve([(x, -0.20, 0.42), (x, -0.235, 0.56), (x, -0.19, 0.645), (x, 0.0, 0.655), (x, 0.205, 0.64)], 4), 0.018, "iron", 8)
        tube(curve([(x, -0.17, 0.12), (x, 0.0, 0.20), (x, 0.17, 0.12)], 5), 0.013, "iron", 8)
    for i in range(4):
        box((1.50, 0.095, 0.032), (0, -0.168 + i * 0.106, 0.456), "wood_light", 0.011)
    for i in range(3):
        z = 0.60 + i * 0.13
        box((1.50, 0.028, 0.105), (0, 0.178 + i * 0.022, z), "wood_light", 0.011, rot=(-0.15, 0, 0))


# --------------------------------------------------------------------------- tables
def long_table(dressed):
    box((3.62, 1.37, 0.055), (0, 0, 0.7525), "wood", 0.024, 3)
    box((3.50, 1.25, 0.03), (0, 0, 0.712), "wood_dark", 0.01)
    box((3.56, 1.31, 0.014), (0, 0, 0.728), "brass", 0.005)
    for sx in (-1, 1):
        x = sx * 1.12
        lathe([(0, 0.09), (0.13, 0.09), (0.15, 0.14), (0.10, 0.20), (0.075, 0.26), (0.115, 0.40), (0.115, 0.47), (0.075, 0.56), (0.10, 0.62), (0.19, 0.69), (0, 0.70)], (x, 0, 0), "wood", 20)
        box((0.24, 0.98, 0.08), (x, 0, 0.09), "wood_dark", 0.025, 3)
        for sy in (-1, 1):
            lathe([(0, 0), (0.07, 0), (0.08, 0.02), (0.06, 0.06), (0, 0.06)], (x, sy * 0.42, 0), "brass", 14)
    box((2.10, 0.07, 0.10), (0, 0, 0.30), "wood_dark", 0.02)
    z = 0.78
    if not dressed:
        box((2.60, 0.46, 0.008), (0, 0, z + 0.003), "green", 0.003, 1)
        box((2.66, 0.52, 0.006), (0, 0, z + 0.001), "brass", 0.002, 1)
        for i in range(4):
            for sy in (-1, 1):
                cx = -1.2 + i * 0.8
                box((0.24, 0.31, 0.006), (cx, sy * 0.46, z + 0.004), "linen", 0.002, 1, rot=(0, 0, 0.06 * (-1) ** i))
                tube([(cx + 0.16, sy * 0.46 - 0.06, z + 0.008), (cx + 0.165, sy * 0.46 + 0.08, z + 0.008)], 0.006, "blue", 6)
        return
    box((2.90, 0.40, 0.010), (0, 0, z + 0.004), "red", 0.004, 1)
    for sy in (-1, 1):
        box((2.90, 0.022, 0.013), (0, sy * 0.19, z + 0.005), "brass", 0.004, 1)
    for i in range(4):
        for sy in (-1, 1):
            cx = -1.2 + i * 0.8
            lathe([(0, 0), (0.10, 0), (0.135, 0.010), (0.138, 0.016), (0, 0.010)], (cx, sy * 0.45, z), "brass", 22)
            lathe([(0, 0.012), (0.07, 0.012), (0.112, 0.024), (0.108, 0.029), (0.066, 0.018), (0, 0.018)], (cx, sy * 0.45, z), "white", 22)
            lathe([(0, 0), (0.026, 0), (0.026, 0.004), (0.005, 0.012), (0.005, 0.055), (0.028, 0.075), (0.033, 0.11), (0.026, 0.135), (0.022, 0.13), (0, 0.09)],
                  (cx + 0.19, sy * 0.36, z), "mirror", 12)
    for x in (-0.62, 0.62):
        lathe([(0, 0), (0.08, 0), (0.086, 0.012), (0.03, 0.03), (0.016, 0.06), (0.028, 0.12), (0.014, 0.16), (0.014, 0.26), (0, 0.26)], (x, 0, z), "brass", 14)
        tube(curve([(x - 0.13, 0, z + 0.235), (x - 0.10, 0, z + 0.175), (x, 0, z + 0.15), (x + 0.10, 0, z + 0.175), (x + 0.13, 0, z + 0.235)], 4), 0.009, "brass", 8)
        for dx in (-0.13, 0, 0.13):
            candle(x + dx, 0, z + 0.255, 0.085)


def dining_table():
    long_table(True)


def meeting_table():
    long_table(False)


# --------------------------------------------------------------------------- pianos, library
def keys(x0, x1, y, z, depth):
    """White and black keys; the front looks to -Y."""
    n = 28
    w = (x1 - x0) / n
    box((x1 - x0, depth, 0.016), ((x0 + x1) / 2, y, z), "white", 0.005, 1)
    for i in range(1, n):
        x = x0 + i * w
        if i % 7 not in (0, 3):
            box((w * 0.55, depth * 0.60, 0.018), (x, y + depth * 0.19, z + 0.013), "black", 0.004, 1)
        else:
            box((0.0035, depth * 0.98, 0.003), (x, y, z + 0.008), "metal", 0.001, 1)


def piano():
    box((1.50, 0.46, 0.08), (0, 0.12, 0.05), "black", 0.016)
    box((1.46, 0.42, 1.00), (0, 0.13, 0.56), "black", 0.018)
    box((1.50, 0.50, 0.045), (0, 0.11, 1.0925), "black", 0.018, 3)
    box((1.48, 0.33, 0.10), (0, -0.245, 0.645), "black", 0.02)
    keys(-0.64, 0.64, -0.305, 0.708, 0.17)
    box((1.34, 0.03, 0.045), (0, -0.20, 0.725), "red", 0.008)
    for sx in (-1, 1):
        box((0.09, 0.32, 0.11), (sx * 0.695, -0.245, 0.735), "black", 0.03, 3)
        leg(sx * 0.66, -0.34, 0.60, 0.085, "black", splay=0.0)
        box((0.56, 0.016, 0.34), (sx * 0.34, -0.084, 0.92), "wood_dark", 0.007)
        tube(curve([(sx * 0.60, -0.10, 0.90), (sx * 0.60, -0.17, 0.90), (sx * 0.60, -0.17, 0.93)], 3), 0.008, "brass", 6)
        candle(sx * 0.60, -0.17, 0.955, 0.09)
    box((1.20, 0.016, 0.34), (0, -0.084, 0.34), "wood_dark", 0.007)
    box((0.62, 0.020, 0.025), (0, -0.125, 0.80), "black", 0.006)
    for sx in (-1, 1):
        box((0.19, 0.006, 0.25), (sx * 0.098, -0.108, 0.935), "linen", 0.002, 1, rot=(-0.10, 0, 0))
        for k in range(4):
            box((0.15, 0.003, 0.006), (sx * 0.098, -0.117 + 0.0045 * k, 0.86 + k * 0.045), "glass", 0.001, 1, rot=(-0.10, 0, 0))
    for dx in (-0.09, 0, 0.09):
        tube([(dx, -0.10, 0.07), (dx, -0.165, 0.055), (dx, -0.185, 0.045)], [0.011, 0.013, 0.018], "brass", 8)


def grand_outline(s=1.0, front=-0.52):
    pts = [(-0.76, front), (0.76, front), (0.76, 0.02)]
    pts += [(p.x, p.y) for p in curve([(0.76, 0.02, 0), (0.70, 0.30, 0), (0.42, 0.52, 0), (0.24, 0.80, 0), (-0.02, 0.98, 0), (-0.36, 1.02, 0), (-0.62, 0.94, 0), (-0.76, 0.72, 0)], 4)][1:]
    cx, cy = -0.05, 0.15
    return [(cx + (x - cx) * s, cy + (y - cy) * s) for x, y in pts]


def grand_piano():
    slab(grand_outline(), 0.60, 0.90, "black", 0.018)
    slab(grand_outline(0.93, -0.50), 0.895, 0.906, "leather", 0.003)
    slab(grand_outline(0.80, -0.36), 0.904, 0.914, "brass", 0.003)
    for i in range(13):  # strings
        x = -0.58 + i * 0.085
        y1 = 0.82 - max(0, x + 0.20) * 0.95
        tube([(x, -0.26, 0.922), (x * 0.96 - 0.01, y1, 0.922)], 0.0035, "metal", 4)
    box((1.34, 0.10, 0.035), (0, -0.30, 0.925), "wood_dark", 0.01)
    # keyboard
    box((1.52, 0.40, 0.12), (0, -0.70, 0.66), "black", 0.02)
    keys(-0.64, 0.64, -0.755, 0.735, 0.19)
    box((1.34, 0.03, 0.04), (0, -0.645, 0.75), "red", 0.008)
    for sx in (-1, 1):
        box((0.11, 0.42, 0.17), (sx * 0.705, -0.69, 0.775), "black", 0.035, 3)
    box((1.34, 0.13, 0.15), (0, -0.565, 0.82), "black", 0.02)
    # music stand
    box((0.66, 0.022, 0.24), (0, -0.40, 1.03), "black", 0.01, rot=(-0.22, 0, 0))
    for sx in (-1, 1):
        box((0.19, 0.008, 0.23), (sx * 0.10, -0.422, 1.035), "linen", 0.002, 1, rot=(-0.22, 0, 0))
    # lid, open to the right side
    a = math.radians(-33)
    hinge = (-0.76, 0, 0.915)
    pts = [(x + 0.76, y) for x, y in grand_outline(1.01, -0.36)]
    slab(pts, 0, 0.028, "black", 0.010, loc=hinge, rot=(0, a, 0))
    tube([(0.55, 0.16, 0.90), (0.32, 0.16, 0.92 + (0.32 + 0.76) * math.tan(-a))], 0.012, "brass", 8)
    for x, y in ((-0.62, -0.62), (0.62, -0.62), (-0.30, 0.72)):
        lathe([(0, 0), (0.022, 0), (0.030, 0.02), (0.030, 0.045), (0.022, 0.06)], (x, y, 0), "brass", 12)
        lathe([(0.026, 0.05), (0.034, 0.12), (0.052, 0.42), (0.040, 0.45), (0.062, 0.49), (0.070, 0.61), (0, 0.61)], (x, y, 0), "black", 14)
    for sx in (-1, 1):
        tube([(sx * 0.08, -0.45, 0.61), (sx * 0.08, -0.45, 0.10)], 0.012, "black", 8)
    box((0.26, 0.10, 0.05), (0, -0.45, 0.10), "black", 0.012)
    for dx in (-0.07, 0, 0.07):
        tube([(dx, -0.48, 0.09), (dx, -0.55, 0.075), (dx, -0.57, 0.07)], [0.009, 0.011, 0.015], "brass", 8)


def library_ladder():
    def at(z):
        return -0.27 + 0.545 * z / 2.42
    for sx in (-1, 1):
        box((0.038, 0.085, 2.46), (sx * 0.23, 0.0, 1.245), "wood", 0.012, rot=(-0.2215, 0, 0), grain="z")
        lathe([(0, -0.016), (0.030, -0.016), (0.038, -0.008), (0.038, 0.008), (0.030, 0.016), (0, 0.016)], (sx * 0.23, -0.262, 0.038), "brass", 14, rot=(0, math.pi / 2, 0))
        tube(curve([(sx * 0.23, 0.245, 2.40), (sx * 0.23, 0.255, 2.50), (sx * 0.23, 0.295, 2.515), (sx * 0.23, 0.315, 2.44)], 4), 0.013, "brass", 8)
    for i in range(8):
        z = 0.38 + i * 0.27
        box((0.44, 0.11, 0.030), (0, at(z), z), "wood_light", 0.010)
        box((0.40, 0.012, 0.018), (0, at(z) - 0.054, z), "brass", 0.004, 1)


def globe():
    for k in range(3):
        a = math.radians(90 + 120 * k + 180)
        c, s = math.cos(a), math.sin(a)
        tube(curve([(c * 0.03, s * 0.03, 0.30), (c * 0.10, s * 0.10, 0.22), (c * 0.20, s * 0.20, 0.10), (c * 0.265, s * 0.265, 0.045)], 4), [0.032 - 0.0010 * i for i in range(13)], "wood", 10)
        ball((c * 0.268, s * 0.268, 0.030), 0.030, "brass", seg=12)
        tube(curve([(c * 0.03, s * 0.03, 0.46), (c * 0.16, s * 0.16, 0.52), (c * 0.25, s * 0.25, 0.63), (c * 0.292, s * 0.292, 0.73)], 4), 0.019, "wood", 8)
    lathe([(0, 0.18), (0.035, 0.19), (0.060, 0.24), (0.060, 0.30), (0.034, 0.34), (0.050, 0.42), (0.050, 0.47), (0.02, 0.50), (0, 0.50)], (0, 0, 0), "wood", 16)
    lathe([(0.262, 0.735), (0.322, 0.735), (0.328, 0.745), (0.322, 0.760), (0.262, 0.760), (0.262, 0.735)], (0, 0, 0), "wood_light", 36)
    ring(0.318, 0.762, 0.007, "brass", 36)
    c = Vector((0, 0, 0.78))
    R = 0.225
    ball(c, R, "sea", seg=32)
    # land: patches laid on the ball
    rnd = random.Random(3)
    for lon, lat, size in ((-100, 28, 0.55), (-70, -18, 0.42), (15, 10, 0.55), (75, 35, 0.70), (135, -25, 0.32), (190, 48, 0.40), (-20, 66, 0.26), (225, 5, 0.25)):
        lo, la = math.radians(lon), math.radians(lat)
        d = Vector((math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)))
        u = d.orthogonal().normalized()
        v = d.cross(u)
        bm = bmesh.new()
        n = 20
        wob = [rnd.uniform(0.72, 1.15) for _ in range(n)]
        wob = [(wob[i - 1] + wob[i] * 2 + wob[(i + 1) % n]) / 4 for i in range(n)]
        mid = bm.verts.new(d * (R + 0.007))
        prev = None
        for q, h in ((0.35, 0.007), (0.7, 0.007), (0.95, 0.006), (1.0, -0.004)):
            row = [bm.verts.new((d + (u * math.cos(t) + v * math.sin(t)) * math.tan(size * 0.5 * q * wob[i])).normalized() * (R + h))
                   for i, t in ((i, 2 * math.pi * i / n) for i in range(n))]
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((mid, row[i], row[j]) if prev is None else (prev[i], row[i], row[j], prev[j]))
            prev = row
        add(bm, "leaf_light" if lat < 60 else "linen", c)
    ring(0.250, 0, 0.011, "brass", 40, loc=c, rot=(math.pi / 2, 0.35, 0))
    for s in (-1, 1):
        ball(c + Vector((math.sin(0.35) * 0.262 * s, 0, math.cos(0.35) * 0.262 * s)), 0.020, "brass", seg=10)


# --------------------------------------------------------------------------- walls and halls
def picture(kind):
    """1.35 x 1.03, hangs on the wall: the back is at y = 0.045."""
    z = 0.50
    box((1.24, 0.03, 0.90), (0, 0.028, z), "wood_dark", 0.006, 1)
    frame(1.34, 1.00, 0.0, z, 0.115, 0.085, "brass", 0.028)
    frame(1.14, 0.80, -0.012, z, 0.028, 0.07, "gold_cloth", 0.010)
    for sx in (-1, 1):
        for sz in (-1, 1):
            ball((sx * 0.61, -0.045, z + sz * 0.44), 0.052, "brass", (1, 0.45, 1), seg=14)
    ball((0, -0.045, z + 0.455), 0.075, "brass", (1.5, 0.4, 0.8), seg=16)
    w, h = 1.08, 0.74
    y = 0.008
    x0, z0 = -w / 2, z - h / 2

    def layer(pts, k, mat):  # painted layer: outline in 0..1 of the canvas
        slab([(x0 + px * w, z0 + pz * h) for px, pz in pts], 0, 0.006, mat, 0.001, loc=(0, y - 0.0035 * k, 0), rot=(math.pi / 2, 0, 0))

    def hills(base, amp, waves, phase, k, mat, step=24):
        layer([(0, 0), (1, 0)] + [(1 - i / step, base + amp * math.sin((1 - i / step) * waves + phase)) for i in range(step + 1)], k, mat)

    def spot(px, pz, r, k, mat, sq=1.0, n=18):
        layer([(px + r * math.cos(2 * math.pi * i / n) * h / w, pz + r * sq * math.sin(2 * math.pi * i / n)) for i in range(n)], k, mat)

    if kind == "flowers":
        layer([(0, 0), (1, 0), (1, 1), (0, 1)], 0, "cream")
        layer([(0, 0), (1, 0), (1, 0.22), (0, 0.22)], 1, "wood_light")
        layer([(0.41, 0.12), (0.59, 0.12), (0.64, 0.30), (0.56, 0.44), (0.57, 0.48), (0.43, 0.48), (0.44, 0.44), (0.36, 0.30)], 2, "blue")
        rnd = random.Random(8)
        for i in range(16):
            a = rnd.uniform(0.1, math.pi - 0.1)
            r = rnd.uniform(0.10, 0.36)
            spot(0.5 + r * math.cos(a) * 0.8, 0.50 + r * math.sin(a), 0.075, 3, "leaf" if i % 2 else "leaf_light", 0.7, 12)
        for i, (px, pz) in enumerate(((0.36, 0.58), (0.50, 0.62), (0.64, 0.57), (0.42, 0.74), (0.58, 0.76), (0.50, 0.87), (0.30, 0.70), (0.70, 0.70))):
            spot(px, pz, 0.085, 4, ("pink", "gold_cloth", "red", "lilac")[i % 4], 1, 12)
            spot(px, pz, 0.030, 5, ("gold_cloth", "red")[i % 2], 1, 8)
        return
    layer([(0, 0), (1, 0), (1, 1), (0, 1)], 0, "sky")
    spot(0.74, 0.76, 0.095, 1, "sun")
    for px, pz, r in ((0.20, 0.80, 0.07), (0.28, 0.82, 0.09), (0.37, 0.79, 0.065), (0.55, 0.90, 0.05), (0.61, 0.89, 0.04)):
        spot(px, pz, r, 1, "linen", 0.6)
    if kind == "sea":
        layer([(0, 0), (1, 0), (1, 0.52), (0, 0.52)], 2, "sea")
        hills(0.30, 0.015, 22, 0, 3, "sky")
        hills(0.27, 0.015, 22, 0, 4, "sea")
        hills(0.12, 0.05, 3.2, 0.5, 5, "sand")
        layer([(0.36, 0.44), (0.60, 0.44), (0.56, 0.36), (0.40, 0.36)], 5, "wood_dark")
        layer([(0.475, 0.46), (0.475, 0.80), (0.36, 0.47)], 5, "linen")
        layer([(0.49, 0.46), (0.60, 0.47), (0.49, 0.74)], 5, "red")
    else:
        layer([(0, 0.30), (1, 0.30), (1, 0.50), (0.84, 0.62), (0.70, 0.46), (0.48, 0.74), (0.30, 0.50), (0.16, 0.62), (0, 0.44)], 2, "mount")
        hills(0.36, 0.05, 5.0, 0.4, 3, "leaf")
        hills(0.24, 0.05, 4.2, 2.2, 4, "leaf_light")
        layer([(0.44, 0), (0.62, 0), (0.545, 0.12), (0.60, 0.20), (0.57, 0.20), (0.50, 0.12)], 5, "sand")
        for px, pz, s in ((0.14, 0.20, 1.0), (0.22, 0.16, 1.2), (0.84, 0.18, 1.1)):
            layer([(px - 0.04 * s, pz), (px + 0.04 * s, pz), (px + 0.018 * s, pz + 0.2 * s), (px, pz + 0.30 * s), (px - 0.018 * s, pz + 0.2 * s)], 6, "leaf")


def painting():
    picture("hills")


def painting_sea():
    picture("sea")


def painting_flowers():
    picture("flowers")


def curtain():
    for sx in (-1, 1):
        cloth(0.72, 0.0, 2.30, 6, 0.036, "red", x=sx * 0.45, y=-0.01, pinch=(0.95, 0.50, sx), rows=20)
        ring(0.170, 0.95, 0.020, "brass", 20, loc=(sx * 0.632, -0.01, 0))
        lathe([(0, 0), (0.030, 0.01), (0.022, 0.10), (0.012, 0.115), (0.020, 0.135), (0, 0.15)], (sx * 0.50, -0.115, 0.79), "brass", 10)
    tube([(-0.84, 0, 2.335), (0.84, 0, 2.335)], 0.022, "brass", 10)
    for sx in (-1, 1):
        ball((sx * 0.850, 0, 2.335), 0.045, "brass", seg=14)
    # valance in soft scallops
    n = 5
    for i in range(n):
        cx = -0.64 + i * 0.32
        for k, (d, r) in enumerate(((0.20, 0.040), (0.135, 0.044), (0.07, 0.044), (0.01, 0.040))):
            pts = [(cx - 0.165 + 0.33 * t / 8, -0.055 - 0.016 * math.sin(math.pi * t / 8), 2.33 - d * math.sin(math.pi * t / 8)) for t in range(9)]
            tube(pts, [r * (0.65 + 0.35 * math.sin(math.pi * t / 8)) for t in range(9)], "red", 8)
        pts = [(cx - 0.155 + 0.31 * t / 8, -0.075 - 0.018 * math.sin(math.pi * t / 8), 2.30 - 0.215 * math.sin(math.pi * t / 8)) for t in range(9)]
        tube(pts, 0.010, "brass", 6)


def column():
    box((0.62, 0.62, 0.15), (0, 0, 0.075), "marble_dark", 0.014)
    lathe([(0, 0.15), (0.285, 0.15), (0.300, 0.19), (0.285, 0.235), (0.250, 0.26), (0.250, 0.29), (0.268, 0.32), (0.262, 0.36), (0.230, 0.385), (0, 0.385)], (0, 0, 0), "marble", 32)
    bm = bmesh.new()  # fluted shaft
    seg = 64
    rows = []
    for z, r, f in ((0.38, 0.222, 0), (0.46, 0.215, 0), (0.50, 0.214, 1), (1.6, 0.208, 1), (2.88, 0.190, 1), (2.93, 0.190, 0), (3.0, 0.196, 0)):
        rows.append([bm.verts.new(((r - 0.016 * f * (0.5 - 0.5 * math.cos(t * 16))) * math.cos(t), (r - 0.016 * f * (0.5 - 0.5 * math.cos(t * 16))) * math.sin(t), z))
                     for t in (2 * math.pi * i / seg for i in range(seg))])
    for a, b in zip(rows, rows[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    add(bm, "marble")
    ring(0.205, 3.0, 0.022, "brass", 32)
    lathe([(0.19, 3.0), (0.20, 3.10), (0.235, 3.24), (0.275, 3.33), (0, 3.33)], (0, 0, 0), "marble", 32)
    for row, (z, r, h, n) in enumerate(((3.03, 0.200, 0.15, 8), (3.12, 0.212, 0.19, 8))):  # leaves
        for k in range(n):
            a = 2 * math.pi * (k + row * 0.5) / n
            c, s = math.cos(a), math.sin(a)
            pts = curve([(c * r, s * r, z), (c * (r + 0.02), s * (r + 0.02), z + h * 0.6), (c * (r + 0.055), s * (r + 0.055), z + h), (c * (r + 0.080), s * (r + 0.080), z + h * 0.86)], 3)
            tube(pts, [0.030, 0.036, 0.038, 0.038, 0.034, 0.030, 0.024, 0.018, 0.012, 0.008], "brass" if row == 0 else "marble", 8)
    for sx in (-1, 1):
        for sy in (-1, 1):
            ball((sx * 0.205, sy * 0.205, 3.335), 0.048, "brass", seg=12)
    box((0.56, 0.56, 0.05), (0, 0, 3.385), "marble", 0.014)
    box((0.62, 0.62, 0.09), (0, 0, 3.455), "marble_dark", 0.018)


def statue():
    """Marble cat with a golden collar, on the pedestal of the first statue (2.07 m tall)."""
    box((0.80, 0.80, 0.10), (0, 0, 0.05), "marble_dark", 0.014)
    box((0.68, 0.68, 0.09), (0, 0, 0.145), "marble", 0.02, 3)
    box((0.54, 0.54, 0.84), (0, 0, 0.61), "marble", 0.014)
    for k in range(4):
        a = k * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        r = (0, 0, a)
        box((0.40, 0.014, 0.60), (s * 0.270, -c * 0.270, 0.60), "brass", 0.006, 1, rot=r)
        box((0.36, 0.014, 0.56), (s * 0.275, -c * 0.275, 0.60), "marble_dark", 0.006, 1, rot=r)
    box((0.62, 0.62, 0.05), (0, 0, 1.045), "marble", 0.016)
    box((0.74, 0.74, 0.08), (0, 0, 1.11), "marble_dark", 0.02, 3)
    z = 1.15
    lathe([(0, 0), (0.27, 0), (0.285, 0.02), (0.285, 0.04), (0.265, 0.055), (0, 0.055)], (0, 0, z), "marble", 28)
    z += 0.05
    lathe([(0, 0), (0.19, 0.0), (0.225, 0.07), (0.215, 0.17), (0.17, 0.30), (0.125, 0.42), (0.10, 0.50), (0, 0.52)], (0, 0.03, z), "marble", 24, scale=(0.92, 1.0))
    for sx in (-1, 1):
        ball((sx * 0.15, 0.035, z + 0.105), 0.115, "marble", (0.72, 1.15, 0.98), seg=18)  # haunches
        ball((sx * 0.155, -0.120, z + 0.032), 0.050, "marble", (0.9, 1.5, 0.66), seg=14)
        tube(curve([(sx * 0.075, -0.075, z + 0.34), (sx * 0.070, -0.145, z + 0.20), (sx * 0.062, -0.165, z + 0.05)], 4), [0.060 - 0.003 * i for i in range(9)], "marble", 12)
        ball((sx * 0.062, -0.190, z + 0.034), 0.046, "marble", (0.9, 1.35, 0.74), seg=14)
    ball((0, -0.045, z + 0.37), 0.115, "marble", (0.95, 0.9, 1.15), seg=18)
    tube(curve([(0.10, 0.17, z + 0.05), (0.24, 0.10, z + 0.045), (0.255, -0.06, z + 0.045), (0.16, -0.20, z + 0.045), (0.06, -0.245, z + 0.045)], 5), [0.044] * 15 + [0.040, 0.037, 0.033, 0.028, 0.022, 0.012], "marble", 10)
    ring(0.108, z + 0.485, 0.017, "brass", 24, loc=(0, -0.012, 0))
    ball((0, -0.128, z + 0.455), 0.028, "brass", seg=12)
    h = z + 0.62
    ball((0, -0.035, h), 0.165, "marble", (1.08, 0.94, 0.90), seg=24)
    for sx in (-1, 1):
        lathe([(0, 0), (0.066, 0), (0.050, 0.06), (0.024, 0.125), (0, 0.155)], (sx * 0.098, -0.015, h + 0.085), "marble", 12, rot=(0, sx * 0.24, 0), scale=(1, 0.55))
        ball((sx * 0.038, -0.182, h - 0.045), 0.040, "marble", (1.05, 0.75, 0.8), seg=12)
        tube(curve([(sx * 0.100, -0.166, h + 0.024), (sx * 0.070, -0.182, h + 0.008), (sx * 0.040, -0.187, h + 0.026)], 3), 0.0075, "brass", 6)
    ball((0, -0.212, h - 0.022), 0.016, "brass", (1.2, 0.7, 0.8), seg=10)


def fireplace():
    box((1.90, 0.72, 0.12), (0, 0, 0.06), "marble_dark", 0.018)
    for sx in (-1, 1):
        box((0.42, 0.50, 1.18), (sx * 0.69, 0.09, 0.70), "marble", 0.016)
        box((0.27, 0.27, 0.15), (sx * 0.66, -0.18, 0.195), "marble", 0.02)
        lathe([(0.088, 0.27), (0.105, 0.285), (0.105, 0.305), (0.086, 0.325), (0.080, 0.70), (0.074, 1.09), (0.098, 1.11), (0.098, 1.135), (0.08, 1.15), (0, 1.15)], (sx * 0.66, -0.18, 0), "marble", 20)
        ring(0.095, 0.297, 0.015, "brass", 20, loc=(sx * 0.66, -0.18, 0))
        ring(0.090, 1.118, 0.015, "brass", 20, loc=(sx * 0.66, -0.18, 0))
        box((0.27, 0.27, 0.11), (sx * 0.66, -0.18, 1.20), "marble", 0.02)
    box((1.80, 0.60, 0.24), (0, 0.04, 1.37), "marble", 0.018)
    box((1.84, 0.66, 0.05), (0, 0.02, 1.505), "marble_dark", 0.018)
    box((1.90, 0.72, 0.09), (0, 0, 1.60), "marble", 0.026, 3)
    box((1.05, 0.02, 0.14), (0, -0.262, 1.37), "marble_dark", 0.008)
    lathe([(0, -0.035), (0.05, -0.032), (0.075, -0.015), (0.085, 0.0)], (0, -0.265, 1.37), "brass", 20, rot=FRONT)
    box((1.10, 0.05, 1.14), (0, 0.29, 0.69), "marble", 0.01)  # closed at the back, seen from some angles
    # hearth
    box((1.00, 0.04, 1.02), (0, 0.24, 0.70), "soot", 0.004, 1)
    box((0.98, 0.50, 0.03), (0, 0.02, 0.135), "soot", 0.004, 1)
    box((0.98, 0.42, 0.04), (0, 0.06, 1.235), "soot", 0.004, 1)
    for sx in (-1, 1):
        box((0.03, 0.42, 1.10), (sx * 0.485, 0.06, 0.70), "soot", 0.004, 1)
        tube([(sx * 0.27, -0.16, 0.15), (sx * 0.27, -0.16, 0.36)], 0.014, "iron", 8)
        ball((sx * 0.27, -0.16, 0.385), 0.032, "brass", seg=12)
        tube([(sx * 0.27, -0.16, 0.22), (sx * 0.27, 0.16, 0.22)], 0.012, "iron", 8)
    ball((0, 0.0, 0.17), 0.20, "ember", (1.35, 0.75, 0.32), seg=16)
    for a, b in (((-0.34, -0.07, 0.26), (0.34, -0.03, 0.27)), ((-0.32, 0.10, 0.26), (0.33, 0.08, 0.26)), ((-0.26, 0.0, 0.35), (0.28, 0.05, 0.36))):
        tube([a, b], 0.046, "wood_dark", 10)
        for p in (a, b):
            ball(p, 0.042, "sand", (0.25, 1, 1), seg=10)
    for x, y, h, m in ((0, 0.01, 0.46, "flame"), (-0.13, 0.03, 0.36, "ember"), (0.13, 0.0, 0.34, "ember"), (-0.07, -0.05, 0.30, "flame"), (0.08, -0.05, 0.27, "flame"), (0.22, 0.04, 0.22, "flame"), (-0.22, 0.02, 0.24, "flame")):
        flame(x, y, 0.34, h, m)


def chandelier():
    """Hangs from the ceiling: origin at the top, 1.80 m down."""
    lathe([(0, 0), (0.21, 0), (0.22, -0.02), (0.16, -0.07), (0.05, -0.11), (0.03, -0.14), (0, -0.14)], (0, 0, 0), "brass", 28)
    for i in range(6):
        ring(0.026, 0, 0.008, "brass", 12, loc=(0, 0, -0.17 - i * 0.055), rot=(math.pi / 2, 0, i % 2 * math.pi / 2))
    lathe([(0, -0.47), (0.03, -0.48), (0.05, -0.53), (0.03, -0.58), (0.045, -0.64), (0.095, -0.74), (0.11, -0.82), (0.05, -0.90), (0.04, -0.98), (0.08, -1.06),
           (0.17, -1.20), (0.18, -1.28), (0.12, -1.38), (0.05, -1.46), (0.06, -1.50), (0, -1.55)], (0, 0, 0), "brass", 24)
    lathe([(0, -1.54), (0.045, -1.58), (0.075, -1.66), (0.05, -1.75), (0, -1.80)], (0, 0, 0), "lantern", 12)

    def arms(n, r, z, z_in, turn, drop):
        for k in range(n):
            a = 2 * math.pi * k / n + turn
            c, s = math.cos(a), math.sin(a)
            tube(curve([(c * 0.07, s * 0.07, z_in), (c * r * 0.45, s * r * 0.45, z_in - drop), (c * r * 0.85, s * r * 0.85, z - drop * 0.75), (c * r, s * r, z)], 5), 0.018, "brass", 8)
            candle(c * r, s * r, z + 0.02, 0.14)
            lathe([(0, 0), (0.012, -0.02), (0.024, -0.075), (0.012, -0.115), (0, -0.13)], (c * r, s * r, z - 0.045), "lantern", 8)
            a2 = a + math.pi / n
            p, q = Vector((c * r, s * r, z)), Vector((math.cos(a + 2 * math.pi / n) * r, math.sin(a + 2 * math.pi / n) * r, z))
            for t in range(1, 8):  # string of beads
                u = t / 8
                ball(p.lerp(q, u) - Vector((0, 0, 0.16 * 4 * u * (1 - u))), 0.016, "mirror", seg=6)
    arms(10, 1.00, -1.14, -1.24, 0.0, 0.18)
    arms(6, 0.55, -0.74, -0.80, 0.3, 0.12)


# --------------------------------------------------------------------------- garden
def street_lamp():
    lathe([(0, 0), (0.17, 0), (0.18, 0.02), (0.18, 0.07), (0.13, 0.10), (0.11, 0.20), (0.075, 0.25), (0.085, 0.29), (0.05, 0.34), (0.042, 1.10), (0.060, 1.13), (0.060, 1.17), (0.038, 1.20),
           (0.034, 1.92), (0.060, 1.96), (0.050, 2.01), (0.095, 2.07), (0.10, 2.10), (0, 2.10)], (0, 0, 0), "iron", 16)
    for z in (0.31, 1.15, 1.955):
        ring(0.062 if z > 0.5 else 0.078, z, 0.010, "brass", 16)
    lathe([(0, 2.10), (0.085, 2.10), (0.125, 2.40), (0, 2.40)], (0, 0, 0), "lantern", 6)
    for k in range(6):
        a = 2 * math.pi * k / 6
        c, s = math.cos(a), math.sin(a)
        tube([(c * 0.090, s * 0.090, 2.09), (c * 0.132, s * 0.132, 2.41)], 0.010, "iron", 6)
    ring(0.130, 2.405, 0.016, "iron", 6)
    lathe([(0, 2.395), (0.185, 2.395), (0.19, 2.41), (0.11, 2.475), (0.05, 2.515), (0.03, 2.525), (0, 2.53)], (0, 0, 0), "iron", 6)
    ball((0, 0, 2.55), 0.028, "brass", seg=12)


def flower_bed():
    for sy in (-1, 1):
        box((1.80, 0.07, 0.17), (0, sy * 0.415, 0.085), "wood_light", 0.018)
        for sx in (-1, 1):
            box((0.085, 0.085, 0.21), (sx * 0.855, sy * 0.405, 0.105), "wood", 0.018, grain="z")
    for sx in (-1, 1):
        box((0.07, 0.80, 0.17), (sx * 0.865, 0, 0.085), "wood_light", 0.018)
    cushion((1.70, 0.80, 0.13), (0, 0, 0.075), "soil", 0.03, 0.025, n=6)
    rnd = random.Random(21)
    cols = ("pink", "gold_cloth", "lilac", "linen", "book_red")
    i = 0
    for gx in range(6):
        for gy in range(3):
            x = -0.70 + gx * 0.28 + rnd.uniform(-0.04, 0.04)
            y = -0.25 + gy * 0.25 + rnd.uniform(-0.03, 0.03)
            z = 0.145
            h = rnd.uniform(0.10, 0.17)
            tube([(x, y, z - 0.02), (x, y, z + h)], 0.008, "stem", 5)
            for k in range(3):
                leaf((x, y, z), rnd.uniform(0, 6.28), 0.12, 0.05, 0.8, "leaf" if k % 2 else "leaf_light", 0.0)
            c = cols[i % 5]
            tilt = rnd.uniform(0, 1.2)
            for k in range(5):
                a = k * 1.2566 + tilt
                ball((x + 0.034 * math.cos(a), y + 0.034 * math.sin(a), z + h + 0.006), 0.027, c, (1, 1, 0.55), seg=8)
            ball((x, y, z + h + 0.016), 0.019, "gold_cloth" if c != "gold_cloth" else "wood", seg=8)
            i += 1


PIECES = [kitchen_counter, kitchen_island, storage_shelf, bookcase, wardrobe, wardrobe_tall, storage_tall, desk, vanity, bed, bed_canopy, loveseat, bar_stool, hall_bench, garden_bench,
          dining_table, meeting_table, piano, grand_piano, library_ladder, globe, painting, painting_sea, painting_flowers, curtain, column, statue,
          fireplace, chandelier, street_lamp, flower_bed]
