"""Hair modules, laid on the sculpted head (chibi_base3.blend).

COLOR on hair: R = root (0) to tip (1), G = tone of the lock, B = highlight band.
Every hair has the shape key "hat": what is above HAT_LINE lies flat on the scalp, so any
hat fits any hair. Locks that would cross a hat carry their own offset (see `hat=`).
"""
from __future__ import annotations

import math
import random

import bpy

from common import V, catmull, interp, join, loft, mesh_obj, set_weights, tube
from fit import DEG, M, closed, hull, made, ss

AXIS = V((0, 0.005, 0))
MID, HALF = 1.021, 0.2298
CROWN = V((0.0, 0.030, 1.251))


def hat_line(y):
    """Height of the brim of every hat: over the brows in front, lower at the nape."""
    return 1.052 - 0.26 * (y + 0.2)


class Scalp:
    N, Z0, DZ, ROWS = 72, 0.800, 0.010, 45

    def __init__(self, f):
        self.f = f
        g = []
        for i in range(self.ROWS):
            z = min(self.Z0 + i * self.DZ, 1.247)
            row = []
            for j in range(self.N):
                a = math.tau * j / self.N
                h = f.head_tree.ray_cast(V((0, 0.005, z)), V((math.sin(a), -math.cos(a), 0)), 0.5)
                row.append(h[3] if h[0] is not None else 0.05)
            # sockets and ears are bridged
            g.append([min(q, 0.240) for q in hull(row)])
        for _ in range(2):
            g = [[(g[max(i - 1, 0)][j] + 2 * g[i][j] + g[min(i + 1, self.ROWS - 1)][j]) / 4 for j in range(self.N)] for i in range(self.ROWS)]
        self.g = g

    def r(self, ang, z):
        u = max(0.0, min(self.ROWS - 1.001, (z - self.Z0) / self.DZ))
        w = (ang / 360 * self.N) % self.N
        i, j = int(u), int(w)
        k = (j + 1) % self.N
        fu, fw = u - i, w - j
        a = self.g[i][j] * (1 - fw) + self.g[i][k] * fw
        b = self.g[i + 1][j] * (1 - fw) + self.g[i + 1][k] * fw
        return a * (1 - fu) + b * fu

    def at(self, ang, t, off=0.0):
        """Azimuth in degrees (0 front, 90 her left), t -1 chin .. 1 crown, off metres outwards."""
        z = MID + max(-0.96, min(0.9999, t)) * HALF
        r = self.r(ang, z)
        if z > 1.235:
            r *= math.sqrt(max(0.0, (MID + HALF - z) / (MID + HALF - 1.235)))
        p = V((math.sin(ang * DEG) * r, 0.005 - math.cos(ang * DEG) * r, z))
        return p + normal(p) * off if off else p

    def flat(self, co, off=0.007):
        """The point pressed on the scalp, as under a hat."""
        d = co - V((0, 0.005, MID))
        n = d.normalized()
        h = self.f.head_tree.ray_cast(V((0, 0.005, MID)), n, 0.5)
        lim = (h[3] if h[0] is not None else 0.22) + off
        return V((0, 0.005, MID)) + n * min(d.length, lim)


def normal(p):
    n = V((p.x / 0.232 ** 2, (p.y - 0.008) / 0.236 ** 2, (p.z - MID) / HALF ** 2))
    return n.normalized() if n.length > 1e-6 else V((0, 0, 1))


def paint(ob, fn):
    col = ob.data.color_attributes.new("Hair", "BYTE_COLOR", "CORNER")
    for lp in ob.data.loops:
        col.data[lp.index].color = (*fn(lp.vertex_index, ob.data.vertices[lp.vertex_index].co), 1.0)
    return ob


def shine(co, tone=0.5):
    return math.exp(-(((co.z - (1.150 + 0.018 * (tone - 0.5))) / 0.016) ** 2))


class Style:
    """Collects the parts of one hair."""

    def __init__(self, scalp, seed):
        self.s, self.rng, self.parts, self.chains = scalp, random.Random(seed), [], {}

    def add(self, ob, weights=None, hat=None):
        """hat: None = pressed on the scalp above the line; a Vector = moves by it; "hide"."""
        set_weights(ob, weights or (lambda _c: {"head": 1.0}))
        at = ob.data.attributes.new("hat_to", "FLOAT_VECTOR", "POINT")
        for v in ob.data.vertices:
            co = v.co
            if hat == "hide":
                to = V((0, 0.005, 1.08)) + (co - V((0, 0.005, 1.08))) * 0.02
            elif hat is not None:
                to = co + hat
            else:
                k = ss(-0.030, 0.012, co.z - hat_line(co.y))
                to = co.lerp(self.s.flat(co), k) if k > 0 else co
            at.data[v.index].vector = to
        self.parts.append(ob)
        return ob

    # ------------------------------------------------------------ pieces
    def cap(self, line, off=0.016, seg=96, rows=18, grooves=22, part=None, swirl=0.0):
        """Scalp down to the hairline `line(ang) -> t`, combed in strands from the crown."""
        rings = []
        for i in range(rows + 1):
            k = i / rows
            ring = []
            for j in range(seg):
                a = 360 * j / seg
                e = (a + 180) % 360 - 180
                t = math.sin(math.asin(0.9995) * (1 - k) + math.asin(max(-0.95, line(e))) * k)
                o = off * (1 - 0.80 * ss(0.88, 1.0, k)) + 0.0028 * ss(0.1, 0.4, k) * (1 - ss(0.85, 1, k)) * abs(math.cos((a + swirl * k) * DEG * grooves / 2)) ** 0.7
                p = self.s.at(a, t, o)
                if part is not None and p.y < 0.05:  # combed parting: a shallow valley
                    p -= normal(p) * 0.007 * math.exp(-(((p.x - part) / 0.007) ** 2)) * ss(0.05, 0.0, p.y)
                ring.append(p)
            rings.append(ring)
        ob = made(loft("cap", rings[::-1], True, False, True), "Tint_primary")
        return self.add(paint(ob, lambda _i, co: (0.12, 0.45 + 0.12 * math.cos(math.atan2(co.x, -co.y) * grooves), shine(co))))

    def lock(self, path, width, thick=0.013, seg=10, n=14, tone=None, taper=(0.55, 0.42), root=0.0, weights=None, hat=None, end=0.0, curl=0.0):
        """Tapered lock with a ridge. path: (ang, t, off) on the head, or Vectors."""
        tone = self.rng.random() if tone is None else tone
        line = catmull([p if isinstance(p, V) else self.s.at(*p) for p in path], n)

        def rad(i):
            k = i / (n - 1)
            w = taper[0] + (1 - taper[0]) * ss(0, taper[1], k)
            u = max(0.0, (k - taper[1]) / (1 - taper[1]))
            w = max(w * (end + (1 - end) * (1 - u ** 2.2) ** 0.9), 0.03)
            return width * w, thick * max(0.10, w ** 0.7)

        def nrm(i):
            c = line[i]
            o = V((c.x, c.y - 0.005, 0))
            return normal(c) if c.z > 0.9 else (o.normalized() if o.length > 1e-5 else V((0, -1, 0)))

        ob = tube("lock", line, [rad(i) for i in range(n)], seg, normal=nrm)
        # a soft ridge down the middle of the outer side, as in drawn hair
        for i in range(n):
            m = nrm(i)
            for q in range(seg):
                a = math.tau * q / seg
                if math.sin(a) > 0.2:
                    ob.data.vertices[i * seg + q].co += m * rad(i)[1] * 0.28 * abs(math.sin(a)) ** 6
        made(ob, "Tint_primary")
        paint(ob, lambda i, co: (root + (1 - root) * min(1.0, (i // seg) / (n - 1)), tone, shine(co, tone)))
        return self.add(ob, weights, hat)

    def mantle(self, rows, a0, a1, lobes, jag=0.03, groove=0.007, n=100, thick=0.014, weights=None, shape=None):
        """Hair as one combed sheet. rows: (z, off, scale of the head radius) from the scalp
        down; it ends in `lobes` points of depth jag."""
        out, inn, tones = [], [], [self.rng.random() for _ in range(lobes + 1)]
        jit = [self.rng.uniform(0.55, 1.15) for _ in range(lobes + 1)]
        m = len(rows) * 4
        prof = catmull([V(r) for r in rows], m)
        for i in range(m):
            k = i / (m - 1)
            z, off, sc = prof[i]
            a, b = [], []
            for j in range(n + 1):
                u = j / n * lobes
                q = min(int(u), lobes - 1)
                e = abs(u - q - 0.5) * 2  # 0 middle of the lobe, 1 between two
                ang = a0 + (a1 - a0) * j / n
                edge = min(1.0, min(j, n - j) / 5)
                zz = z + jag * jit[q] * e ** 1.6 * ss(0.55, 1.0, k)
                r = self.s.r(ang, max(zz, 0.90)) * sc
                g = groove * e ** 4 * ss(0.05, 0.35, k)
                d = V((math.sin(ang * DEG), -math.cos(ang * DEG), 0))
                base = V((0, 0.005, zz)) + d * r
                nn = normal(base) if zz > 0.98 else d
                th = thick * (0.35 + 0.65 * edge) * (1 - 0.75 * ss(0.8, 1.0, k))
                p = base + nn * (off - g)
                if shape:
                    p = shape(p, k, ang)
                a.append(p)
                b.append(p - nn * th)
            out.append(a)
            inn.append(b)
        bm_rows = [a + b[::-1] for a, b in zip(out, inn)]
        ob = closed(made(loft("mantle", bm_rows, True, True, True), "Tint_primary"))
        w = 2 * (n + 1)

        def col(i, co):
            j = min(i % w, w - 1 - i % w)
            return (min(1.0, (i // w) / (m - 1)), tones[min(int(j / n * lobes), lobes)], shine(co))
        return self.add(paint(ob, col), weights)

    def tie(self, a, b, r, mat="Tint_accent", weights=None, hat=None):
        d = (b - a).normalized()
        ob = tube("tie", [a.lerp(b, k) for k in (0.0, 0.25, 0.75, 1.0)], [r * 0.6, r, r, r * 0.6], 16, normal=d.orthogonal())
        return self.add(paint(made(ob, mat), lambda _i, _c: (0.3, 0.5, 0.0)), weights, hat)

    def ornament(self, ob, weights=None, hat=None):
        return self.add(paint(ob, lambda _i, _c: (0.3, 0.5, 0.0)), weights, hat)

    def chain(self, name, pts, anchor="head", fade=0.35):
        names = [f"hair_{name}_{k + 1}" for k in range(len(pts) - 1)]
        self.chains[f"hair_{name}"] = (names, pts, anchor)
        return chain_weights(pts, names, anchor, fade)

    # ------------------------------------------------------------ fringes
    def bangs(self, kind):
        R = self.rng
        if kind == "full":  # two layers of chunky points
            for a, t, w in ((-58, -0.02, 0.040), (-38, -0.02, 0.042), (-13, 0.02, 0.042), (12, 0.02, 0.042), (38, -0.02, 0.042), (58, -0.02, 0.040)):
                self.lock([(a * 0.5, 0.90, 0.006), (a * 0.85, 0.62, 0.016), (a, 0.32, 0.017), (a * 1.01, t, 0.009)], w, 0.010)
            for a, t, w in ((-49, -0.12, 0.034), (-27, -0.16, 0.036), (-5, -0.10, 0.034), (8, -0.17, 0.026), (26, -0.11, 0.037), (48, -0.13, 0.034)):
                self.lock([(a * 0.42, 0.90, 0.012), (a * 0.80, 0.68, 0.026), (a, 0.34, 0.028), (a * 1.03 + 2, t, 0.012)], w, 0.012)
        elif kind == "blunt":  # hime cut
            n = 9
            for i in range(n):
                a = -56 + 112 * i / (n - 1)
                self.lock([(a * 0.40, 0.90, 0.010), (a * 0.78, 0.66, 0.024), (a, 0.30, 0.026), (a, -0.10 + 0.0006 * abs(a), 0.016)], 0.0315, 0.012, taper=(0.5, 0.75), end=0.80)
        elif kind == "swept":  # parted on her right, falling to her left
            for i, (a, t, w) in enumerate(((-34, 0.10, 0.034), (-14, 0.02, 0.040), (8, -0.06, 0.042), (30, -0.10, 0.042), (50, -0.14, 0.038))):
                self.lock([(-34, 0.86 - 0.02 * i, 0.012), (-30 + (a + 34) * 0.45, 0.66, 0.026 + 0.001 * i), (a - 4, 0.32, 0.029), (a + 10, t, 0.012)], w, 0.012, n=16)
            for a, t in ((-46, -0.02), (-58, -0.14)):
                self.lock([(-36, 0.84, 0.010), (a * 0.95, 0.55, 0.022), (a - 2, 0.22, 0.024), (a - 6, t, 0.012)], 0.034, 0.011)
        elif kind == "curtain":  # parted in the middle, opening like curtains
            for s in (1, -1):
                for a, t, w, o in ((22, 0.16, 0.030, 0.021), (36, -0.04, 0.036, 0.026), (52, -0.22, 0.036, 0.028)):
                    self.lock([(s * 3, 0.93, 0.010), (s * a * 0.45, 0.72, o), (s * a * 0.88, 0.34, o + 0.003), (s * (a + 10), t, 0.012)], w, 0.012, n=16)
        elif kind == "messy":
            for a, t, w, d in ((-56, -0.08, 0.030, -6), (-40, -0.02, 0.032, 6), (-24, -0.16, 0.030, -5), (-8, -0.02, 0.030, 8), (7, -0.15, 0.028, -6), (22, -0.02, 0.030, 9), (38, -0.14, 0.032, -4), (55, -0.05, 0.030, 7)):
                self.lock([(a * 0.42, 0.90, 0.012), (a * 0.8, 0.66, 0.026 + R.uniform(0, 0.006)), (a, 0.32, 0.029), (a + d, t, 0.018)], w, 0.012)

    def sides(self, tip_z, w=0.028, curl=0.0, off=0.0):
        """Locks in front of the ears."""
        for s in (1, -1):
            low = V((s * (0.206 + off * 0.5), -0.090, (0.900 + tip_z) / 2))
            self.lock([(s * 46, 0.74, 0.014), (s * 62, 0.34, 0.026), (s * 66, -0.10, 0.022), V((s * 0.207, -0.086, 0.900)), low, V((s * (0.190 + off - curl), -0.092, tip_z))], w, 0.013, n=18)

    def done(self):
        ob = join(self.parts, "Hair")
        me = ob.data
        ob.shape_key_add(name="Basis", from_mix=False)
        key = ob.shape_key_add(name="hat", from_mix=False)
        for v, a in zip(me.vertices, me.attributes["hat_to"].data):
            key.data[v.index].co = a.vector
        key.value = 0.0  # new keys come switched on
        me.attributes.remove(me.attributes["hat_to"])
        me.color_attributes.active_color = me.color_attributes["Hair"]
        return ob, self.chains


def chain_weights(points, names, anchor, fade=0.35):
    """Weights along a bone chain; the first stretch stays on the anchor bone."""
    n = len(names)

    def w(co):
        k = min(range(n), key=lambda q: (co - (points[q] + points[q + 1]) * 0.5).length)
        seg = points[k + 1] - points[k]
        pos = k + max(0.0, min(1.0, (co - points[k]).dot(seg) / seg.length_squared))
        a = max(0.0, 1.0 - pos / fade)
        out = {names[q]: max(0.0, 1 - abs(pos - (q + 0.5)) / 0.85) * (1 - a) for q in range(n)}
        out[anchor] = a
        return out
    return w


def hairline(a):
    """Lowest latitude covered by the cap at an azimuth (0 = front)."""
    return interp([(0, 0.52), (35, 0.46), (60, 0.16), (80, 0.02), (104, -0.12), (125, -0.45), (150, -0.70), (180, -0.76)], abs(a))


def back_chains(st, z_top, z_end, y=0.215):
    """Three chains for long loose hair; weights blend across the back."""
    fns = []
    for tag, x in (("BL", 0.115), ("BC", 0.0), ("BR", -0.115)):
        pts = [V((x, y - abs(x) * 0.35 - 0.05 * k * 0.6, z_top + (z_end - z_top) * k)) for k in (0, 0.34, 0.67, 1.0)]
        fns.append((x, st.chain(tag, pts, fade=0.6)))

    def w(co):
        if co.z > z_top + 0.03:
            return {"head": 1.0}
        out = {}
        for x, fn in fns:
            k = max(0.0, 1 - abs(max(-0.115, min(0.115, co.x)) - x) / 0.115)
            if k:
                for b, q in fn(co).items():
                    out[b] = out.get(b, 0) + q * k
        return out
    return w


# ------------------------------------------------------------------ the styles
def bob(sc):
    st = Style(sc, 7)
    st.cap(hairline, 0.015)
    st.mantle([(1.16, 0.008, 1), (1.06, 0.024, 1), (0.95, 0.034, 1), (0.87, 0.034, 0.98), (0.815, 0.012, 0.90)], 74, 286, 10, 0.030)
    st.bangs("full")
    st.sides(0.800)
    st.lock([V((0.004, 0.02, 1.258)), V((0.022, 0.0, 1.300)), V((0.058, -0.02, 1.306)), V((0.080, -0.030, 1.282))], 0.013, 0.006, tone=0.6, n=10, hat="hide")
    return st.done()


def long_hime(sc):
    st = Style(sc, 3)
    st.cap(hairline, 0.015)
    w = back_chains(st, 0.86, 0.46)
    st.mantle([(1.16, 0.008, 1), (1.05, 0.022, 1), (0.93, 0.030, 1), (0.80, 0.022, 0.93), (0.64, 0.016, 0.88), (0.46, 0.010, 0.84)], 100, 260, 9, 0.030, weights=w, n=110)
    st.bangs("blunt")
    for s in (1, -1):  # square side locks, the mark of the cut
        st.lock([(s * 50, 0.74, 0.014), (s * 66, 0.34, 0.027), (s * 72, -0.12, 0.024), V((s * 0.212, -0.062, 0.86)), V((s * 0.204, -0.070, 0.780))], 0.036, 0.014, n=18, taper=(0.5, 0.7), end=0.82)
    return st.done()


TAIL_PATH = [(0.200, 0.085, 1.130), (0.268, 0.100, 1.090), (0.326, 0.100, 0.960), (0.336, 0.092, 0.805), (0.316, 0.085, 0.655), (0.290, 0.080, 0.500)]


def _combed(st, target, both=True):
    """Hair pulled over the scalp towards a tie at (ang, t)."""
    A, T = target
    for s in ((1, -1) if both else (1,)):
        for a, t in ((44, 0.40), (64, 0.14), (90, 0.00), (116, -0.24), (140, -0.48), (166, -0.58), (172, -0.10), (160, 0.40), (120, 0.74)):
            st.lock([(s * a, t, 0.008), (s * (a * 0.55 + A * 0.45), t * 0.55 + T * 0.45, 0.021), (s * A, T, 0.022)], 0.036, 0.0065, n=12, taper=(0.6, 0.5), end=0.35)


def _tail(st, P, tag, width, strands=9, tie=0.034, hat=None, wave=0.0, spread=1.0):
    w = st.chain(tag, P[1:])
    st.lock([p.copy() for p in P], width, width * 0.85, tone=0.3, n=20, taper=(0.35, 0.45), root=0.25, weights=w, hat=hat)
    side = (P[2] - P[0]).cross(V((0, 0, 1)))
    side = side.normalized() if side.length > 1e-4 else V((1, 0, 0))
    dep = V((side.y, -side.x, 0))
    for i in range(strands):
        a = math.tau * i / strands
        f = st.rng.uniform(0.86, 1.05)
        pts = [P[0] + (side * math.cos(a) + V((0, 0, 1)) * math.sin(a)) * width * 0.25]
        for k, g in zip(range(1, len(P)), (0.55, 1.15, 1.25, 1.0, 0.45)):
            q = P[k] if k < len(P) - 1 else P[-2].lerp(P[-1], f)
            pts.append(q + (side * math.cos(a) + dep * math.sin(a)) * width * 0.70 * g * spread + side * wave * math.sin(k * 2.2 + i))
        st.lock(pts, width * 0.78, width * 0.42, n=20, taper=(0.35, 0.45), root=0.25, weights=w, hat=hat)
    st.tie(P[1].lerp(P[0], 0.62), P[1].lerp(P[0], 0.11), tie, weights=w, hat=hat)


def twintails(sc):
    st = Style(sc, 21)
    st.cap(hairline, 0.016, part=0.0)
    _combed(st, (104, 0.45))
    st.bangs("full")
    st.sides(0.770, 0.024)
    for tag, s in (("L", 1), ("R", -1)):
        _tail(st, [V((s * x, y, z)) for x, y, z in TAIL_PATH], tag, 0.043, hat=V((s * 0.022, 0.005, -0.115)))
    return st.done()


def ponytail(sc):
    st = Style(sc, 5)
    st.cap(hairline, 0.016)
    _combed(st, (180, 0.62))
    st.bangs("swept")
    st.sides(0.800, 0.022)
    P = [V(p) for p in ((0, 0.170, 1.165), (0, 0.235, 1.205), (0.004, 0.330, 1.120), (0.008, 0.345, 0.960), (0.004, 0.310, 0.800), (0, 0.270, 0.640))]
    _tail(st, P, "T", 0.056, 11, 0.036, hat=V((0, 0.0, -0.170)))
    return st.done()


def buns(sc):
    from common import ellipsoid
    st = Style(sc, 13)
    st.cap(hairline, 0.016, part=0.0)
    _combed(st, (118, 0.62))
    st.bangs("full")
    st.sides(0.745, 0.024)
    for s in (1, -1):
        c = sc.at(s * 118, 0.66, 0.052)
        n = normal(c)
        ax = n.orthogonal().normalized()
        by = n.cross(ax)
        st.ornament(made(ellipsoid("core", c, (0.056, 0.056, 0.056), None, 18, 12), "Tint_primary"), hat="hide")
        for i in range(3):  # wound round the bun
            a0 = math.tau * i / 3
            pts = [c + (ax * math.cos(a0 + q * 0.62) + by * math.sin(a0 + q * 0.62)) * (0.060 - 0.0062 * q) + n * (-0.020 + 0.0105 * q) for q in range(8)]
            st.lock(pts, 0.020, 0.012, n=20, taper=(0.5, 0.4), root=0.2, hat="hide")
        ring = [c - n * 0.036 + (ax * math.cos(q * math.tau / 20) + by * math.sin(q * math.tau / 20)) * 0.050 for q in range(21)]
        st.ornament(made(tube("ribbon", ring, [0.010] * 21, 8, normal=n, cap=False), "Tint_accent"), hat="hide")
    return st.done()


def pixie(sc):
    st = Style(sc, 17)
    st.cap(hairline, 0.016, swirl=70)
    R = st.rng
    for ring, (t0, t1, t2, off, m, w) in enumerate(((0.62, 0.15, -0.46, 0.022, 9, 0.042), (0.80, 0.40, -0.10, 0.032, 8, 0.044), (0.93, 0.66, 0.26, 0.036, 7, 0.042))):
        for i in range(m):
            a = 80 + 200 * (i + 0.5 * (ring % 2)) / (m - 1 + 0.5 * (ring % 2))
            d = R.uniform(-10, 10)
            st.lock([(a, t0, 0.010), (a + d * 0.3, t1, off), (a + d * 0.7, (t1 + t2) / 2, off + 0.004), (a + d, t2 + R.uniform(-0.05, 0.05), off + R.uniform(0.004, 0.020))], w, 0.014)
    st.bangs("messy")
    st.sides(0.850, 0.024)
    for x, y, h in ((0.02, 0.0, 0.046), (-0.03, 0.03, 0.040), (0.03, 0.06, 0.036)):
        st.lock([V((x * 0.3, y, 1.250)), V((x, y, 1.250 + h * 0.8)), V((x * 2.2, y - 0.01, 1.252 + h))], 0.016, 0.008, n=9, hat="hide")
    return st.done()


def braids(sc):
    from common import ellipsoid
    st = Style(sc, 29)
    st.cap(hairline, 0.015, part=0.0)
    st.mantle([(1.16, 0.008, 1), (1.06, 0.020, 1), (0.96, 0.024, 1), (0.88, 0.016, 0.98), (0.825, 0.002, 0.90)], 82, 278, 8, 0.004, groove=0.006)
    st.bangs("curtain")
    for tag, s in (("L", 1), ("R", -1)):
        P = [V((s * x, y, z)) for x, y, z in ((0.168, 0.050, 0.862), (0.176, 0.020, 0.800), (0.158, -0.060, 0.735), (0.132, -0.118, 0.655), (0.128, -0.128, 0.565), (0.130, -0.124, 0.480))]
        w = st.chain(tag, P[1:])
        line = catmull(P, 60)
        for q in range(3):  # three strands, really plaited
            pts, rad = [], []
            for i in range(50):
                k = i / 49
                ph = k * math.tau * 3.6 + q * math.tau / 3
                t = (line[i + 1] - line[i]).normalized()
                side = t.cross(V((0, -1, 0))).normalized()
                out_ = side.cross(t)
                g = 0.026 * (0.75 + 0.25 * math.sin(math.pi * k)) * (1 - 0.35 * k)
                pts.append(line[i] + side * math.sin(ph) * g + out_ * math.sin(2 * ph) * g * 0.42)
                rad.append((g * 0.82, g * 0.62))
            ob = made(tube("plait", pts, rad, 8, normal=V((0, -1, 0.1))), "Tint_primary")
            st.add(paint(ob, lambda i, co, q=q: (0.25 + 0.6 * (i // 8) / 49, 0.2 + 0.3 * q, 0.0)), w)
        st.tie(line[49], line[53], 0.019, weights=w)
        for i in range(5):
            a = math.tau * i / 5
            e = V((math.cos(a), math.sin(a), 0))
            st.lock([line[52], line[54] + e * 0.012 + V((0, 0, -0.012)), line[57] + e * 0.012 + V((0, 0, -0.022)), line[59] + e * 0.003 + V((0, 0, -0.036))], 0.012, 0.009, n=8, root=0.7, weights=w)
    return st.done()


def wavy(sc):
    from fit import bow
    st = Style(sc, 41)
    st.cap(hairline, 0.016)
    w = back_chains(st, 0.86, 0.54)

    def curl(p, k, ang):
        q = ss(0.30, 0.6, k)
        d = V((math.sin(ang * DEG), -math.cos(ang * DEG), 0))
        return p + d * 0.013 * q * math.sin(k * 19 + math.sin(ang * 0.05) * 1.2) + V((math.cos(ang * DEG), math.sin(ang * DEG), 0)) * 0.010 * q * math.sin(k * 15 + 1)
    st.mantle([(1.16, 0.008, 1), (1.05, 0.026, 1), (0.93, 0.036, 1), (0.80, 0.036, 0.96), (0.66, 0.040, 0.92), (0.54, 0.026, 0.86)], 96, 264, 8, 0.045, groove=0.010, weights=w, shape=curl, n=120)
    st.bangs("swept")
    for s in (1, -1):  # half up, tied behind
        st.lock([(s * 62, 0.55, 0.012), (s * 100, 0.44, 0.030), (s * 140, 0.32, 0.036), (s * 178, 0.26, 0.040)], 0.034, 0.014, n=16, taper=(0.6, 0.4), end=0.5)
        st.lock([(s * 48, 0.72, 0.014), (s * 64, 0.30, 0.026), (s * 68, -0.14, 0.026), V((s * 0.222, -0.080, 0.86)), V((s * 0.196, -0.090, 0.80)), V((s * 0.212, -0.096, 0.74)), V((s * 0.190, -0.100, 0.69))], 0.026, 0.014, n=22)
    st.ornament(bow(sc.at(180, 0.27, 0.060), 0.074, "Tint_accent", 1.5, math.pi))
    return st.done()


def low_bun(sc):
    from common import ellipsoid
    st = Style(sc, 53)
    st.cap(hairline, 0.016)
    for s in (1, -1):
        for a, t in ((60, 0.30), (84, 0.10), (108, -0.12), (132, -0.36), (110, 0.40), (140, 0.20), (160, 0.55)):
            st.lock([(s * a, t, 0.008), (s * (a * 0.5 + 88), t * 0.5 - 0.10, 0.022), (s * 178, -0.34, 0.022)], 0.038, 0.010, n=12, taper=(0.6, 0.5), end=0.4)
    st.bangs("swept")
    st.sides(0.840, 0.017, curl=-0.008)
    c = V((0, 0.262, 0.930))
    st.ornament(made(ellipsoid("core", c, (0.066, 0.046, 0.058), None, 20, 12), "Tint_primary"))
    for i in range(4):
        a0 = math.tau * i / 4
        pts = [c + V((math.cos(a0 + q * 0.6) * (0.070 - 0.007 * q), -0.010 + 0.0095 * q, math.sin(a0 + q * 0.6) * (0.061 - 0.006 * q))) for q in range(8)]
        st.lock(pts, 0.020, 0.012, n=20, taper=(0.5, 0.4), root=0.2)
    for s in (1, -1):  # two hair sticks
        st.ornament(made(tube("stick", [c + V((-s * 0.075, 0.018, -0.045)), c + V((s * 0.095, 0.018, 0.060))], [0.0038, 0.0050], 8, normal=V((0, 1, 0))), "Fixed_Metal"))
        st.ornament(made(ellipsoid("bead", c + V((s * 0.100, 0.018, 0.063)), (0.0105, 0.0105, 0.0105), None, 12, 8), "Tint_accent"))
    return st.done()


STYLES = {"hair_bob": bob, "hair_long": long_hime, "hair_twintails": twintails, "hair_ponytail": ponytail, "hair_buns": buns, "hair_pixie": pixie, "hair_braids": braids, "hair_wavy": wavy, "hair_lowbun": low_bun}
