"""Iris designs drawn over the project's own iris art (same teal, so the shader tints them).

  python make_irises.py <iris art 512x512> <out dir>
"""
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

K = 4  # supersampling
N = 512
C = (256, 254)  # centre of the pupil in the art
DARK, MID_, GLOW, PALE = (12, 30, 48), (22, 74, 92), (96, 226, 190), (214, 255, 238)


def poly(pts):
    m = Image.new("L", (N * K, N * K), 0)
    ImageDraw.Draw(m).polygon([(x * K, y * K) for x, y in pts], fill=255)
    return m.resize((N, N), Image.LANCZOS)


def star(n, r, q, cx=C[0], cy=C[1], sx=1.0, rot=0.0):
    return [(cx + math.sin(math.pi * i / n + rot) * (r if i % 2 == 0 else q) * sx, cy - math.cos(math.pi * i / n + rot) * (r if i % 2 == 0 else q)) for i in range(2 * n)]


def heart(r, cx=C[0], cy=C[1]):
    out = []
    for i in range(120):
        a = math.tau * i / 120
        out.append((cx + r * math.sin(a) ** 3, cy - r * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)) / 16))
    return out


def flower(r, n=5, dent=0.10):
    out = []
    for i in range(400):
        a = math.tau * i / 400
        p = abs(math.cos(a * n / 2))
        out.append((C[0] + math.sin(a) * r * (0.42 + 0.62 * p ** 0.55 - dent * max(0, p - 0.93) / 0.07), C[1] - math.cos(a) * r * 1.12 * (0.42 + 0.62 * p ** 0.55 - dent * max(0, p - 0.93) / 0.07)))
    return out


def moon(r):
    a = Image.new("L", (N * K, N * K), 0)
    d = ImageDraw.Draw(a)
    x, y = C[0] * K, C[1] * K
    d.ellipse([x - r * K, y - r * 1.12 * K, x + r * K, y + r * 1.12 * K], fill=255)
    d.ellipse([x - r * 0.38 * K, y - r * 1.16 * K, x + r * 1.42 * K, y + r * 0.76 * K], fill=0)
    return a.resize((N, N), Image.LANCZOS)


def slit(w, h):
    return [(C[0] + w * math.copysign(abs(math.sin(a)) ** 1.5, math.sin(a)), C[1] - h * math.cos(a)) for a in (math.tau * i / 160 for i in range(160))]


def grad(top, low, y0=140, y1=370):
    t = np.clip((np.arange(N) - y0) / (y1 - y0), 0, 1)[:, None, None]
    return np.broadcast_to(np.array(top) * (1 - t) + np.array(low) * t, (N, N, 3)).astype(float)


def over(img, mask, col, alpha=1.0):
    m = np.asarray(mask, float)[..., None] / 255 * alpha
    return img * (1 - m) + col * m


def no_pupil(art):
    """The art without its pupil: every row is bridged from the iris beside it."""
    img = art.astype(float).copy()
    cx, cy, rx, ry = 256, 253, 84, 114
    for y in range(cy - ry, cy + ry + 1):
        w = int(rx * math.sqrt(max(0.0, 1 - ((y - cy) / ry) ** 2)))
        if w < 2:
            continue
        a = np.median(img[y, cx - w - 14:cx - w - 2], 0)
        b = np.median(img[y, cx + w + 2:cx + w + 14], 0)
        t = np.linspace(0, 1, 2 * w)[:, None]
        img[y, cx - w:cx + w] = a * (1 - t) + b * t
    soft = np.asarray(Image.fromarray(img.astype("uint8")).filter(ImageFilter.GaussianBlur(7)), float)
    m = Image.new("L", (N, N), 0)
    ImageDraw.Draw(m).ellipse([cx - rx - 4, cy - ry - 4, cx + rx + 4, cy + ry + 4], fill=255)
    m = np.asarray(m.filter(ImageFilter.GaussianBlur(5)), float)[..., None] / 255
    base = img * (1 - m) + soft * m
    keep = (art.min(-1) > 190) & (np.arange(N)[:, None] < 345)  # the painted highlights stay
    k = np.asarray(Image.fromarray((keep * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(2)), float)[..., None] / 255
    return base * (1 - k) + art * k


def main():
    src, dest = Path(sys.argv[1]), Path(sys.argv[2])
    dest.mkdir(parents=True, exist_ok=True)
    art = np.asarray(Image.open(src).convert("RGB"))
    bare = no_pupil(art)
    # highlights over the symbols; the glow at the bottom is part of the art below them
    lights = np.asarray(Image.fromarray(((art.min(-1) > 175) * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(1.2)), float)[..., None] / 255
    lights[345:] = 0

    def symbol(mask, inner=None, glow=0.7):
        halo = mask.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(6))
        img = over(bare, halo, np.array(GLOW, float), glow)
        img = over(img, mask, grad(DARK, MID_))
        if inner is not None:
            img = over(img, inner, grad((40, 110, 130), GLOW, 200, 330), 0.85)
        return img

    out = {
        "star": symbol(poly(star(5, 96, 44)), poly(star(5, 56, 25, C[0], C[1] + 8))),
        "heart": symbol(poly(heart(80)), poly(heart(46, C[0], C[1] + 8))),
        "flower": symbol(poly(flower(92)), poly(star(5, 34, 12, rot=math.pi / 5))),
        "cat": symbol(poly(slit(24, 128)), poly(slit(8, 92)), 0.9),
    }
    img = symbol(moon(82), None, 0.8)
    for x, y, r in ((286, 214, 24), (322, 268, 13), (278, 286, 10), (190, 330, 11), (330, 330, 9)):
        img = over(img, poly(star(4, r, r * 0.24, x, y)), np.array(PALE, float))
    out["moon"] = img
    # cut gem: facets round an octagonal table
    img = bare.copy()
    ring = lambda r, k=1.18: [(C[0] + math.sin(math.tau * (i + 0.5) / 8) * r, C[1] - math.cos(math.tau * (i + 0.5) / 8) * r * k) for i in range(8)]  # noqa: E731
    o, t = ring(150), ring(66)
    for i in range(8):
        j = (i + 1) % 8
        for tri, v in (((o[i], o[j], t[i]), 0.5 + 0.5 * math.cos(i * 2.4 + 0.4)), ((o[j], t[j], t[i]), 0.5 + 0.5 * math.cos(i * 1.7 + 2.0))):
            img = over(img, poly(tri), np.array(MID_, float) * (1 - v) + np.array(GLOW, float) * v, 0.42)
    img = over(img, poly(t), grad(DARK, (40, 130, 140)))
    img = over(img, poly([t[7], t[0], (C[0] + 6, C[1] + 6), (C[0] - 34, C[1] + 26)]), np.array(GLOW, float), 0.35)
    out["gem"] = img
    # galaxy: a deep iris full of small stars
    rng = np.random.default_rng(5)
    img = over(bare, poly(slit(150, 190)), grad((14, 26, 56), (40, 150, 150), 90, 440), 0.72)
    for _ in range(60):
        a, r = rng.uniform(0, math.tau), 150 * math.sqrt(rng.uniform(0, 1))
        s = rng.choice([2.0, 2.6, 3.4, 9, 13], p=[0.36, 0.28, 0.2, 0.1, 0.06])
        x, y = C[0] + math.sin(a) * r, C[1] + math.cos(a) * r * 1.22
        img = over(img, poly(star(4, s, s * (0.25 if s > 5 else 0.8), x, y)), np.array(PALE, float), 0.95)
    out["galaxy"] = img
    for k, v in out.items():
        v = v * (1 - lights) + art * lights
        Image.fromarray(np.clip(v, 0, 255).astype("uint8")).save(dest / f"iris_{k}.webp", quality=92, method=6)
        print("IRIS", k)


main()
