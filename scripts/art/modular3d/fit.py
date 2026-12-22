"""Tailoring tools: every garment is measured on the approved body (chibi_base3.blend), so
it fits the sculpted surface, copies its weights and never needs its own rig.

UV of the clothes is in metres (around, along), for the patterns of the cloth shader.
"""
from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Quaternion
from mathutils.bvhtree import BVHTree

from common import (SIDES, V, BodyWeights, arm_frame, catmull, ellipsoid, interp, join, link, loft, material, rigid, set_mat,
                    set_weights, smoothstep, tube)

ROOT = Path(__file__).resolve().parents[3]
BASE = ROOT / "art-production/characters-3d/modular/chibi_base3.blend"
REGIONS = ["neck", "torso", "pelvis", "thigh_top", "thigh", "shin", "foot", "upper_arm", "forearm", "hand", "toes"]
R = {n: i for i, n in enumerate(REGIONS)}
DEG = math.pi / 180
COLORS = {"Tint_primary": "3f4a78", "Tint_secondary": "f6f2ee", "Tint_accent": "d9566e", "Fixed_Sole": "f4f1ea",
          "Fixed_Metal": "caa45a", "Fixed_Inner": "f2b7bd", "Fixed_Dark": "2c2a36", "Fixed_White": "fbf9f6", "Fixed_Wood": "9a6a45"}
ss = smoothstep


def M(name):
    return material(name, COLORS[name])


def made(ob, mat):
    return set_mat(ob, M(mat))


def out(co):
    n = V((co.x, co.y, 0))
    return n.normalized() if n.length > 1e-6 else V((0, -1, 0))


def hull(r):
    """Radii of the convex hull of a polar outline."""
    n = len(r)
    pts = sorted((math.sin(math.tau * i / n) * q, -math.cos(math.tau * i / n) * q) for i, q in enumerate(r))

    def half(seq):
        h = []
        for p in seq:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(p)
        return h[:-1]
    h = half(pts) + half(pts[::-1])
    out_ = []
    for i, q in enumerate(r):
        d = (math.sin(math.tau * i / n), -math.cos(math.tau * i / n))
        best = q
        for a, b in zip(h, h[1:] + h[:1]):
            ex, ey = b[0] - a[0], b[1] - a[1]
            det = d[0] * ey - d[1] * ex
            if abs(det) > 1e-9:
                t = (a[0] * ey - a[1] * ex) / det
                u = (a[0] * d[1] - a[1] * d[0]) / det
                if t > 0 and -1e-6 <= u <= 1 + 1e-6:
                    best = max(best, t)
        out_.append(best)
    return out_


def outward(ob, centre=None):
    """Turns the faces of an open sheet away from the body axis (or from `centre(co)`)."""
    d = 0.0
    for p in ob.data.polygons:
        c = p.center
        d += p.normal.dot(c - centre(c) if centre else V((c.x, c.y, 0))) * p.area
    if d < 0:
        ob.data.flip_normals()
    return ob


def closed(ob):
    """Consistent outside for a closed surface."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


class Fit:
    def __init__(self):
        with bpy.data.libraries.load(str(BASE)) as (_src, dst):
            dst.objects = ["Body", "Head"]
        self.body, self.head = dst.objects
        for o in (self.body, self.head):
            o.parent = None
            o.modifiers.clear()
            link(o)
        me = self.body.data
        lay = me.uv_layers["Region"].data
        self.region = [int(lay[p.loop_start].uv.x * 16) for p in me.polygons]
        self.bw = BodyWeights(self.body)
        hang.body = self.bw
        self.trees: dict = {}
        self.head_tree = BVHTree.FromPolygons([v.co.copy() for v in self.head.data.vertices], [tuple(p.vertices) for p in self.head.data.polygons])

    def hide(self):
        for o in (self.body, self.head):
            bpy.data.objects.remove(o, do_unlink=True)

    def tree(self, key):
        """BVH of the listed body regions."""
        if key not in self.trees:
            ids = {R[r] for r in key}
            me = self.body.data
            self.trees[key] = BVHTree.FromPolygons([v.co for v in me.vertices], [tuple(p.vertices) for p, r in zip(me.polygons, self.region) if r in ids])
        return self.trees[key]

    def side_tree(self, s, key):
        """One leg only."""
        if (s, key) not in self.trees:
            ids, me = {R[r] for r in key}, self.body.data
            self.trees[(s, key)] = BVHTree.FromPolygons([v.co for v in me.vertices], [tuple(p.vertices) for p, r in zip(me.polygons, self.region) if r in ids and p.center.x * s > 0])
        return self.trees[(s, key)]

    # ---------------------------------------------------------------- measuring
    TRUNK = ("neck", "torso", "pelvis", "thigh_top", "thigh", "shin")

    def radius(self, ang, z, key=TRUNK):
        """Distance of the outline from the body axis; ang 0 = front, towards its left."""
        d = V((math.sin(ang), -math.cos(ang), 0))
        for zz in (z, 0.44):
            h = self.tree(key).ray_cast(V((0, 0, zz)) + d * 0.6, -d, 0.6)
            if h[0] is not None:
                return 0.6 - h[3]
        return 0.05

    def ring(self, z, off=0.0, n=64, key=TRUNK, squash=0.0):
        """Smooth closed outline at a height: convex, as cloth under tension bridges the hollows."""
        if z > 0.762 and key is self.TRUNK:
            key = ("neck",)
        r = hull([self.radius(math.tau * i / n, z, key) for i in range(n)])
        r = [(a * 2 + b + c) / 4 for a, b, c in zip(r, r[1:] + r[:1], r[-1:] + r[:-1])]
        return [V((math.sin(math.tau * i / n) * (q + off), -math.cos(math.tau * i / n) * (q + off), z)) for i, q in enumerate(r)]

    def arm_radius(self, s, dist, a):
        o, d, u = arm_frame(s)
        f = V((0, -1, 0))
        dr = u * math.cos(a) + f * math.sin(a)
        h = self.tree(("upper_arm", "forearm", "hand", "torso") if dist > 0.03 else ("upper_arm", "torso")).ray_cast(o + d * dist + dr * 0.09, -dr, 0.09)
        return min(0.05, 0.09 - h[3]) if h[0] is not None else 0.035

    # ---------------------------------------------------------------- making
    def weigh(self, ob, only=None):
        # far from every allowed bone, the nearest body decides: no vertex may stay loose
        return set_weights(ob, lambda co: self.bw.at(co, only) or self.bw.at(co))

    def shell(self, regions, off, planes=(), mat="Tint_primary", smooth=8, hem=0.75, vneck=None):
        """Body surface of `regions` clipped by planes [(co, no)] (drops the side of `no`),
        pushed out by off(co), with its open borders folded back to the skin."""
        me = bpy.data.meshes.new("shell")
        bm = bmesh.new()
        bm.from_mesh(self.body.data)
        bm.faces.ensure_lookup_table()
        ids = {R[r] for r in regions}
        bmesh.ops.delete(bm, geom=[f for f, r in zip(bm.faces, self.region) if r not in ids], context="FACES")
        for co, no in planes:
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
        if vneck:  # (half width at the top, depth, top): clean diagonal cuts, front only
            half, depth, top = vneck
            for s in (1, -1):
                front = [q for q in bm.faces if q.calc_center_median().y < 0.02]
                geom = front + list({e for q in front for e in q.edges}) + list({v for q in front for v in q.verts})
                bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, depth), plane_no=(top - depth, 0, -s * half))

            def inside(q):
                c = q.calc_center_median()
                return c.y < 0.02 and c.z > depth and abs(c.x) < half * (c.z - depth) / (top - depth)
            bmesh.ops.delete(bm, geom=[q for q in bm.faces if inside(q)], context="FACES")
        if not callable(off):
            k = off
            off = lambda _c: k  # noqa: E731
        bm.normal_update()
        for v, m in [(v, v.normal * off(v.co)) for v in bm.verts]:
            v.co += m
        inner = [v for v in bm.verts if not v.is_boundary]
        edge = [v for v in bm.verts if v.is_boundary]
        for _ in range(smooth):
            bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
            new = {v: sum((e.other_vert(v).co for e in v.link_edges if e.is_boundary), V()) / 2 for v in edge
                   if sum(e.is_boundary for e in v.link_edges) == 2}
            for v, p in new.items():
                v.co = v.co.lerp(p, 0.3)
        bm.normal_update()
        border = [e for e in bm.edges if e.is_boundary]
        back = {tuple(round(c, 6) for c in v.co): v.normal * off(v.co) * hem for e in border for v in e.verts}
        ext = bmesh.ops.extrude_edge_only(bm, edges=border)
        for v in (g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)):
            v.co -= back.get(tuple(round(c, 6) for c in v.co), V())
        for v in bm.verts:
            v.co.z = max(v.co.z, 0.0005)
        for lay in list(bm.loops.layers.uv):
            bm.loops.layers.uv.remove(lay)
        bm.to_mesh(me)
        bm.free()
        ob = link(bpy.data.objects.new("shell", me))
        for p in me.polygons:
            p.use_smooth = True
        self.weigh(made(ob, mat))
        return ob

    def band(self, z, h, off, mat, thick=0.004, n=64, only=None, tilt=0.0):
        """Belt or hem ring of height h centred on z."""
        rows = []
        for dz, g in ((-0.5, -0.4), (-0.5, 0.7), (-0.25, 1.0), (0.25, 1.0), (0.5, 0.7), (0.5, -0.4)):
            ring = self.ring(z + dz * h, off + thick * g, n)
            rows.append([p + V((0, 0, tilt * p.y)) for p in ring])
        return self.weigh(made(outward(loft("band", rows)), mat), only)

    def skirt(self, z0, z1, flare, mat="Tint_primary", off=0.006, pleat=(0, 0.0), rows=11, n=112, lift=0.0, wave=0.0, sharp=False, arc=None, weights=None):
        """flare: extra radius along k 0..1 (table). pleat (count, depth). arc=(from, to)
        degrees leaves it open. Returns the object; self.skirt_point is left for trims."""
        waist = self.ring(z0, 0.0, n)
        hips = [self.ring(z0 + (z1 - z0) * i / 24, 0.0, n) for i in range(25)]
        lens = [[V((p.x, p.y, 0)).length for p in r] for r in hips]
        for a, b in zip(lens, lens[1:]):  # below its widest point the cloth hangs, it does not cling
            b[:] = [max(q, p - 0.30 * (z0 - z1) / 24) for p, q in zip(a, b)]

        def point(ang, k, extra=0.0):
            j = (ang / math.tau * n) % n
            a, b, f = int(j) % n, (int(j) + 1) % n, j - int(j)
            i = max(0.0, min(24.0, k * 24))
            i0 = min(int(i), 23)
            body = (lens[i0][a] * (1 - f) + lens[i0][b] * f) * (1 - i + i0) + (lens[i0 + 1][a] * (1 - f) + lens[i0 + 1][b] * f) * (i - i0)
            r0 = lens[0][a] * (1 - f) + lens[0][b] * f
            r = max(r0 + interp(flare, k), body + 0.006 * ss(0, 0.2, k)) + off + extra
            w = math.cos(ang * pleat[0]) if pleat[0] else 0.0
            if sharp:
                w = 1 - 2 * ((ang * pleat[0] / math.tau) % 1.0)
            r += pleat[1] * ss(0.02, 0.6, k) * w
            z = z0 + (z1 - z0) * k + wave * math.cos(ang * 3 + 0.6) * k + lift
            return V((math.sin(ang) * r, -math.cos(ang) * r, z))

        self.skirt_point = point
        if not getattr(self, "main_skirt", None) or z0 - z1 > self.main_skirt[0] - self.main_skirt[1]:
            self.main_skirt = (z0, z1, point)
        self.skirt_weights = weights or hang(z0, z1)
        a0, a1 = (0.0, 360.0) if arc is None else arc
        m = n if arc is None else n + 1
        g = [[point((a0 + (a1 - a0) * j / n) * DEG, i / (rows - 1)) for j in range(m)] for i in range(rows)]
        return set_weights(made(outward(loft("skirt", g, arc is None)), mat), self.skirt_weights)

    def lap(self, ob, gap=0.018, n=240, steps=30):
        """Shape keys "seat_L/R": the front of the skirt pressed on each thigh. Skinning alone
        would lift a flared skirt when the leg goes up; ClothLayer drives them by that angle."""
        z0, z1, point = self.main_skirt
        hem = z1 if z1 < 0.26 else z1 - 0.055  # a short one slides forward, over the thigh
        knee = 0.020 if hem < 0.23 else 0.0  # a long one goes round the bent knee
        prof = []  # per angle: (radius, length along the cloth) from the waist to the hem
        for i in range(n):
            col = [point(math.tau * i / n, k / steps) for k in range(steps + 1)]
            rad = [V((p.x, p.y, 0)).length for p in col]
            arc = [0.0]
            for a, b in zip(col, col[1:]):
                arc.append(arc[-1] + (b - a).length)
            prof.append((rad, arc))
        low = hem - 0.06
        rings = [[V((p.x, p.y, 0)).length for p in self.ring(max(0.11, z0 + (low - z0) * q / 40), 0.0, n)] for q in range(41)]
        ob.shape_key_add(name="Basis", from_mix=False)
        keys = [ob.shape_key_add(name=f"seat_{s}", from_mix=False) for s in "LR"]
        for v in ob.data.vertices:
            co = v.co
            front = 1.0 - ss(0.020, 0.105, co.y)
            if co.z > z0 - 0.004 or front <= 0:
                continue
            i = round(math.atan2(co.x, -co.y) / math.tau * n) % n
            r = V((co.x, co.y, 0)).length
            k = (z0 - co.z) / (z0 - z1) * steps
            j = min(int(k), steps - 1)
            f = min(k - j, 1.0)
            rad, arc = prof[i]
            layer = max(-0.010, min(0.022, r - (rad[j] + (rad[j + 1] - rad[j]) * f)))
            z = z0 - (arc[j] + (arc[j + 1] - arc[j]) * f) / arc[-1] * (z0 - hem) - max(0.0, k - steps) / steps * (z0 - z1)
            q = max(0.0, min(39.999, (z0 - z) / (z0 - low) * 40))
            body = rings[int(q)][i] * (1 - q % 1) + rings[int(q) + 1][i] * (q % 1)
            t = min(r, body + gap + knee * math.exp(-((z - 0.258) / 0.045) ** 2) + layer) / max(r, 1e-6)
            d = (V((co.x * t, co.y * t, z)) - co) * front * ss(0.0, 0.03, z0 - co.z)
            lf = ss(-0.075, 0.075, co.x)
            keys[0].data[v.index].co = co + d * lf
            keys[1].data[v.index].co = co + d * (1 - lf)
        for key in keys:
            key.value = 0.0
        return ob

    def frill(self, k, drop, mat, waves=28, amp=0.007, flare=0.010, extra=0.0, n=168, arc=None):
        """Gathered ruffle hanging from the last skirt at k."""
        a0, a1 = (0.0, 360.0) if arc is None else arc
        m = n if arc is None else n + 1
        rows = []
        for i in range(5):
            t = i / 4
            row = []
            for j in range(m):
                a = (a0 + (a1 - a0) * j / n) * DEG
                p = self.skirt_point(a, k, extra + amp * t)
                p.z -= drop * t
                row.append(p + V((math.sin(a), -math.cos(a), 0)) * (flare * t + amp * t * math.cos(a * waves)))
            rows.append(row)
        return set_weights(made(outward(loft("frill", rows, arc is None)), mat), self.skirt_weights)

    def apron(self, half, k0, k1, mat, extra=0.0085, rows=24, n=36, lace=True, round_=0.35):
        """Front panel on the last skirt; half = degrees each side."""
        def pt(i, j, more=0.0):
            t = i / (rows - 1)
            h = half * (0.80 + 0.20 * ss(0, 0.4, t)) * (1 - round_ * max(0.0, (t - 0.65) / 0.35) ** 2)
            return self.skirt_point((-1 + 2 * j / (n - 1)) * h * DEG, k0 + (k1 - k0) * t, extra + more)

        ob = outward(loft("apron", [[pt(i, j) for j in range(n)] for i in range(rows)], closed=False))
        parts = [set_weights(made(ob, mat), self.skirt_weights)]
        if lace:
            edge = [pt(i, 0) for i in range(1, rows)] + [pt(rows - 1, j) for j in range(1, n - 1)] + [pt(i, n - 1) for i in range(rows - 1, 0, -1)]
            line = catmull(edge, 110)
            mid = V((0, line[0].y, (line[0].z + min(p.z for p in line)) / 2 + 0.03))
            rows2 = []
            for q in range(3):
                t = q / 2
                row = []
                for j, p in enumerate(line):
                    d = p - mid
                    d.y = 0
                    d.normalize()
                    row.append(p + d * 0.020 * t + out(p) * (0.002 + 0.0055 * t * math.cos(j * 0.95)))
                rows2.append(row)
            parts.append(set_weights(made(outward(loft("lace", rows2, closed=False)), mat), self.skirt_weights))
        return parts

    def sleeve(self, s, prof, mat, gathers=0, amp=0.0, n=44):
        """prof: (distance from the shoulder, off the arm)."""
        o, d, u = arm_frame(s)
        f = V((0, -1, 0))
        rows = []
        for dist, off in prof:
            row = []
            for k in range(n):
                a = math.tau * k / n
                r = self.arm_radius(s, max(dist, 0.028), a) + off
                row.append(o + d * dist + (u * math.cos(a) + f * math.sin(a)) * r * (1 + amp * math.cos(a * gathers) * ss(0.004, 0.018, off)))
            rows.append(row)
        ob = outward(loft("sleeve", rows), lambda c: o + d * (c - o).dot(d))
        return self.weigh(made(ob, mat))

    def patch(self, left, right, mat, on=(), lift=0.004, thick=0.003, rows=10, cols=7, back=False, only=("chest", "spine", "hips", "neck"), weights=None):
        """A cut piece of cloth laid on the front (or back) of the garments in `on`.
        left/right: lists of (x, z) from top to bottom."""
        trees = [self.tree(("neck", "torso", "pelvis", "thigh_top"))]
        for ob in on:
            trees.append(BVHTree.FromPolygons([v.co for v in ob.data.vertices], [tuple(p.vertices) for p in ob.data.polygons]))
        sgn = -1 if back else 1
        L, Q = catmull([(x, z) for x, z in left], rows), catmull([(x, z) for x, z in right], rows)

        def y_at(x, z):
            best = None
            for t in trees:
                h = t.ray_cast(V((x, -0.5 * sgn, z)), V((0, sgn, 0)), 0.5 + 0.02)
                if h[0] is not None and (best is None or h[0].y * sgn < best * sgn):
                    best = h[0].y
            return best

        grid, last = [], -0.06 * sgn
        for i in range(rows):
            row = []
            for j in range(cols):
                p = L[i].lerp(Q[i], j / (cols - 1))
                y = y_at(p.x, p.y)
                last = y if y is not None else last
                row.append(V((p.x, last, p.y)))
            grid.append(row)
        for _ in range(2):  # stiff cloth does not follow every hollow
            grid = [[V((p.x, (p.y * 2 + sum(grid[max(0, min(rows - 1, i + a))][max(0, min(cols - 1, j + b))].y for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)))) / 6, p.z))
                     for j, p in enumerate(r)] for i, r in enumerate(grid)]
        bm = bmesh.new()
        top = [[bm.verts.new(p + V((0, -(lift + thick) * sgn, 0))) for p in r] for r in grid]
        low = [[bm.verts.new(p + V((0, -(lift - 0.003) * sgn, 0))) for p in r] for r in grid]
        for g in (top, low):
            for a, b in zip(g, g[1:]):
                for j in range(cols - 1):
                    bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
        rim = [(0, j) for j in range(cols)] + [(i, cols - 1) for i in range(1, rows)] + [(rows - 1, j) for j in range(cols - 2, -1, -1)] + [(i, 0) for i in range(rows - 2, 0, -1)]
        for a, b in zip(rim, rim[1:] + rim[:1]):
            bm.faces.new((top[a[0]][a[1]], low[a[0]][a[1]], low[b[0]][b[1]], top[b[0]][b[1]]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        from common import mesh_obj
        ob = made(mesh_obj("patch", bm), mat)
        return set_weights(ob, weights) if weights else self.weigh(ob, set(only) if only else None)

    def mirror_patch(self, left, right, mat, **kw):
        return [self.patch([(x * s, z) for x, z in left], [(x * s, z) for x, z in right], mat, **kw) for s in (1, -1)]

    def _drape(self, ang, r, z, length, off, steps):
        """Points of a sheet that leaves the neck and lies down on the shoulders."""
        tree = self.tree(("neck", "torso", "upper_arm"))
        d = V((math.sin(ang), -math.cos(ang), 0))
        p = d * r + V((0, 0, z))
        pts, ds = [p], length / steps
        for _ in range(steps):
            for t in range(90, -31, -5):
                q = p + (d * math.cos(t * DEG) - V((0, 0, 1)) * math.sin(t * DEG)) * ds
                co, no, _i, dist = tree.find_nearest(q)
                if (q - co).dot(no) > 0 and dist >= off * 0.98:
                    break
            p = q
            pts.append(p)
        return pts

    def collar(self, mat, flap=0.034, point=0.012, gap=8, off=0.007, n=72, only=("neck", "chest"), top=0.789, round_=0.0):
        """Turned down collar, open in front; `point` makes the tips longer."""
        cols = []
        for j in range(n + 1):
            a = gap + (360 - 2 * gap) * j / n
            t = min(a, 360 - a)
            r = self.radius(a * DEG, 0.782, ("neck",)) + off * 0.6
            tip = (1 - ss(gap, gap + 40, t)) * point - round_ * (1 - ss(gap, gap + 22, t))
            path = self._drape(a * DEG, r + 0.004, top, flap + tip, off, 7)
            d = V((math.sin(a * DEG), -math.cos(a * DEG), 0))
            low = path[-1] - V((0, 0, 0.0035)) - d * 0.001
            cols.append([d * (r - 0.002) + V((0, 0, top - 0.016)), d * r + V((0, 0, top - 0.002))] + path + [low])
        for _ in range(3):  # no dents where the shoulder begins
            cols = [cols[0]] + [[(p + q * 2 + w) / 4 for p, q, w in zip(a, b, c_)] for a, b, c_ in zip(cols, cols[1:], cols[2:])] + [cols[-1]]
        return self.weigh(made(outward(loft("collar", [list(r) for r in zip(*cols)], closed=False)), mat), set(only))

    def button(self, x, z, on, mat="Tint_accent", r=0.0062, back=False, bone=("chest", "spine", "hips")):
        ob = self.patch([(x - 0.001, z + 0.001), (x - 0.001, z - 0.001)], [(x + 0.001, z + 0.001), (x + 0.001, z - 0.001)], mat, on=on, rows=2, cols=2)
        c = sum((v.co for v in ob.data.vertices), V()) / len(ob.data.vertices)
        bpy.data.objects.remove(ob, do_unlink=True)
        return self.weigh(made(ellipsoid("btn", c, (r, 0.0042, r), None, 12, 8), mat), set(bone))


def _body_share(co):
    w = hang.body.at(co)
    tot = sum(w.values()) or 1.0
    return {b: x / tot for b, x in w.items()}


def hang(z0, z1, front_pull=0.92, start=0.10):
    """Weights of cloth that hangs from the hips and is pushed by the thighs."""
    def w(co):
        k = max(0.0, min(1.0, (z0 - co.z) / (z0 - z1)))
        front = 1.0 - ss(-0.015, 0.080, co.y)
        skin = _body_share(co)
        trunk = {b: skin.get(b, 0.0) for b in ("hips", "spine", "chest")}
        lap = 1 - sum(trunk.values())
        depth = ss(z0 - 0.04, 0.33, co.z)  # by real height: a mini and a maxi follow the same leg
        th = min(depth, ss(start, start + 0.4, k)) * (0.42 + (front_pull - 0.42) * front)
        th = lap + (th - lap) * ss(0.45, 0.39, co.z)  # near the hip it moves as the skin, so nothing worn below comes out
        th += (lap - th) * front  # the front bends at the hip exactly as the skin does
        lf = ss(-0.075, 0.075, co.x)
        up = (trunk["spine"] + trunk["chest"]) / max(1e-6, sum(trunk.values())) if co.z > 0.47 else 0.0
        sh = ss(0.285, 0.205, co.z) * (0.40 + 0.45 * front) * th
        th -= sh
        rest = 1 - th - sh
        return {"thigh.L": th * lf, "thigh.R": th * (1 - lf), "shin.L": sh * lf, "shin.R": sh * (1 - lf), "spine": rest * up, "hips": rest * (1 - up)}
    return w


def strap(name, pts, w, t, mat, normal, seg=8):
    return made(tube(name, pts, [(w, t)] * len(pts), seg, normal=normal), mat)


def bow(center, size, mat="Tint_accent", tails=1.0, turn=0.0, knot=None):
    """Soft ribbon: two pinched loops with a fold, a knot and two tails. Faces -Y."""
    parts = []
    for s in (1, -1):
        rows = []
        for i in range(9):
            t = i / 8
            x = 0.10 + 1.05 * t
            h = 0.13 + 0.50 * math.sin(math.pi * min(1.0, t * 0.62 + 0.02)) ** 1.1
            d = 0.06 + 0.24 * math.sin(math.pi * min(1.0, t * 0.80 + 0.04))
            c = V((x, 0.05 * t, 0.10 * t + 0.05 * t * t))
            row = []
            for k in range(16):
                a = math.tau * k / 16
                pinch = 1 - 0.16 * (1 - t) * abs(math.cos(a * 3))
                row.append((c + V((0.10 * math.cos(a) * 0 + (0.07 * math.cos(2 * a) if t > 0.9 else 0), math.sin(a) * d * pinch, math.cos(a) * h * pinch))) * size)
            rows.append([V((p.x * s, p.y, p.z)) for p in row])
        parts.append(made(loft("loop", rows, True, True, True), mat))
        if tails:
            pts = [V((s * 0.08, 0.02, -0.04)), V((s * 0.30, -0.06, -0.50 * tails)), V((s * 0.40, 0.0, -0.95 * tails)), V((s * 0.62, -0.03, -1.35 * tails))]
            line = catmull([p * size for p in pts], 10)
            parts.append(made(tube("tail", line, [(size * (0.10 + 0.17 * i / 9), size * 0.045) for i in range(10)], 8, normal=V((0, -1, 0))), mat))
    parts.append(made(ellipsoid("knot", (0, -size * 0.10, 0), (size * 0.17, size * 0.19, size * 0.21), None, 12, 8), knot or mat))
    ob = join(parts, "bow")
    ob.data.transform(Matrix.Translation(V(center)) @ Matrix.Rotation(turn, 4, "Z"))
    return ob


def ball(center, r, mat, seg=14, rings=10):
    return made(ellipsoid("ball", center, r if isinstance(r, tuple) else (r, r, r), None, seg, rings), mat)


def around(ob, centre=V(), scale=0.22):
    """Pattern UV of a hat: metres around its axis and up."""
    me = ob.data
    lay = me.uv_layers[0] if me.uv_layers else me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        b = math.atan2(p.center.x - centre.x, -(p.center.y - centre.y))
        for li in p.loop_indices:
            q = me.vertices[me.loops[li].vertex_index].co - centre
            a = math.atan2(q.x, -q.y)
            a += math.tau * round((b - a) / math.tau)
            lay.data[li].uv = (a * scale, q.z)
    return ob


def tucked(ob, z=0.150, r=0.046):
    """Shape key "boots": the end of the trouser legs gathered inside a high boot."""
    ob.shape_key_add(name="Basis", from_mix=False)
    key = ob.shape_key_add(name="boots", from_mix=False)
    for v in ob.data.vertices:
        k = 1.0 - ss(z, z + 0.035, v.co.z)
        if k > 0:
            axis = V((0.0755 if v.co.x > 0 else -0.0755, 0.027, 0))
            d = V((v.co.x, v.co.y, 0)) - axis
            d *= min(1.0, r / max(d.length, 1e-6))
            key.data[v.index].co = v.co.lerp(axis + d + V((0, 0, max(v.co.z, z - 0.004))), k)
    key.value = 0.0
    return ob


def finish(parts, name, legs=False):
    """Joins the parts and writes the pattern UV: metres around and along. Trousers take
    it flat from the front and the sides, so their stripes run straight down each leg."""
    for p in parts:
        if not p.data.uv_layers:
            p.data.uv_layers.new(name="UVMap")
    ob = join(parts, name)
    me = ob.data
    uv = me.uv_layers[0].data
    for p in me.polygons:
        c = p.center
        arm = abs(c.x) > 0.115 and 0.655 < c.z < 0.80
        cx = 0.0705 * (1 if c.x > 0 else -1) if c.z < 0.40 and abs(c.x) < 0.14 and not arm else 0.0
        for li in p.loop_indices:
            q = me.vertices[me.loops[li].vertex_index].co
            if legs and not arm:
                uv[li].uv = (q.x if abs(p.normal.y) >= abs(p.normal.x) * 0.55 else q.y, q.z)
            elif arm:
                a = math.atan2(q.y, q.z - 0.728)
                b = math.atan2(c.y, c.z - 0.728)
                a += math.tau * round((b - a) / math.tau)
                uv[li].uv = (a * 0.040, abs(q.x))
            else:
                a, b = math.atan2(q.x, -q.y), math.atan2(c.x, -c.y)
                a += math.tau * round((b - a) / math.tau)
                uv[li].uv = (a * 0.110, q.z)
    return ob
