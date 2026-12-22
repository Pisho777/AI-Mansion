"""Short and masculine hair. Same head, same rules as salon.py; anybody may wear it."""
from __future__ import annotations

import math

from common import V, tube
from fit import made, ss
from salon import HALF, MID, Style, _combed, hairline, normal


def top(x, y, off=0.0):
    """Point over the skull above (x, y), for hair combed across the crown."""
    q = max(0.0, 1 - (x / 0.232) ** 2 - ((y - 0.008) / 0.236) ** 2)
    p = V((x, y, MID + HALF * math.sqrt(q)))
    return p + normal(p) * off


def burns(st, z=0.905, w=0.017):
    """Short sideburns, flat on the cheek in front of the ears."""
    for s in (1, -1):
        st.lock([(s * 58, 0.52, 0.010), (s * 68, 0.16, 0.014), (s * 74, -0.20, 0.010), (s * 77, (z - MID) / HALF, 0.003)], w, 0.007, n=12)


def nape(st, n=9, low=-0.72, flick=0.012, w=0.034, seed=0.10):
    """Short layer at the back of the neck."""
    for i in range(n):
        a = 100 + 160 * i / (n - 1)
        st.lock([(a, 0.10, 0.012), (a, -0.24, 0.022), (a + st.rng.uniform(-5, 5), low + st.rng.uniform(-seed, seed), flick)], w, 0.011, n=10)


def tousled(sc):
    """The Master: loose fringe that falls between the eyes, layers that flick out, one stray lock."""
    st = Style(sc, 61)
    st.cap(hairline, 0.016, swirl=50)
    R = st.rng
    nape(st, 10, -0.70, 0.026, 0.036)
    for t0, t1, t2, off, m, w in ((0.72, 0.30, -0.26, 0.030, 9, 0.044), (0.90, 0.56, 0.12, 0.038, 8, 0.046)):
        for i in range(m):
            a = 72 + 216 * i / (m - 1)
            d = R.choice((-1, 1)) * R.uniform(5, 13)
            st.lock([(a, t0, 0.012), (a + d * 0.2, t1, off), (a + d * 0.6, (t1 + t2) / 2, off + 0.006), (a + d, t2 + R.uniform(-0.06, 0.06), off + R.uniform(0.010, 0.026))], w, 0.015)
    # fringe from a parting on the right: long points between and beside the eyes
    for a, t, w, d in ((-60, -0.16, 0.034, -7), (-44, -0.04, 0.036, -8), (-28, -0.14, 0.036, -4), (-9, -0.24, 0.034, 7), (10, -0.10, 0.038, 10), (28, -0.20, 0.036, 10), (45, -0.08, 0.036, 9), (60, -0.20, 0.034, 5)):
        st.lock([(-14 + a * 0.35, 0.93, 0.014), (-8 + a * 0.72, 0.68, 0.034), (a, 0.32, 0.036), (a + d, t, 0.018)], w, 0.014, n=16)
    burns(st, 0.880, 0.020)
    st.lock([V((0.004, 0.02, 1.258)), V((0.012, 0.0, 1.302)), V((0.046, -0.022, 1.318)), V((0.078, -0.034, 1.296))], 0.014, 0.007, tone=0.6, n=10, hat="hide")
    st.lock([V((-0.010, 0.03, 1.255)), V((-0.032, 0.03, 1.286)), V((-0.066, 0.02, 1.288))], 0.013, 0.007, tone=0.4, n=9, hat="hide")
    return st.done()


def side_part(sc):
    """Clean cut, parted on the right and combed over."""
    st = Style(sc, 67)
    st.cap(hairline, 0.013, grooves=36)
    nape(st, 11, -0.66, 0.009, 0.030, 0.03)
    burns(st)
    for s in (1, -1):  # sides combed back, close to the head
        for a, t in ((58, 0.40), (66, 0.16), (84, 0.26), (100, 0.02)):
            st.lock([(s * a, t, 0.010), (s * (a + 24), t * 0.7, 0.019), (s * (a + 52), t * 0.3 - 0.12, 0.012)], 0.034, 0.008, n=12, taper=(0.6, 0.5))
    x0 = -0.095
    for i in range(9):  # over the top, from the parting to the left
        y = -0.165 + 0.036 * i
        k = 1 - i / 8
        lift = 0.024 + 0.014 * k
        end = sc.at(78 + 7 * i, 0.30 - 0.02 * i, 0.016)
        st.lock([top(x0, y, 0.008), top(x0 * 0.35, y - 0.008 * k, lift), top(0.070, y - 0.004, lift), sc.at(66 + 7 * i, 0.62 - 0.01 * i, 0.026), end], 0.036, 0.012, n=18, taper=(0.55, 0.35), end=0.15)
    for a, t, w in ((-20, 0.40, 0.032), (4, 0.33, 0.036), (28, 0.28, 0.036), (48, 0.20, 0.034)):  # quiff
        st.lock([(-34, 0.80, 0.010), (-22 + a * 0.4, 0.70, 0.044), (a, 0.52, 0.046), (a + 16, t, 0.022)], w, 0.015, n=16)
    for z, a in ((0.62, -40), (0.46, -50)):
        st.lock([(-36, 0.78, 0.008), (a - 6, z, 0.018), (a - 26, z - 0.22, 0.012)], 0.030, 0.008, n=12)
    return st.done()


def slick(sc):
    """Combed straight back, with two strands that got away."""
    st = Style(sc, 71)
    st.cap(hairline, 0.014, grooves=40)
    for i in range(11):
        x = -0.150 + 0.030 * i
        a = math.degrees(math.asin(max(-1, min(1, x / 0.205))))
        lift = 0.026 + 0.014 * (1 - (x / 0.15) ** 2)
        st.lock([sc.at(a * 1.15, 0.46, -0.014), sc.at(a * 1.12, 0.60, 0.022), top(x * 1.02, -0.110, lift + 0.006), top(x * 0.98, 0.010, lift * 0.9), top(x * 0.85, 0.130, 0.022), sc.at(180 - a * 0.7, -0.02, 0.018), sc.at(180 - a * 0.6, -0.42, 0.014)],
                0.033, 0.011, n=22, taper=(0.80, 0.2), end=0.25)
    for s in (1, -1):
        for a, t in ((62, 0.34), (68, 0.08), (92, 0.18), (112, -0.10)):
            st.lock([(s * a, t, 0.010), (s * (a + 30), t * 0.6 - 0.04, 0.020), (s * (a + 58), t * 0.4 - 0.34, 0.014)], 0.036, 0.009, n=14, taper=(0.6, 0.4), end=0.2)
    nape(st, 9, -0.72, 0.016, 0.032, 0.05)
    burns(st)
    for a, t, w in ((-14, 0.06, 0.013), (-6, 0.20, 0.011)):
        st.lock([(-10, 0.60, 0.022), (a * 1.6, 0.52, 0.046), (a * 1.3, 0.30, 0.038), (a, t, 0.020)], w, 0.007, n=14)
    return st.done()


def spiky(sc):
    """Swept up in thick points."""
    st = Style(sc, 73)
    st.cap(hairline, 0.018, swirl=30)
    R = st.rng
    nape(st, 9, -0.66, 0.022, 0.034)
    burns(st, 0.895, 0.020)
    for t, m, a0, a1, ln, up, w in ((0.02, 9, 84, 276, 0.085, -1.10, 0.040), (0.36, 10, 70, 290, 0.105, -0.55, 0.044), (0.66, 11, -165, 165, 0.130, 0.55, 0.046), (0.88, 7, -150, 150, 0.135, 0.9, 0.044)):
        for i in range(m):
            a = a0 + (a1 - a0) * i / (m - 1) + R.uniform(-5, 5)
            b = sc.at(a, t, 0.004)
            n = normal(b)
            d = (n * (1 - 0.45 * abs(up)) + V((0, 0.25 if abs((a + 180) % 360 - 180) < 60 else 0.0, up))).normalized()
            k = ln * R.uniform(0.85, 1.15)
            side = n.cross(V((0, 0, 1)))
            bend = (side.normalized() if side.length > 1e-3 else V((1, 0, 0))) * R.uniform(-0.016, 0.016)
            st.lock([b - n * 0.010, b + (n * 0.4 + d * 0.6) * k * 0.35, b + d * k * 0.72 + bend * 0.5, b + d * k + bend], w, 0.024, n=13, taper=(0.80, 0.05))
    for a, t, w, d in ((-46, 0.10, 0.032, -8), (-22, 0.00, 0.030, -6), (2, 0.14, 0.030, 9), (24, -0.02, 0.032, 8), (47, 0.08, 0.032, 9)):
        st.lock([(a * 0.6, 0.80, 0.014), (a * 0.85, 0.62, 0.036), (a, 0.38, 0.034), (a + d, t, 0.020)], w, 0.014)
    return st.done()


def topknot(sc):
    """Samurai knot: everything tied high, two loose strands."""
    st = Style(sc, 79)
    st.cap(hairline, 0.014, grooves=40)
    _combed(st, (180, 0.80))
    for i in range(7):  # from the forehead up to the knot
        a = -48 + 16 * i
        st.lock([sc.at(a, 0.46, -0.014), sc.at(a, 0.60, 0.016), top(a * 0.0026, -0.100, 0.019), top(a * 0.0015, 0.020, 0.020), sc.at(180 - a * 0.2, 0.84, 0.020)], 0.040, 0.010, n=16, taper=(0.85, 0.3), end=0.4)
    c = sc.at(180, 0.82, 0.0)
    n = (normal(c) + V((0, 0, 0.5))).normalized()
    st.tie(c + n * 0.012, c + n * 0.040, 0.026, hat="hide")
    side, fwd = V((1, 0, 0)), n.cross(V((1, 0, 0)))
    for i in range(9):
        a = math.tau * i / 9
        r = side * math.cos(a) + fwd * math.sin(a)
        h = st.rng.uniform(0.9, 1.1)
        st.lock([c + n * 0.030, c + n * 0.060 + r * 0.030, c + n * 0.092 * h + r * 0.052, c + n * 0.100 * h + r * 0.082 - V((0, 0, 0.012))], 0.022, 0.011, n=11, root=0.3, hat="hide")
    st.lock([c + n * 0.030, c + n * 0.080, c + n * 0.118], 0.030, 0.026, n=9, root=0.3, hat="hide")
    for s, a, z in ((1, 40, 0.880), (-1, 34, 0.905)):
        st.lock([(s * 20, 0.62, 0.012), (s * a, 0.46, 0.036), (s * (a + 12), 0.10, 0.030), (s * (a + 17), (z - MID) / HALF, 0.020)], 0.017, 0.009, n=16)
    burns(st)
    return st.done()


def curls(sc):
    """Short round curls."""
    st = Style(sc, 83)
    st.cap(hairline, 0.018)
    R = st.rng

    def curl(a, t, r, out_):
        c = sc.at(a, t, out_)
        n = normal(c)
        x = n.orthogonal().normalized()
        y = n.cross(x)
        q0, turn = R.uniform(0, math.tau), R.choice((-1, 1))
        pts = [c + (x * math.cos(q0 + turn * q * 0.80) + y * math.sin(q0 + turn * q * 0.80)) * r * (1.05 - 0.085 * q) + n * (-0.018 + 0.0062 * q) for q in range(9)]
        st.lock(pts, r * 0.50, r * 0.44, seg=8, n=17, taper=(0.6, 0.25), root=0.1, end=0.3)

    for t, m, r in ((0.96, 4, 0.036), (0.80, 9, 0.036), (0.58, 13, 0.036), (0.34, 11, 0.034), (0.10, 10, 0.033), (-0.14, 9, 0.032), (-0.38, 8, 0.030), (-0.60, 6, 0.027)):
        for i in range(m):
            if t >= 0.5:
                a = 360 * (i + R.uniform(-0.15, 0.15)) / m
            else:  # the face stays free
                a0 = {0.34: 50, 0.10: 68, -0.14: 104, -0.38: 122, -0.60: 134}[t]
                a = a0 + (360 - 2 * a0) * i / (m - 1)
            curl(a, t + R.uniform(-0.03, 0.03), r * R.uniform(0.88, 1.12), 0.026)
    for a, t in ((-46, 0.40), (-30, 0.36), (-15, 0.42), (0, 0.37), (15, 0.43), (30, 0.36), (45, 0.41)):
        curl(a, t, 0.031, 0.030)
    burns(st)
    return st.done()


STYLES = {"hair_tousled": tousled, "hair_sidepart": side_part, "hair_slick": slick, "hair_spiky": spiky, "hair_topknot": topknot, "hair_curls": curls}
